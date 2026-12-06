import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { signedReceipt, admitOnce, validOccurrence } from './receipts.mjs';
import { receiverEntries } from './receiver-entries.mjs';
import { scheduledNoticeGuard } from './edge-guard.mjs';

const loopback = '127.0.0.1';

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, loopback, resolve);
  });
  assert.equal(server.address().address, loopback);
  return server.address().port;
}

async function close(server) {
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

export async function openCluster() {
  const temporary = await mkdtemp(join(tmpdir(), 'nu-notice-local-'));
  const probe = net.createServer();
  const port = await listen(probe);
  await close(probe);
  const pg = new EmbeddedPostgres({
    databaseDir: join(temporary, 'data'), port, user: 'postgres',
    password: randomBytes(32).toString('hex'), authMethod: 'scram-sha-256',
    persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-h', loopback, '-c', 'timezone=UTC'], onLog() {}, onError() {}
  });
  let started = false;
  const clients = [];
  async function cleanup() {
    try {
      for (const client of clients) await client.end();
    } finally {
      try { if (started) await pg.stop(); }
      finally { await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    }
    await assert.rejects(stat(temporary), { code: 'ENOENT' });
  }
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    for (let i = 0; i < 3; i++) {
      const client = pg.getPgClient('postgres', loopback);
      await client.connect();
      clients.push(client);
    }
    return { scheduler: clients[0], transporter: clients[1], receiver: clients[2], cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function openCanary(tokens, database, signingKeys) {
  const values = new Map();
  for (const [kind, token] of tokens) {
    values.set('NU_NOTICE_' + kind.toUpperCase() + '_MODE', 'canary');
    values.set('NU_NOTICE_' + kind.toUpperCase() + '_SHA256', createHash('sha256').update(token).digest('hex'));
  }
  const accepted = [];
  let dropNext = false;
  const entries = await receiverEntries(async (kind, request) => {
    const stop = await scheduledNoticeGuard(request, kind, name => values.get(name));
    if (!stop) return new Response(null, { status: 503 });
    if (stop.status !== 204 || stop.headers.get('X-Nu-Notice-Mode') !== 'canary') return stop;
    const instant = request.headers.get('X-Canary-Occurrence');
    if (!validOccurrence(kind, instant) || await request.text() !== '{}') return new Response(null, { status: 400 });
    const recorded = await admitOnce(database, kind, instant);
    if (!recorded) return new Response(null, { status: 409 });
    if (recorded.first) accepted.push({ kind, ticket: recorded.id });
    const receipt = signedReceipt(signingKeys.get(kind), kind, instant, recorded.id);
    return new Response(null, { status: 204, headers: {
      'X-Nu-Notice-Mode': 'canary', 'X-Receipt-Id': receipt.id, 'X-Receipt-Signature': receipt.signature
    } });
  });
  const server = http.createServer(async (arrival, outgoing) => {
    try {
      assert.equal(arrival.socket.remoteAddress, loopback);
      const kind = /^\/notice\/(eod|monthly|payroll|rcm)$/.exec(arrival.url)?.[1];
      if (!kind) { outgoing.writeHead(503).end(); return; }
      // Local envelope is fixed, tiny and data-free. Reject excess bytes without buffering them.
      if (arrival.method === 'POST' && arrival.headers['content-length'] !== '2') {
        outgoing.writeHead(400).end(); return;
      }
      let payload = '';
      for await (const chunk of arrival) {
        if (payload.length + chunk.length > 2) { outgoing.writeHead(400).end(); return; }
        payload += chunk.toString('ascii');
      }
      const request = new Request('http://127.0.0.1/', {
        method: arrival.method, headers: {
          Authorization: arrival.headers.authorization ?? '',
          'X-Canary-Occurrence': arrival.headers['x-canary-occurrence'] ?? ''
        }, body: arrival.method === 'POST' ? payload : undefined
      });
      const response = await entries[kind](request);
      if (response.status === 204 && dropNext) {
        dropNext = false;
        outgoing.destroy(); // fault injected only after the independent database commit
        return;
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end();
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  const port = await listen(server);
  function send(kind, bearer, instant = '', method = 'POST') {
    assert.match(kind, /^(monthly|eod|payroll|rcm|unknown)$/);
    return new Promise((resolve, reject) => {
      const request = http.request({
        method, hostname: loopback, port, path: '/notice/' + kind, agent: false,
        headers: { 'Content-Type': 'application/json', Authorization: bearer, 'X-Canary-Occurrence': instant }
      }, response => {
        response.resume();
        response.once('end', () => resolve({
          status: response.statusCode, mode: response.headers['x-nu-notice-mode'],
          receipt: { id: response.headers['x-receipt-id'], signature: response.headers['x-receipt-signature'] }
        }));
      });
      request.once('error', reject);
      request.setTimeout(3000, () => request.destroy(new Error('loopback canary timed out')));
      request.end(method === 'POST' ? '{}' : undefined);
    });
  }
  return { port, send, accepted, loseNextAcknowledgement() { dropNext = true; }, close: () => close(server) };
}
