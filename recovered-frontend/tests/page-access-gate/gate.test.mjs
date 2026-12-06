// System Dashboard and Audit Reports: page authorization must never crash the
// page (hook order) or request data before access is decided. Offline, inert,
// synthetic principals; realistic loading and role/account transitions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');
const stubs = path.join(here, 'stubs.jsx');
const permsStub = path.join(here, 'perms-stub.js');
const frontendModules = path.resolve(src, '../node_modules');

const STUBBED = /contexts\/AuthContext$|hooks\/useRbacGuard$|components\/AppIcon$|components\/layout\/Breadcrumb$|lib\/supabase$|services\/(ascendSyncService|dentrixIngestionService|notificationsService|ascendApi)$/;
const plugin = { name: 'gate-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.importer === stubs || a.importer === permsStub || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/hooks\/useRolePermissions$/.test(a.path)) return { path: permsStub };
    if (STUBBED.test(a.path)) return { path: stubs };
    return undefined;
  });
} };

async function bundle(pageFile, source) {
  const dir = path.dirname(path.join(src, pageFile));
  const out = await esbuild.build({
    stdin: { contents: `${source}
      export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';`,
    resolveDir: dir, loader: 'jsx', sourcefile: path.basename(pageFile) },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules'), frontendModules], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), 'page.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0; // the System Dashboard's 60 s auto-refresh is not under test
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); globalThis.setInterval = realSetInterval; });

const PAGES = {
  system: { file: 'pages/admin-system-dashboard/index.jsx', permission: 'admin.system.view' },
  audit: { file: 'pages/audit-reports/index.jsx', permission: 'finance.audit_reports.view' },
};
const load = (rev) => Promise.all(Object.entries(PAGES).map(async ([k, p]) => {
  const source = rev ? execFileSync('git', ['show', `${rev}:recovered-frontend/src/${p.file}`], { cwd: src, encoding: 'utf8' }) : fs.readFileSync(path.join(src, p.file), 'utf8');
  return [k, await bundle(p.file, source)];
})).then(Object.fromEntries);
const current = await load(null);
const baseRev = process.env.GATE_BASE_REV;
const base = baseRev ? await load(baseRev) : null;

const RM = { id: 'u-rm', role: 'regional_manager', email: 'rm@example.invalid' };
const ADMIN = { id: 'u-admin', role: 'admin', email: 'admin@example.invalid' };
const OWNER = { id: 'u-owner', role: 'super_admin', email: 'owner@example.invalid' };
const perms = (granted = [], loading = false) => ({ loading, permissionsMap: {}, hasPermission: (k) => !loading && granted.includes(k) });

// Mounts the page inside an error boundary and walks it through a sequence of
// auth/permission states, the way the real providers deliver them.
async function walk(mod, steps) {
  const { React, createRoot, act } = mod;
  const errors = [];
  class Boundary extends React.Component {
    constructor(p) { super(p); this.state = { failed: false }; }
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(e) { errors.push(String(e?.message || e)); }
    render() { return this.state.failed ? React.createElement('div', { id: 'boundary' }, 'Something went wrong') : this.props.children; }
  }
  const quiet = console.error; console.error = () => {};
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  const seen = [];
  try {
    for (const step of steps) {
      globalThis.__gate = { ...(globalThis.__gate || {}), ...step, calls: [] };
      await act(async () => { root.render(React.createElement(Boundary, null, React.createElement(mod.default))); });
      for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      seen.push({ boundary: Boolean(c.querySelector('#boundary')), denied: Boolean(c.querySelector('#denied')), holding: /Checking access/.test(c.textContent), calls: [...globalThis.__gate.calls], text: c.textContent });
    }
  } finally {
    await act(async () => root.unmount()); c.remove(); console.error = quiet;
  }
  return { seen, errors };
}
const signedIn = (profile, p) => ({ user: { id: profile.id }, profile, perms: p });

for (const [key, page] of Object.entries(PAGES)) {
  test(`${key}: regional manager without the permission - loading then denied, no crash, no data requests`, async () => {
    const { seen, errors } = await walk(current[key], [signedIn(RM, perms([], true)), signedIn(RM, perms([]))]);
    assert.deepEqual(errors, []);
    assert.ok(seen[0].holding && !seen[0].denied);
    assert.ok(seen[1].denied && !seen[1].boundary);
    assert.deepEqual(seen.flatMap((s) => s.calls), []);
  });

  test(`${key}: control - the unpatched page crashes for the same transition`, { skip: !base && 'set GATE_BASE_REV to run' }, async () => {
    const { seen, errors } = await walk(base[key], [signedIn(RM, perms([], true)), signedIn(RM, perms([]))]);
    assert.ok(seen[1].boundary, 'the base page reaches the error boundary');
    assert.match(errors.join(' '), /hooks/i);
  });

  test(`${key}: admin - loading then content, and only then its data requests`, async () => {
    const { seen, errors } = await walk(current[key], [signedIn(ADMIN, perms([], true)), signedIn(ADMIN, perms([]))]);
    assert.deepEqual(errors, []);
    assert.deepEqual(seen[0].calls, [], 'nothing requested while access is undecided');
    assert.ok(!seen[1].denied && !seen[1].holding && !seen[1].boundary);
    if (key === 'system') assert.ok(seen[1].calls.includes('fetchSyncLogs'));
  });

  test(`${key}: account switch admin -> regional manager (auth first, profile later) - held, then denied; never the old content`, async () => {
    const { seen, errors } = await walk(current[key], [
      signedIn(ADMIN, perms([])),
      { user: { id: RM.id }, profile: ADMIN, perms: perms([]) }, // auth switched, profile not yet
      { user: { id: RM.id }, profile: RM, perms: perms([], true) },
      signedIn(RM, perms([])),
      signedIn(OWNER, perms([])),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[1].holding && seen[2].holding, 'held during the switch');
    assert.deepEqual(seen[1].calls.concat(seen[2].calls, seen[3].calls), [], 'no requests for the incoming account until allowed');
    assert.ok(seen[3].denied);
    assert.ok(!seen[4].denied && !seen[4].holding && !seen[4].boundary, 'next allowed account mounts fresh');
  });

  test(`${key}: same account demoted admin -> regional manager, and a revoked grant - denied without a crash`, async () => {
    const { seen, errors } = await walk(current[key], [
      signedIn(ADMIN, perms([])),
      signedIn({ ...ADMIN, role: 'regional_manager' }, perms([], true)),
      signedIn({ ...ADMIN, role: 'regional_manager' }, perms([])),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[1].holding && seen[2].denied);
  });
}

test('system: a regional manager holding admin.system.view stays denied (effective admin-only rule, not widened)', async () => {
  const { seen, errors } = await walk(current.system, [signedIn(RM, perms(['admin.system.view']))]);
  assert.deepEqual(errors, []);
  assert.ok(seen[0].denied);
  assert.deepEqual(seen[0].calls, []);
});

test('audit: a regional manager with finance.audit_reports.view keeps access; losing it denies without a crash', async () => {
  const { seen, errors } = await walk(current.audit, [
    signedIn(RM, perms(['finance.audit_reports.view'])),
    signedIn(RM, perms([])),
  ]);
  assert.deepEqual(errors, []);
  assert.ok(!seen[0].denied && !seen[0].holding && !seen[0].boundary);
  assert.ok(seen[1].denied && !seen[1].boundary);
});
