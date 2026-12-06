import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { verifyReceipt } from './receipts.mjs';
import { loadJobs } from './job-sources.mjs';
import { openCanary, openCluster } from './loopback.mjs';
import { drain, setupOccurrence, tick } from './scheduler.mjs';

const sql = file => readFile(new URL(file, import.meta.url), 'utf8');
const due = [
  ['eod', '2031-01-01T00:30:00Z'],
  ['monthly', '2031-01-01T08:00:00Z'],
  ['rcm', '2031-01-06T13:00:00Z'],
  ['payroll', '2031-01-01T14:00:00Z']
];

test('timer to native database to private HTTP receiver, then containment', { timeout: 90000 }, async t => {
  const db = await openCluster();
  const tokens = new Map(due.map(([kind]) => [kind, randomBytes(32).toString('hex')]));
  const keyPairs = new Map(due.map(([kind]) => [kind, generateKeyPairSync('ed25519')]));
  const signingKeys = new Map([...keyPairs].map(([kind, pair]) => [kind, pair.privateKey]));
  const verificationKeys = new Map([...keyPairs].map(([kind, pair]) => [kind, pair.publicKey]));
  let server;
  const c = db.scheduler;
  const worker = db.transporter;
  let jobs;
  const clocks = () => c.query('SELECT kind,schedule FROM rehearsal.job ORDER BY kind').then(r => r.rows);
  const count = () => worker.query('SELECT count(*)::int AS n FROM rehearsal.queue').then(r => r.rows[0].n);
  try {
    server = await openCanary(tokens, db.receiver, signingKeys);
    jobs = await loadJobs(server.port);
    const version = (await c.query('SHOW server_version_num')).rows[0].server_version_num;
    assert.equal(Math.floor(Number(version) / 10000), 17);
    await c.query(await sql('database.sql'));
    await c.query(await sql('dispatch-credential.sql'));
    await c.query("SELECT set_config('rehearsal.origin',$1,false)", ['http://127.0.0.1:' + server.port]);
    for (const job of jobs) {
      await c.query('INSERT INTO rehearsal.job(kind,schedule,command) VALUES ($1,$2,$3)', [job.kind,job.schedule,job.command]);
    }
    const before = await clocks();

    await t.test('three original job commands match their recorded preimages; payroll is modeled', async () => {
      assert.equal(jobs.filter(j => j.digest).length, 3);
      const payroll = jobs.find(j => j.kind === 'payroll');
      assert.notEqual(createHash('sha256').update(payroll.original).digest('hex'),
        'c52ef3522888e5e3ad1b3af5222e03389bbbadd88e42553760cef240d76bc3fc');
      for (const job of jobs) await assert.rejects(c.query(job.original), { code: '42704' });
      assert.equal(await count(), 0);
    });

    await t.test('jobs stage inactive; an enabled job with a missing binding creates no request', async () => {
      for (const [, date] of due) await tick(c, new Date(date));
      assert.equal(await count(), 0);
      await c.query('UPDATE rehearsal.job SET active = true');
      await assert.rejects(tick(c, new Date(due[0][1])), { code: 'P0002' });
      assert.equal(await count(), 0);
      for (const [kind, token] of tokens) {
        await c.query('INSERT INTO vault.decrypted_secrets VALUES($1,$2)', ['nu_notice_' + kind + '_v1', token]);
      }
    });

    await t.test('ordinary application roles have no access to the ephemeral binding or queue', async () => {
      for (const role of ['anon','authenticated','service_role']) {
        const result = await c.query("SELECT has_table_privilege($1,'rehearsal.queue','SELECT') AS queue, has_table_privilege($1,'vault.decrypted_secrets','SELECT') AS binding, has_table_privilege($1,'rehearsal.receiver_receipt','SELECT,INSERT,UPDATE,DELETE') AS receipts, has_function_privilege($1,'private.nu_notice_credential(text)','EXECUTE') AS lookup", [role]);
        assert.deepEqual(result.rows[0], { queue: false, binding: false, receipts: false, lookup: false });
      }
    });

    await t.test('transport accepts only the fixed loopback target and empty payload', async () => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.get('eod') };
      const origin = 'http://127.0.0.1:' + server.port;
      for (const [destination, body] of [[origin + '/other', {}], [origin + '/notice/eod', {unexpected: 'fixture'}]]) {
        await c.query('BEGIN');
        try {
          await setupOccurrence(c, 'eod', due[0][1]);
          await assert.rejects(c.query('SELECT net.http_post($1,$2,$3)', [destination,headers,body]), { code: 'P0001' });
        } finally { await c.query('ROLLBACK'); }
      }
      assert.equal(await count(), 0);
      assert.equal(server.accepted.length, 0);
    });

    await t.test('uncommitted job invisible to independent dispatcher; rollback generates no HTTP', async () => {
      const eod = jobs.find(j => j.kind === 'eod');
      await c.query('BEGIN');
      try {
        await setupOccurrence(c, eod.kind, due[0][1]);
        await c.query(eod.command);
        assert.equal((await c.query('SELECT count(*)::int AS n FROM rehearsal.queue')).rows[0].n, 1);
        assert.equal(await count(), 0);
        assert.equal(await drain(worker, server, verificationKeys), 0);
      } finally { await c.query('ROLLBACK'); }
      assert.equal(await count(), 0);
      assert.equal(server.accepted.length, 0);
    });

    await t.test('UTC calendars fire once each, including monthly/weekly boundary and repeated ticks', async () => {
      for (const [, date] of due) await tick(c, new Date(new Date(date).getTime() - 60000));
      await tick(c, new Date('2031-01-02T08:00:00Z')); // second of month
      await tick(c, new Date('2031-01-07T13:00:00Z')); // Tuesday
      assert.equal(await count(), 0);
      for (const [kind, date] of due) {
        await tick(c, new Date(date));
        assert.equal(await drain(worker, server, verificationKeys), 1);
        assert.equal(server.accepted.at(-1).kind, kind);
        await tick(c, new Date(date));
        assert.equal(await drain(worker, server, verificationKeys), 0);
      }
      assert.equal(new Set(server.accepted.map(r => r.ticket)).size, 4);
      assert.equal((await worker.query('SELECT count(*)::int AS n FROM rehearsal.queue WHERE bearer IS NOT NULL')).rows[0].n, 0);
    });

    await t.test('private HTTP guard rejects missing, mismatched, unknown and wrong-method calls before any delivery', async () => {
      assert.equal((await server.send('monthly', 'Bearer ' + tokens.get('monthly'), '2031-01-05T08:00:00.000Z')).status, 409);
      assert.equal((await server.send('monthly', '')).status, 401);
      assert.equal((await server.send('monthly', 'Bearer ' + tokens.get('eod'))).status, 401);
      assert.equal((await server.send('monthly', 'Bearer ' + 'f'.repeat(64))).status, 401);
      assert.equal((await server.send('unknown', '')).status, 503);
      assert.equal((await server.send('eod', '', 'method-control', 'GET')).status, 405);
      assert.equal(server.accepted.length, 4);
    });

    await t.test('receiver commit, lost HTTP response and receiver restart yield one durable acceptance', async () => {
      const stamp = '2031-01-03T00:30:00.000Z';
      await tick(c, new Date(stamp));
      server.loseNextAcknowledgement();
      await assert.rejects(drain(worker, server, verificationKeys), { code: 'ECONNRESET' });
      const checks = () => c.query(
        'SELECT q.acknowledged, q.bearer IS NULL AS scrubbed, r.id FROM rehearsal.queue q JOIN rehearsal.receiver_receipt r USING(kind,scheduled_at) WHERE q.kind=$1 AND q.scheduled_at=$2',
        ['eod', stamp]
      ).then(r => r.rows);
      const [first] = await checks();
      assert.equal(first.acknowledged, false);
      assert.equal(first.scrubbed, false);
      await server.close();
      server = undefined;
      server = await openCanary(tokens, db.receiver, signingKeys);
      await c.query("SELECT set_config('rehearsal.origin',$1,false)", ['http://127.0.0.1:' + server.port]);
      // Existing commands were built with the previous loopback port.
      for (const job of await loadJobs(server.port)) {
        await c.query('UPDATE rehearsal.job SET command=$2 WHERE kind=$1', [job.kind,job.command]);
      }
      assert.equal(await drain(worker, server, verificationKeys), 1);
      assert.deepEqual(await checks(), [{ acknowledged: true, scrubbed: true, id: first.id }]);
      assert.equal(server.accepted.length, 0);
      const rapid = await Promise.all(Array.from({ length: 3 }, () =>
        server.send('eod', 'Bearer ' + tokens.get('eod'), stamp)));
      for (const reply of rapid) {
        assert.equal(reply.receipt.id, first.id);
        assert.ok(verifyReceipt(verificationKeys, 'eod', stamp, reply.receipt));
        assert.equal(verifyReceipt(verificationKeys, 'monthly', stamp, reply.receipt), false);
        assert.equal(verifyReceipt(verificationKeys, 'eod', '2031-01-04T00:30:00.000Z', reply.receipt), false);
      }
      assert.equal(server.accepted.length, 0);
    });

    await t.test('forged receipt and replayed receipt cannot clear the pending occurrence', async () => {
      const first = '2031-01-03T00:30:00.000Z';
      const second = '2031-01-04T00:30:00.000Z';
      const bearer = 'Bearer ' + tokens.get('eod');
      const old = await server.send('eod', bearer, first);
      await tick(c, new Date(second));
      const tampering = { send: async (...args) => {
        const reply = await server.send(...args);
        return { ...reply, receipt: { ...reply.receipt, signature: '' } };
      }};
      await assert.rejects(drain(worker, tampering, verificationKeys), /Unauthenticated canary receipt/);
      await assert.rejects(drain(worker, { send: async () => old }, verificationKeys), /Unauthenticated canary receipt/);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM rehearsal.queue WHERE NOT acknowledged AND NOT cancelled')).rows[0].n, 1);
      assert.equal(await drain(worker, server, verificationKeys), 1);
      assert.equal(server.accepted.length, 1);
      const current = await server.send('eod', bearer, second);
      assert.notEqual(current.receipt.id, old.receipt.id);
      assert.equal((await server.send('eod', bearer, 'invalid-occurrence')).status, 400);
    });

    await t.test('both other tracked receiver registrations deduplicate after losing their first acknowledgement', async () => {
      for (const [kind, stamp] of [['monthly','2031-02-01T08:00:00.000Z'], ['rcm','2031-01-13T13:00:00.000Z']]) {
        await tick(c, new Date(stamp));
        server.loseNextAcknowledgement();
        await assert.rejects(drain(worker, server, verificationKeys), { code: 'ECONNRESET' });
        assert.equal(await drain(worker, server, verificationKeys), 1);
        const accepted = await c.query('SELECT id FROM rehearsal.receiver_receipt WHERE kind=$1 AND scheduled_at=$2', [kind,stamp]);
        assert.equal(accepted.rowCount, 1);
        assert.equal((await server.send(kind, 'Bearer ' + tokens.get(kind), stamp)).receipt.id, accepted.rows[0].id);
        assert.equal((await server.send(kind, '', stamp)).status, 401);
      }
    });

    await t.test('containment preserves each clock and occurrence, stops future ticks and leaves receiver reachable', async () => {
      await tick(c, new Date('2031-01-02T00:30:00Z')); // committed, still waiting for transport
      assert.equal(await count(), 9);
      await c.query(await sql('contain.sql'));
      await c.query(await sql('contain.sql')); // idempotent
      const next = ['2031-01-02T00:30:00Z','2031-02-01T08:00:00Z','2031-01-13T13:00:00Z','2031-01-02T14:00:00Z'];
      for (const date of next) await tick(c, new Date(date));
      assert.equal(await drain(worker, server, verificationKeys), 0);
      assert.equal(await count(), 9);
      const remaining = (await worker.query('SELECT count(*) FILTER (WHERE cancelled)::int AS cancelled, count(bearer)::int AS retained FROM rehearsal.queue')).rows[0];
      assert.deepEqual(remaining, { cancelled: 1, retained: 0 });
      assert.deepEqual(await clocks(), before);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM rehearsal.job WHERE active')).rows[0].n, 0);
      assert.equal((await server.send('monthly','')).status, 401);
      assert.equal((await server.send('eod','Bearer ' + tokens.get('eod'),'2031-01-02T00:30:00.000Z')).status, 409);
      assert.equal(server.accepted.length, 3);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM rehearsal.receiver_receipt')).rows[0].n, 8);
    });
  } finally {
    try { if (server) await server.close(); } finally { await db.cleanup(); }
  }
});
