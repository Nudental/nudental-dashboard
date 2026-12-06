#!/usr/bin/env node
// Self-test of adapt-password-pages.mjs on a locally built, minified fixture.
//
// The fixture is `vite build` of codex/release-5685575a with only AuthContext.jsx
// replaced by the reviewed provider, so the four pages are the original
// (unpatched) code minified by the same Vite/esbuild, as in the frozen entry.
// The adapter's page step is applied to that entry and the result is driven in
// Chromium. Every request is answered in-process by Playwright routing: the
// app files from disk, Supabase/auth/API from an inert stub that acts only for
// the bearer token's `sub`. Sessions are unsigned synthetic JWTs. Nothing
// leaves the machine and no real credential, password or account is used.
//
//   NU_DASHBOARD_TOOLCHAIN=<package.json with esbuild 0.19.12 + acorn 8.16.0>
//   FIXTURE_BUILD=<vite build output dir> FIXTURE_SOURCE=<recovered-frontend dir>
//   [FIXTURE_BASE_BUILD=<vite build of the unpatched base, for the confirmation control>]
//   node test-adapter-fixture.mjs
//
// Built with: VITE_SUPABASE_URL=https://inert.invalid VITE_SUPABASE_ANON_KEY=inert-anon-key vite build

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adaptEntryPages, compileHelper } from './adapt-password-pages.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const req = createRequire(process.env.NU_DASHBOARD_TOOLCHAIN);
const esbuild = req('esbuild');
const acorn = req('acorn');
const { chromium } = createRequire(import.meta.url)('playwright');
const build = path.resolve(process.env.FIXTURE_BUILD);
const source = path.resolve(process.env.FIXTURE_SOURCE);

// ── Adapt the fixture entry ────────────────────────────────────────────────
const html = fs.readFileSync(path.join(build, 'index.html'), 'utf8');
const entryName = /src="\/(assets\/index-[^"]+\.js)"/.exec(html)[1];
const entryText = fs.readFileSync(path.join(build, entryName), 'utf8');
const helperCode = compileHelper(esbuild, fs.readFileSync(path.join(source, 'src/lib/sessionBoundPassword.js'), 'utf8'));
const adapted = adaptEntryPages(entryText, { acorn, helperCode });
const adaptedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-fixture-adapted-'));
fs.cpSync(build, adaptedDir, { recursive: true });
fs.writeFileSync(path.join(adaptedDir, entryName), adapted.out);

// ── Inert browser harness ──────────────────────────────────────────────────
const APP = 'https://fixture.test';
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, sid, n = 0) => `${b64url({ alg: 'none' })}.${b64url({ sub, session_id: sid, role: 'authenticated', aud: 'authenticated', exp: 4102444800, iat: 1700000000 + n })}.inert`;
const claims = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')); } catch { return null; } };
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const PASSWORD = 'Inert-Test-Pass-1234!';
const sessionFor = (sub, sid) => ({ access_token: jwt(sub, sid), refresh_token: `inert-${sub}-${sid}`, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: sub, aud: 'authenticated', email: `${sub}@inert.invalid` } });
const profile = (id, must) => ({ id, email: `${id}@inert.invalid`, full_name: 'Inert', username: 'inert', role: 'staff', office_id: null, status: 'Active', is_active: true, is_approved: true, must_change_password: must, profile_photo_url: null, phone: null, phone_number: null, phone_verified: false, job_title: null, theme: null, has_executive_view: false, created_at: '2026-01-01T00:00:00Z' });
const STORAGE_KEY = 'sb-inert-auth-token';

