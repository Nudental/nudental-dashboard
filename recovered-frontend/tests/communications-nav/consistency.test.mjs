// Office Texts / Internal Campaigns: the sidebar, the search menu (command
// palette) and the clinical route shell all follow the one communications
// entitlement (communicationsAccess). No role list, permission key or clinical
// route allowance grants messaging. Offline, inert, synthetic identities only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');

// Everything outside the navigation rules is an inert stub.
const STUB = `
  const q = { select: () => q, eq: () => q, in: () => q, order: () => q,
    then: (r, j) => Promise.resolve(globalThis.__db(q._t)).then(r, j) };
  export const supabase = { from: (t) => { q._t = t; return q; } };
  export const useAuth = () => ({}); export const useNavigate = () => () => {};
  export default function Stub() { return null; }
  export const DASHBOARD_API_ORIGIN = 'https://inert.invalid'; export const DASHBOARD_PORTAL_ORIGIN = null;`;
const plugin = { name: 'nav-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.namespace === 'stub' || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
    if (/(^|\/)(supabase|AuthContext|useRolePermissions|AppIcon|dashboardEnvironment|environmentPolicy)$|^react-router-dom$/.test(a.path)) {
      return { path: a.path, namespace: 'stub' };
    }
    return undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB, loader: 'jsx' }));
} };

const out = await esbuild.build({
  stdin: { contents: `
    export { NAV_GROUPS, isNavItemVisible } from './config/navConfig';
    export { buildSearchIndex } from './components/layout/CommandPalette';
    export { clinicalRoute } from './config/clinicalAccess';
    export { communicationsAccess, communicationsNavVisible, isCommunicationsPath, NY_PROFILE_ID } from './config/communicationsAccess';
    export { loadCommunicationsOffices } from './pages/patient-follow-up/communicationsOffices';`,
    resolveDir: src, loader: 'jsx', sourcefile: 'entry.jsx' },
  bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
  nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
  plugins: [plugin], logLevel: 'silent',
});
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'comm-nav-')), 'entry.mjs');
fs.writeFileSync(file, out.outputFiles[0].text);
const m = await import(pathToFileURL(file).href);

const ITEMS = ['office-texts', 'internal-campaigns'];
const item = (id) => m.NAV_GROUPS.flatMap((g) => g.children || []).find((c) => c.id === id);
const searched = (profile, hasPermission) => new Set(m.buildSearchIndex(m.NAV_GROUPS, profile, hasPermission).map((i) => i.id));
const ALL = () => true;   // hostile: every permission key granted
const NONE = () => false;

// Synthetic principals (no real identities except the pinned Ny constant the rule already names).
const OFFICE_A = '220372a5-afae-49c9-8a0c-f4c0717ff352';
const OFFICE_B = '54626997-57c2-4934-8743-1dabb4d176f4';
const P = (role, o = {}) => ({ id: `u-${role}-${Object.keys(o).join('-')}`, role, is_active: true, is_approved: true,
  status: 'Active', email: 'synthetic@inert.invalid', office_id: OFFICE_A, ...o });
const ENTITLED = {
  'general staff': P('staff', { job_title: 'General Staff' }),
  'front staff': P('staff', { job_title: 'Front Desk' }),
  'back staff': P('staff', { job_title: 'Dental Assistant' }),
  'office manager': P('office_manager'),
  'super admin': P('super_admin'),
  'Ny (pinned)': P('regional_manager', { id: m.NY_PROFILE_ID, email: 'ny@thenudental.com' }),
};
const DENIED = {
  'clinical manager': P('regional_clinical_manager'),
  'clinical manager, every permission': P('regional_clinical_manager', { job_title: 'Office Manager' }),
  'regional manager (multi-office)': P('regional_manager', { office_id: null }),
  'regional manager with Ny email only': P('regional_manager', { email: 'ny@thenudental.com' }),
  admin: P('admin'),
  'insurance verifier': P('insurance_verifier'),
  marketing: P('marketing'),
  'staff, inactive': P('staff', { is_active: false }),
  'staff, unapproved': P('staff', { is_approved: false }),
  'office manager, inactive': P('office_manager', { is_active: false }),
  'no profile': null,
};

test('communications items are recognised by id and by route', () => {
  for (const id of ITEMS) assert.ok(item(id), id);
  assert.equal(m.communicationsNavVisible({ id: 'x', route: '/Office-Texts/' }, ENTITLED['general staff']), true);
  assert.equal(m.communicationsNavVisible({ id: 'x', route: '/internal-campaigns' }, DENIED['clinical manager']), false);
  assert.equal(m.communicationsNavVisible({ id: 'operations', route: '/operations' }, ENTITLED['general staff']), null);
  assert.equal(m.isCommunicationsPath('/office-calls'), false);
});

