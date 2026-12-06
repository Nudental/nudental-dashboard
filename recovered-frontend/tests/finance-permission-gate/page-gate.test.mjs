// Financial Analytics permission gate: offline, inert, synthetic roles.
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
const pageDir = path.join(src, 'pages/financial-analytics');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');

const stubs = path.join(here, 'stubs.jsx');
const real = new Set(['../../constants/offices', '../../services/dentrixNormalizedService']);
const plugin = { name: 'fin-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.path === stubs || a.importer === stubs || a.importer.endsWith('stub-permissions.js')) return undefined;
    if (a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
    if (a.importer.includes(`${path.sep}services${path.sep}dentrixNormalizedService`) || a.importer.includes(`${path.sep}constants${path.sep}`)) {
      if (/ascendApi$|lib\/supabase$/.test(a.path)) return { path: stubs };
      return undefined;
    }
    if (real.has(a.path)) return undefined;
    if (/hooks\/useRolePermissions$/.test(a.path)) return { path: path.join(here, 'stub-permissions.js') };
    if (a.kind === 'entry-point') return undefined;
    return { path: stubs };
  });
} };

// Bundles the page (current source, or a given revision of it) with React.
async function bundle(pageSource) {
  const out = await esbuild.build({
    stdin: { contents: `${pageSource}\nexport { default as React } from 'react';\nexport { createRoot } from 'react-dom/client';\nexport { act } from 'react';`, resolveDir: pageDir, loader: 'jsx', sourcefile: 'index.jsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-gate-')), 'page.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/financial-analytics' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'localStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });

const current = await bundle(fs.readFileSync(path.join(pageDir, 'index.jsx'), 'utf8'));
const baseRev = process.env.FIN_BASE_REV;
const base = baseRev
  ? await bundle(execFileSync('git', ['show', `${baseRev}:recovered-frontend/src/pages/financial-analytics/index.jsx`], { cwd: src, encoding: 'utf8' }))
  : null;

const reply = (name) => {
  if (name === 'ascendApi.getProduction') return { grossProduction: 10, netProduction: 9, adjustments: -1 };
  if (name === 'ascendApi.getCollections') return { totalCollections: 8 };
  if (name === 'ascendApi.getPatients') return { newPatients: 1 };
  if (name === 'db.getAccessibleOffices') return [];
  return null;
};
const perms = (granted, loading = false) => () => ({ loading, permissionsMap: {}, hasPermission: (k) => granted.includes(k) });

async function render(mod, { profile, permissions, office, canSwitch }) {
  globalThis.__fin = { calls: [], reply, profile, permissions, office, canSwitch };
  const { React, createRoot, act } = mod;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => { root.render(React.createElement(mod.default)); });
  for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const result = { calls: globalThis.__fin.calls, denied: Boolean(c.querySelector('#denied')), content: Boolean(c.querySelector('[data-stub]')), loading: /Loading Financial Analytics/.test(c.textContent) };
  await act(async () => root.unmount()); c.remove();
  return result;
}

const STAFF = { id: 'u-staff', role: 'front_office' };
const NY = { id: 'u-ny', role: 'regional_manager' };
const OWNER = { id: 'u-owner', role: 'super_admin' };
const finance = (r) => r.calls.filter(([n]) => n.startsWith('ascendApi.') || n.startsWith('db.'));

test('denied account: AccessDenied and zero Finance or goal requests', async () => {
  const r = await render(current, { profile: STAFF, permissions: perms([]) });
  assert.equal(r.denied, true);
  assert.equal(r.content, false);
  assert.deepEqual(finance(r), []);
});

test('while permissions load: spinner and zero requests', async () => {
  const r = await render(current, { profile: NY, permissions: perms([], true) });
  assert.equal(r.loading, true);
  assert.deepEqual(finance(r), []);
});

for (const [label, profile, granted] of [
  ['Ny (finance.finance.view)', NY, ['finance.finance.view', 'finance.finance.analytics.view']],
  ['analytics:financial_view grant', NY, ['analytics:financial_view']],
  ['owner (super_admin)', OWNER, []],
]) {
  test(`allowed: ${label} gets the content and its data requests`, async () => {
    const r = await render(current, { profile, permissions: perms(granted) });
    assert.equal(r.denied, false);
    assert.equal(r.content, true);
    const f = finance(r);
    assert.ok(f.length > 0, 'content requests its data');
    const counts = Object.fromEntries(['ascendApi.getProduction', 'ascendApi.getCollections', 'ascendApi.getFinancialFilterOptions'].map((n) => [n, f.filter(([x]) => x === n).length]));
    assert.deepEqual(counts, { 'ascendApi.getProduction': 12, 'ascendApi.getCollections': 12, 'ascendApi.getFinancialFilterOptions': 1 }, 'trend data is complete: 12 months of production and collections');
  });
}

test('control: the unpatched page requests Finance data for a denied account', { skip: !base && 'set FIN_BASE_REV to run' }, async () => {
  const r = await render(base, { profile: STAFF, permissions: perms([]) });
  assert.equal(r.denied, true);
  const f = finance(r);
  const api = f.filter(([n]) => n.startsWith('ascendApi.')).length;
  const db = f.filter(([n]) => n.startsWith('db.')).length;
  console.log(`# control: ${api} Finance API requests and ${db} goal DB calls for a denied account`);
  assert.ok(api > 0);
});

// Positive-path request inventory (informational, asserted so drift is visible).
test('inventory: requests made by the allowed page on first load (all offices)', async () => {
  const r = await render(current, { profile: OWNER, permissions: perms([]) });
  const byName = {};
  for (const [n] of finance(r)) byName[n] = (byName[n] || 0) + 1;
  console.log(`# inventory all-offices: ${JSON.stringify(byName)}`);
  assert.equal(byName['ascendApi.getPatients'], 12);
});
test('inventory: a single-office account (office from context)', async () => {
  globalThis.__finOffice = 'b0abcc46-55e8-4529-a28f-eedf41c1d72e';
  const r = await render(current, { profile: { id: 'u-om', role: 'office_manager' }, permissions: perms(['finance.finance.view']), office: '54626997-57c2-4934-8743-1dabb4d176f4', canSwitch: false });
  const scopes = {};
  for (const c of finance(r)) if (c[0] === 'ascendApi.getProduction') scopes[c[3] ?? 'all-offices'] = (scopes[c[3] ?? 'all-offices'] || 0) + 1;
  console.log(`# inventory single-office getProduction by location: ${JSON.stringify(scopes)}`);
  assert.ok(Object.keys(scopes).length >= 1);
});