async function run(dir, scenario) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const requests = [];
  const profiles = new Map([[A, profile(A, scenario.mustChange ?? false)], [B, profile(B, false)]]);
  await context.route('**/*', async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.origin === APP) {
      let p = url.pathname === '/' || !path.extname(url.pathname) ? '/index.html' : url.pathname;
      if (p === '/recover-account') p = '/recover-account.html';
      const file = path.join(dir, p);
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' }[path.extname(file)] || 'application/octet-stream';
      return route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: type });
    }
    const token = (r.headers().authorization || '').replace(/^Bearer /, '');
    const c = claims(token);
    const rec = { method: r.method(), host: url.host, path: url.pathname, search: decodeURIComponent(url.search), sub: c?.sub ?? null, sid: c?.session_id ?? null, body: r.postData() };
    requests.push(rec);
    const cors = { 'access-control-allow-origin': r.headers().origin || APP, 'access-control-allow-credentials': 'true', vary: 'Origin' };
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': r.headers()['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' } });
    if (url.host === 'inert.invalid') {
      if (url.pathname === '/auth/v1/user') {
        if (!c) return json(401, { code: 'bad_jwt', msg: 'invalid JWT' });
        return json(200, { id: c.sub, aud: 'authenticated', email: `${c.sub}@inert.invalid` });
      }
      if (url.pathname === '/rest/v1/user_profiles') {
        const id = /id=eq\.([^&]+)/.exec(rec.search)?.[1];
        const row = profiles.get(id);
        const one = (r.headers().accept || '').includes('vnd.pgrst.object');
        if (!c || !row || (r.method() === 'PATCH' && id !== c.sub)) return one ? json(406, { code: 'PGRST116', message: '0 rows' }) : json(200, []);
        if (r.method() === 'PATCH') Object.assign(row, JSON.parse(r.postData() || '{}'));
        return json(200, one ? row : [row]);
      }
      if (url.pathname.startsWith('/rest/v1/')) return json(200, []);
      return json(200, {});
    }
    if (url.pathname.endsWith('/v2/auth/check-trusted-device')) return json(200, scenario.trusted === false ? { trusted: false, delivery_hint: 'i***@inert.invalid' } : { trusted: true });
    return json(200, {});
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e.message).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  if (scenario.session) await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, [STORAGE_KEY, JSON.stringify(scenario.session)]);
  try {
    await page.goto(APP + scenario.path, { waitUntil: 'load' });
    await scenario.drive(page, { requests, profiles });
  } catch (err) {
    const body = await page.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => '');
    throw new Error(`${err.message.split('\n')[0]} | url=${page.url()} | body=${JSON.stringify(body)} | errors=${JSON.stringify(consoleErrors.slice(0, 3))}`);
  } finally {
    await browser.close();
  }
  return requests.filter((x) => x.method === 'PUT' || x.method === 'PATCH').map((x) => [x.method, x.path, x.sub, x.sid]);
}

const fill = async (page, first, second) => { await page.fill(first, PASSWORD); await page.fill(second, PASSWORD); };
const silentSwitch = (page, s) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(s)]);
const settle = (page) => page.waitForTimeout(400);

// Submits, then requires the confirmation to stay on screen (no fresh form)
// until the countdown ends and the app reaches the expected destination.
const confirmThen = (dest) => async (page) => {
  await page.waitForSelector('#newPassword');
  await fill(page, '#newPassword', '#confirmPassword');
  await page.click('button[type=submit]');
  await page.waitForSelector('text=Password Updated', { timeout: 4000 });
  for (let i = 0; i < 6; i += 1) {
    await page.waitForTimeout(500);
    if (new URL(page.url()).pathname !== '/change-password') break;
    const shown = await page.evaluate(() => ({ text: /Password Updated/.test(document.body.innerText), form: Boolean(document.querySelector('#newPassword')) }));
    if (!shown.text || shown.form) throw new Error(`confirmation lost while still on /change-password: ${JSON.stringify(shown)}`);
  }
  await page.waitForURL((u) => new URL(u).pathname === dest, { timeout: 8000 });
  await page.waitForTimeout(500);
  if (await page.$('#newPassword')) throw new Error('a change-password form is showing at the destination');
};

