import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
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
    for (let i = 0; i < 2; i++) {
      const client = pg.getPgClient('postgres', loopback);
      await client.connect();
      clients.push(client);
    }
    return { scheduler: clients[0], transporter: clients[1], cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function openCanary(tokens) {
  const values = new Map();
  for (const [kind, token] of tokens) {
    values.set('NU_NOTICE_' + kind.toUpperCase() + '_MODE', 'canary');
    values.set('NU_NOTICE_' + kind.toUpperCase() + '_SHA256', createHash('sha256').update(token).digest('hex'));
  }
  const accepted = [];
  const server = http.createServer(async (arrival, outgoing) => {
    try {
      assert.equal(arrival.socket.remoteAddress, loopback);
      const kind = /^\/notice\/(eod|monthly|payroll|rcm)$/.exec(arrival.url)?.[1];
      const request = new Request('http://127.0.0.1/', {
        method: arrival.method, headers: { Authorization: arrival.headers.authorization ?? '' }
      });
      const stop = await scheduledNoticeGuard(request, kind, name => values.get(name));
      // No delivery implementation. Even a misconfigured guard cannot fall through to one.
      if (!stop) { outgoing.writeHead(503).end(); return; }
      if (stop.status === 204 && stop.headers.get('X-Nu-Notice-Mode') === 'canary') {
        accepted.push({ kind, ticket: arrival.headers['x-canary-ticket'] });
      }
      outgoing.writeHead(stop.status, Object.fromEntries(stop.headers)).end();
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  const port = await listen(server);
  function send(kind, bearer, ticket = 'negative-control', method = 'POST') {
    assert.match(kind, /^(monthly|eod|payroll|rcm|unknown)$/);
    return new Promise((resolve, reject) => {
      const request = http.request({
        method, hostname: loopback, port, path: '/notice/' + kind, agent: false,
        headers: { 'Content-Type': 'application/json', Authorization: bearer, 'X-Canary-Ticket': ticket }
      }, response => {
        response.resume();
        response.once('end', () => resolve({ status: response.statusCode, mode: response.headers['x-nu-notice-mode'] }));
      });
      request.once('error', reject);
      request.setTimeout(3000, () => request.destroy(new Error('loopback canary timed out')));
      request.end(method === 'POST' ? '{}' : undefined);
    });
  }
  return { port, send, accepted, close: () => close(server) };
}