test('entitled accounts see both items in the sidebar and in search, with or without other permissions', () => {
  for (const [name, profile] of Object.entries(ENTITLED)) {
    for (const perms of [NONE, ALL]) {
      const found = searched(profile, perms);
      for (const id of ITEMS) {
        assert.equal(m.isNavItemVisible(item(id), profile, perms), true, `${name}: sidebar ${id}`);
        assert.equal(found.has(id), true, `${name}: search ${id}`);
      }
    }
  }
});

test('denied accounts see neither item anywhere, even with every permission key granted', () => {
  for (const [name, profile] of Object.entries(DENIED)) {
    for (const perms of [NONE, ALL]) {
      const found = searched(profile, perms);
      for (const id of ITEMS) {
        assert.equal(m.isNavItemVisible(item(id), profile, perms), false, `${name}: sidebar ${id}`);
        assert.equal(found.has(id), false, `${name}: search ${id}`);
      }
    }
  }
});

test('sidebar, search and the entitlement agree for every account', () => {
  for (const [name, profile] of Object.entries({ ...ENTITLED, ...DENIED })) {
    const entitled = m.communicationsAccess(profile) !== null;
    const found = searched(profile, ALL);
    for (const id of ITEMS) {
      assert.equal(m.isNavItemVisible(item(id), profile, ALL), entitled, `${name}: sidebar ${id}`);
      assert.equal(found.has(id), entitled, `${name}: search ${id}`);
    }
  }
});

test('the clinical route shell never grants messaging', () => {
  for (const p of ['/office-texts', '/internal-campaigns', '/Office-Texts/', '/INTERNAL-CAMPAIGNS']) {
    assert.equal(m.clinicalRoute(p), 'communications', p);
  }
  assert.equal(m.communicationsAccess(DENIED['clinical manager']), null);
  // Clinical routes that are not messaging keep their existing decision.
  for (const p of ['/purchasing-records', '/patient-follow-up', '/office-calls', '/operations']) assert.equal(m.clinicalRoute(p), 'open', p);
  assert.equal(m.clinicalRoute('/financial-analytics'), 'restricted');
});

test('other search items keep their existing role and permission rules', () => {
  const staff = ENTITLED['general staff'];
  // Office Performance follows the sidebar's scoped staff rule (tests/office-performance-search).
  const before = [...searched(staff, NONE)].filter((id) => !ITEMS.includes(id) && id !== 'office-performance');
  for (const id of before) {
    const child = item(id);
    if (child?.roles) assert.ok(child.roles.includes('staff'), id);
    if (child?.permission) assert.fail(`${id} needs ${child.permission} but was listed without it`);
  }
  assert.equal(searched(staff, NONE).has('transaction-audit'), false);
});

test('multi-office: assigned users choose only their explicit offices; a wildcard grants none', async () => {
  const tables = (rows) => (t) => t === 'user_office_assignments'
    ? { data: rows, error: null }
    : { data: [{ id: OFFICE_B, name: 'Brick' }, { id: OFFICE_A, name: 'Eatontown' }].filter((o) => o.id === OFFICE_A || rows.some((r) => r.office_id === o.id)), error: null };
  globalThis.__db = tables([{ office_id: OFFICE_B, all_offices: false }]);
  assert.deepEqual((await m.loadCommunicationsOffices('u-staff', OFFICE_A)).map((o) => o.key), ['brick', 'eatontown']);
  globalThis.__db = tables([{ office_id: null, all_offices: true }]);
  assert.deepEqual((await m.loadCommunicationsOffices('u-om', null)).map((o) => o.key), [], 'wildcard alone grants no office');
  globalThis.__db = () => ({ data: null, error: { message: 'denied' } });
  await assert.rejects(m.loadCommunicationsOffices('u-staff', OFFICE_A), 'a failed read is an error, never a fallback');
  // A multi-office regional manager (not Ny) has no messaging entitlement at all.
  assert.equal(m.communicationsAccess(DENIED['regional manager (multi-office)']), null);
  assert.equal(m.communicationsAccess(ENTITLED['Ny (pinned)']), 'full');
  assert.equal(m.communicationsAccess(ENTITLED['general staff']), 'assigned');
});
