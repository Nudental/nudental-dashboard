// Office Performance in the search menu follows the sidebar's scoped staff
// rule: active, approved general staff find it without the broad Office
// Performance grant; inactive or unapproved staff never do; every other role
// and item keeps its existing search behaviour. Uses the real navConfig
// (isNavItemVisible) and the real CommandPalette search index. Offline,
// inert, synthetic identities only.
// Optional control: OPS_BASE_SRC=<checkout of 6be6b5a>/recovered-frontend/src
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');

const STUB = `export const supabase = null; export const useAuth = () => ({}); export const useNavigate = () => () => {};
  export default function Stub() { return null; } export const DASHBOARD_API_ORIGIN = 'https://inert.invalid';`;
const plugin = { name: 'nav-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.namespace === 'stub' || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
    if (/(^|\/)(supabase|AuthContext|useRolePermissions|AppIcon|dashboardEnvironment|environmentPolicy)$|^react-router-dom$/.test(a.path)) return { path: a.path, namespace: 'stub' };
    return undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB, loader: 'jsx' }));
} };
async function loadNav(src) {
  const out = await esbuild.build({
    stdin: { contents: `export { NAV_GROUPS, isNavItemVisible } from './config/navConfig';
      export { buildSearchIndex } from './components/layout/CommandPalette';`, resolveDir: src, loader: 'jsx', sourcefile: 'entry.jsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'op-search-')), 'entry.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}
const m = await loadNav(path.resolve(here, '../../src'));
const baseSrc = process.env.OPS_BASE_SRC;
const base = baseSrc ? await loadNav(baseSrc) : null;

const children = (nav) => nav.NAV_GROUPS.flatMap((g) => g.children || []);
const opItems = children(m).filter((c) => c.id === 'office-performance');
const searched = (nav, profile, has) => new Set(nav.buildSearchIndex(nav.NAV_GROUPS, profile, has).map((i) => i.id));
const BROAD = ['performance:office_view', 'performance.office_performance.view'];
const has = (keys) => (k) => keys.includes(k);
const ALL = () => true;
const P = (role, o = {}) => ({ id: `u-${role}-${Object.keys(o).join('-')}`, role, is_active: true, is_approved: true,
  status: 'Active', email: 'synthetic@inert.invalid', office_id: 'synthetic-office', ...o });

test('the Office Performance nav item exists', () => assert.ok(opItems.length >= 1));

test('active approved general staff find Office Performance in search and the sidebar, with or without the broad grant', () => {
  for (const profile of [P('staff'), P('staff', { job_title: 'Front Desk' }), P('staff', { job_title: 'Dental Assistant' })]) {
    for (const perms of [has([]), has(BROAD), ALL]) {
      assert.equal(searched(m, profile, perms).has('office-performance'), true, `search ${profile.id}`);
      for (const item of opItems) assert.equal(m.isNavItemVisible(item, profile, perms), true, `sidebar ${profile.id}`);
    }
  }
});

test('inactive or unapproved staff never see Office Performance, even with the broad grant or every key', () => {
  for (const profile of [P('staff', { is_active: false }), P('staff', { is_approved: false }), P('staff', { is_active: false, is_approved: false })]) {
    for (const perms of [has([]), has(BROAD), ALL]) {
      assert.equal(searched(m, profile, perms).has('office-performance'), false, `search ${profile.id}`);
      for (const item of opItems) assert.equal(m.isNavItemVisible(item, profile, perms), false, `sidebar ${profile.id}`);
    }
  }
});

test('search and sidebar agree on Office Performance for staff in every state', () => {
  for (const profile of [P('staff'), P('staff', { is_active: false }), P('staff', { is_approved: false })]) {
    for (const perms of [has([]), has(BROAD)]) {
      const sidebar = opItems.some((item) => m.isNavItemVisible(item, profile, perms));
      assert.equal(searched(m, profile, perms).has('office-performance'), sidebar, profile.id);
    }
  }
});

test('other roles keep the permission-based Office Performance search rule', () => {
  for (const role of ['office_manager', 'admin', 'regional_manager', 'insurance_verifier', 'marketing']) {
    assert.equal(searched(m, P(role), has([])).has('office-performance'), false, `${role} without grant`);
    assert.equal(searched(m, P(role), has(['performance:office_view'])).has('office-performance'), true, `${role} with grant`);
  }
  assert.equal(searched(m, P('super_admin'), has([])).has('office-performance'), true, 'super admin');
});

test('control: every other search item is unchanged for every role, and the base hid Office Performance from staff', { skip: !base && 'set OPS_BASE_SRC to run' }, () => {
  const roles = ['staff', 'office_manager', 'admin', 'regional_manager', 'regional_clinical_manager', 'super_admin', 'insurance_verifier', 'marketing'];
  for (const role of roles) for (const profile of [P(role), P(role, { is_active: false }), P(role, { is_approved: false })]) {
    for (const perms of [has([]), has(BROAD), ALL]) {
      const now = searched(m, profile, perms);
      const before = searched(base, profile, perms);
      now.delete('office-performance'); before.delete('office-performance');
      assert.deepEqual([...now].sort(), [...before].sort(), `${profile.id}`);
      if (role !== 'staff') assert.equal(searched(m, profile, perms).has('office-performance'), searched(base, profile, perms).has('office-performance'), `${profile.id} office-performance unchanged`);
    }
  }
  assert.equal(searched(base, P('staff'), has([])).has('office-performance'), false, 'base: active staff could not find it');
  // Sidebar decisions are byte-for-byte the same rule as before for every item.
  for (const role of roles) for (const item of children(m)) {
    const b = children(base).find((c) => c.id === item.id && c.route === item.route);
    assert.equal(m.isNavItemVisible(item, P(role), has([])), base.isNavItemVisible(b, P(role), has([])), `${role} ${item.id}`);
  }
});