const scenarios = {
  'change-password normal': {
    path: '/change-password', session: sessionFor(A, 'sa1'), mustChange: true,
    drive: async (page) => { await page.waitForSelector('#newPassword'); await fill(page, '#newPassword', '#confirmPassword'); await page.click('button[type=submit]'); await settle(page); },
    expect: [['PUT', '/auth/v1/user', A, 'sa1'], ['PATCH', '/rest/v1/user_profiles', A, 'sa1']],
  },
  'change-password confirmation stays, then the dashboard (trusted device)': {
    path: '/change-password', session: sessionFor(A, 'sa1'), mustChange: true,
    drive: confirmThen('/'),
    expect: [['PUT', '/auth/v1/user', A, 'sa1'], ['PATCH', '/rest/v1/user_profiles', A, 'sa1']],
  },
  'change-password confirmation stays, then the OTP challenge (untrusted device)': {
    path: '/change-password', session: sessionFor(A, 'sa1'), mustChange: true, trusted: false,
    drive: confirmThen('/otp-challenge'),
    expect: [['PUT', '/auth/v1/user', A, 'sa1'], ['PATCH', '/rest/v1/user_profiles', A, 'sa1']],
  },
  'change-password silent switch to B before submit': {
    path: '/change-password', session: sessionFor(A, 'sa1'), mustChange: true,
    drive: async (page) => { await page.waitForSelector('#newPassword'); await fill(page, '#newPassword', '#confirmPassword'); await silentSwitch(page, sessionFor(B, 'sb1')); await page.click('button[type=submit]'); await settle(page); },
    expect: [],
  },
  'account-settings normal': {
    path: '/settings', session: sessionFor(A, 'sa1'),
    drive: async (page) => { await page.waitForSelector('input[type=password]'); const [n, c] = await page.$$('input[type=password]'); await n.fill(PASSWORD); await c.fill(PASSWORD); await page.getByRole('button', { name: 'Update Password' }).click(); await settle(page); },
    expect: [['PUT', '/auth/v1/user', A, 'sa1']],
  },
  'account-settings silent switch to B before submit': {
    path: '/settings', session: sessionFor(A, 'sa1'),
    drive: async (page) => { await page.waitForSelector('input[type=password]'); const [n, c] = await page.$$('input[type=password]'); await n.fill(PASSWORD); await c.fill(PASSWORD); await silentSwitch(page, sessionFor(B, 'sb1')); await page.getByRole('button', { name: 'Update Password' }).click(); await settle(page); },
    expect: [],
  },
  'reset-password recovery link': {
    path: `/reset-password#access_token=${jwt(A, 'srec')}&refresh_token=inert-rec&expires_in=3600&expires_at=4102444800&token_type=bearer&type=recovery`,
    drive: async (page) => { await page.waitForSelector('#password'); await fill(page, '#password', '#confirmPassword'); await page.click('button[type=submit]'); await page.waitForSelector('text=Password Updated'); },
    expect: [['PUT', '/auth/v1/user', A, 'srec']],
  },
  'reset-password ordinary signed-in session (no recovery provenance)': {
    path: '/reset-password', session: sessionFor(B, 'sb1'),
    drive: async (page) => { if (await page.waitForSelector('#password', { timeout: 2500 }).catch(() => null)) { await fill(page, '#password', '#confirmPassword'); await page.click('button[type=submit]'); await settle(page); } },
    expect: [],
  },
  'reset-password forced': {
    path: '/reset-password?force=1', session: sessionFor(A, 'sa1'), mustChange: true,
    drive: async (page) => { await page.waitForSelector('#password'); await fill(page, '#password', '#confirmPassword'); await page.click('button[type=submit]'); await page.waitForSelector('text=Password Updated'); },
    expect: [['PUT', '/auth/v1/user', A, 'sa1'], ['PATCH', '/rest/v1/user_profiles', A, 'sa1']],
  },
};

const only = process.env.FIXTURE_ONLY;
const results = {};
let failures = 0;
for (const [name, s] of Object.entries(scenarios)) {
  if (only && !name.includes(only)) continue;
  try {
    const got = await run(adaptedDir, s);
    assert.deepEqual(got, s.expect);
    results[name] = 'pass';
  } catch (err) {
    failures += 1;
    results[name] = `FAIL: ${err.message.split('\n').slice(0, 6).join(' ')}`;
  }
}
// Controls on the unadapted fixture: the original pages send the session the
// shared client holds at dispatch.
const controls = {};
// Control for the confirmation, on a build of the unpatched base (8d197fb):
// both writes succeed, yet the page loses its confirmation (FIXTURE_BASE_BUILD).
if (process.env.FIXTURE_BASE_BUILD && (!only || only.includes('confirmation'))) {
  const name = 'change-password confirmation stays, then the dashboard (trusted device)';
  try {
    await run(path.resolve(process.env.FIXTURE_BASE_BUILD), scenarios[name]);
    failures += 1; controls[name] = 'FAIL: control did not reproduce the lost confirmation';
  } catch (err) { controls[name] = `reproduced: ${err.message.split(' | ')[0]}`; }
}
for (const name of ['change-password silent switch to B before submit', 'account-settings silent switch to B before submit']) {
  if (only && !name.includes(only)) continue;
  try {
    const got = await run(build, scenarios[name]);
    controls[name] = got;
    if (!got.some(([m, , sub]) => m === 'PUT' && sub === B)) { failures += 1; controls[name] = ['FAIL: control did not reproduce', got]; }
  } catch (err) { failures += 1; controls[name] = `FAIL: ${err.message}`; }
}
const receipt = {
  fixtureEntry: entryName,
  fixtureEntrySha256: sha(entryText),
  adaptedEntrySha256: sha(adapted.out),
  sites: adapted.receipt.sites,
  totalPageEdits: adapted.receipt.totalEdits,
  helperCompiledSha256: sha(helperCode),
  adapted: results,
  unadaptedControls: controls,
  failures,
};
process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
process.exit(failures ? 1 : 0);
