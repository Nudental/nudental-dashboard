import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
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
  const server = await openCanary(tokens);
  const c = db.scheduler;
  const worker = db.transporter;
  const jobs = await loadJobs(server.port);
  const clocks = () => c.query('SELECT kind,schedule FROM rehearsal.job ORDER BY kind').then(r => r.rows);
  const count = () => worker.query('SELECT count(*)::int AS n FROM rehearsal.queue').then(r => r.rows[0].n);
  try {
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
        const result = await c.query("SELECT has_table_privilege($1,'rehearsal.queue','SELECT') AS queue, has_table_privilege($1,'vault.decrypted_secrets','SELECT') AS binding, has_function_privilege($1,'private.nu_notice_credential(text)','EXECUTE') AS lookup", [role]);
        assert.deepEqual(result.rows[0], { queue: false, binding: false, lookup: false });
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
        assert.equal(await drain(worker, server), 0);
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
        assert.equal(await drain(worker, server), 1);
        assert.equal(server.accepted.at(-1).kind, kind);
        await tick(c, new Date(date));
        assert.equal(await drain(worker, server), 0);
      }
      assert.equal(new Set(server.accepted.map(r => r.ticket)).size, 4);
      assert.equal((await worker.query('SELECT count(*)::int AS n FROM rehearsal.queue WHERE bearer IS NOT NULL')).rows[0].n, 0);
    });

    await t.test('private HTTP guard rejects missing, mismatched, unknown and wrong-method calls before any delivery', async () => {
      assert.equal((await server.send('monthly', '')).status, 401);
      assert.equal((await server.send('monthly', 'Bearer ' + tokens.get('eod'))).status, 401);
      assert.equal((await server.send('monthly', 'Bearer ' + 'f'.repeat(64))).status, 401);
      assert.equal((await server.send('unknown', '')).status, 503);
      assert.equal((await server.send('eod', '', 'method-control', 'GET')).status, 405);
      assert.equal(server.accepted.length, 4);
    });

    await t.test('containment preserves each clock and occurrence, stops future ticks and leaves receiver reachable', async () => {
      await tick(c, new Date('2031-01-02T00:30:00Z')); // committed, still waiting for transport
      assert.equal(await count(), 5);
      await c.query(await sql('contain.sql'));
      await c.query(await sql('contain.sql')); // idempotent
      const next = ['2031-01-02T00:30:00Z','2031-02-01T08:00:00Z','2031-01-13T13:00:00Z','2031-01-02T14:00:00Z'];
      for (const date of next) await tick(c, new Date(date));
      assert.equal(await drain(worker, server), 0);
      assert.equal(await count(), 5);
      const remaining = (await worker.query('SELECT count(*) FILTER (WHERE cancelled)::int AS cancelled, count(bearer)::int AS retained FROM rehearsal.queue')).rows[0];
      assert.deepEqual(remaining, { cancelled: 1, retained: 0 });
      assert.deepEqual(await clocks(), before);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM rehearsal.job WHERE active')).rows[0].n, 0);
      assert.equal((await server.send('monthly','')).status, 401);
      assert.equal(server.accepted.length, 4);
    });
  } finally {
    try { await server.close(); } finally { await db.cleanup(); }
  }
});
