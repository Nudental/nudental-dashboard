// Approved hosted QA decisions ported to release sources:
//  - the regional clinical manager gets Inventory and read-only purchase records
//    (no invoices, paid-invoice register, supply spending, evidence or edits) and
//    never gets financial report capabilities;
//  - a regional manager individually granted finance.regional_reports.view gets
//    the named four-office Financial Analytics report; an unknown grant fails closed.
// Offline and inert: synthetic principals, offices and amounts; every database,
// gateway and environment dependency is an in-memory stub.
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
const { JSDOM } = req('jsdom');
const stubs = path.join(here, 'stubs.jsx');
const autoStub = path.join(here, 'auto-stub.js');
const frontendModules = path.resolve(src, '../node_modules');

const EXPLICIT = /contexts\/AuthContext$|lib\/supabase$|lib\/dashboardFetch$|config\/dashboardEnvironment$/;
function plugin(real, extra = () => undefined) {
  return { name: 'boundary-stubs', setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.importer === stubs || a.importer === autoStub || a.importer.includes(`${path.sep}node_modules${path.sep}`) || a.namespace === 'auto') return undefined;
      if (a.path === 'recharts') return { path: 'recharts', namespace: 'charts' };
      if (a.kind === 'entry-point' || !a.path.startsWith('.')) return undefined;
      const special = extra(a); if (special) return special;
      if (EXPLICIT.test(a.path)) return { path: stubs };
      if (real.test(a.path)) return undefined;
      return { path: `${a.path}`, namespace: 'auto', pluginData: { importer: a.importer } };
    });
    b.onLoad({ filter: /.*/, namespace: 'charts' }, () => ({ resolveDir: here, loader: 'js', contents:
      `import React from 'react'; const box = (p) => React.createElement('div', { 'data-chart': '' }, p?.children);
       export const ResponsiveContainer = box, LineChart = box, CartesianGrid = box, XAxis = box, YAxis = box, Tooltip = box, Legend = box, Line = box;` }));
    b.onLoad({ filter: /.*/, namespace: 'auto' }, (a) => {
      const text = fs.existsSync(a.pluginData.importer) ? fs.readFileSync(a.pluginData.importer, 'utf8') : '';
      const names = new Set();
      for (const m of text.matchAll(/import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
        if (m[2] !== a.path) continue;
        const named = m[1].match(/\{([^}]*)\}/);
        if (named) named[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach((n) => names.add(n));
      }
      const lines = [`import { universal, component } from ${JSON.stringify(autoStub)};`];
      for (const n of names) lines.push(`export const ${n} = ${/^[A-Z]/.test(n) ? `component(${JSON.stringify(n)})` : /^use[A-Z]/.test(n) ? '() => universal()' : 'universal()'};`);
      lines.push(`export default component(${JSON.stringify(a.path)});`);
      return { contents: lines.join('\n'), loader: 'js', resolveDir: here };
    });
  } };
}

async function bundle(contents, plug) {
  const out = await esbuild.build({
    stdin: { contents: `${contents}
      export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';
      export { MemoryRouter, Routes, Route } from 'react-router-dom';`, resolveDir: src, loader: 'jsx', sourcefile: path.join(src, 'boundary-entry.jsx') },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules'), frontendModules],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' }, plugins: [plug], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-')), 'b.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'localStorage', 'sessionStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });
const quiet = console.error;

const REAL = /(^|\/)(useRolePermissions|navConfig|ownerRegister|clinicalAccess|communicationsAccess|purchasing-records|RegionalFinancialAnalytics|rcmReview|eassistReference)$/;
const core = await bundle(`
  export { default as useRolePermissions } from './hooks/useRolePermissions';
  export { NAV_GROUPS, isNavItemVisible } from './config/navConfig';
  export { default as PurchasingRecords } from './pages/purchasing-records';
  export { default as RegionalFinancialAnalytics } from './pages/financial-analytics/RegionalFinancialAnalytics';
  export { clinicalRoute } from './config/clinicalAccess';`, plugin(REAL));

// Synthetic people; office identifiers are the public office constants.
const BRICK = '54626997-57c2-4934-8743-1dabb4d176f4';
const STATEN = 'b0abcc46-55e8-4529-a28f-eedf41c1d72e';
const OFFICES = [{ id: BRICK, name: 'Brick', is_active: true }, { id: STATEN, name: 'Staten Island', is_active: true },
  { id: 'office-closed', name: 'Closed', is_active: false }];
const person = (id, role, extra = {}) => ({ id, role, office_id: null, status: 'Active', is_active: true, is_approved: true, ...extra });

function setup({ profile, user = profile && { id: profile.id }, db = {}, rpc, fetch, faults, perms }) {
  globalThis.__t = { calls: [], auth: { user, userProfile: profile, loading: false, profileLoading: false }, faults, perms,
    db: { role_permissions: [], purchasing_record_admins: [], staff_workflow_grants: [], named_payroll_permissions: [], insurance_daily_reviewers: [],
      user_office_assignments: [], offices: OFFICES, ...db },
    rpc: rpc || (() => ({ data: null, error: { message: 'unexpected rpc' } })), fetch: fetch || (() => ({ ok: false, status: 500 })) };
}
async function mount(mod, element, { route = '/', steps = 10 } = {}) {
  const { React, createRoot, act, MemoryRouter, Routes, Route } = mod;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  console.error = () => {};
  const app = () => React.createElement(MemoryRouter, { initialEntries: [route] },
    React.createElement(Routes, null, React.createElement(Route, { path: '*', element: element() })));
  const settle = async () => { for (let i = 0; i < steps; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  await act(async () => { root.render(app()); }); await settle();
  const view = {
    c, act, settle,
    text: () => c.textContent,
    buttons: () => [...c.querySelectorAll('button')].map((b) => b.textContent.trim()),
    click: async (label) => { const b = [...c.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, `button ${label}`); await act(async () => b.click()); await settle(); },
    rerender: async () => { await act(async () => { root.render(app()); }); await settle(); },
    unmount: async () => { await act(async () => root.unmount()); c.remove(); console.error = quiet; },
  };
  return view;
}

// ── Permission hook ──────────────────────────────────────────────────────────
function probe(mod, keys) {
  return () => mod.React.createElement(() => {
    const p = mod.useRolePermissions();
    globalThis.__t.result = { loading: p.loading, map: p.permissionsMap, has: Object.fromEntries(keys.map((k) => [k, p.hasPermission(k)])) };
    return null;
  });
}
const FIN_KEYS = ['finance.finance.view', 'reports:financial_view', 'analytics:financial_view', 'resources.reports.view', 'performance.monthly_trends.view',
  'admin.reconciliation.view', 'dashboard:executive_overview', 'view_reports', 'approve_entries'];

test('clinical manager: financial report capabilities are always withheld; inventory kept; purchasing manage only for named purchasing admins', async () => {
  const rows = [...FIN_KEYS, 'inventory:view', 'resources.inventory.view', 'purchasing.records.manage'].map((permission) => ({ role: 'regional_clinical_manager', permission, enabled: permission !== 'purchasing.records.manage' }));
  for (const named of [true, false]) {
    for (const resources of [false, true]) {
      const rcm = person('u-rcm', 'regional_clinical_manager');
      setup({ profile: rcm, user: { id: 'u-rcm', app_metadata: { nu_dashboard_resources: resources } },
        db: { role_permissions: rows, purchasing_record_admins: named ? [{ user_id: 'u-rcm' }] : [] } });
      const v = await mount(core, probe(core, [...FIN_KEYS, 'inventory:view', 'purchasing.records.manage', 'finance.regional_reports.view']));
      const { has, map } = globalThis.__t.result;
      for (const k of FIN_KEYS) assert.equal(has[k], false, `${k} (named=${named}, resources=${resources})`);
      assert.equal(has['inventory:view'], true);
      assert.equal(has['purchasing.records.manage'], named || resources, `manage (named=${named}, resources=${resources})`);
      assert.equal(map['finance.regional_reports.view'], false);
      assert.ok(!globalThis.__t.calls.some(([k, n]) => k === 'rpc' && n === 'regional_finance_report_access'));
      await v.unmount();
    }
  }
});

test('regional manager: the named finance flag is true, false or unknown (null) from the server check; inactive accounts never ask', async () => {
  const cases = [[{ data: true, error: null }, true], [{ data: false, error: null }, false], [{ data: null, error: { message: 'x' } }, null], [{ data: 'yes', error: null }, null]];
  for (const [answer, expected] of cases) {
    setup({ profile: person('u-rm', 'regional_manager'), rpc: (name) => (name === 'regional_finance_report_access' ? answer : { data: null, error: {} }) });
    const v = await mount(core, probe(core, ['finance.regional_reports.view']));
    assert.equal(globalThis.__t.result.map['finance.regional_reports.view'], expected, JSON.stringify(answer));
    assert.equal(globalThis.__t.result.has['finance.regional_reports.view'], expected === true);
    await v.unmount();
  }
  for (const extra of [{ is_active: false }, { is_approved: false }, { status: 'Suspended' }]) {
    setup({ profile: person('u-rm', 'regional_manager', extra), rpc: () => ({ data: true, error: null }) });
    const v = await mount(core, probe(core, ['finance.regional_reports.view']));
    assert.equal(globalThis.__t.result.map['finance.regional_reports.view'], false, JSON.stringify(extra));
    assert.equal(globalThis.__t.calls.filter(([k]) => k === 'rpc').length, 0, JSON.stringify(extra));
    await v.unmount();
  }
});

test('owner: insurance daily review still follows the named reviewer list (check order preserved)', async () => {
  for (const reviewer of [false, true]) {
    setup({ profile: person('u-own', 'super_admin'), db: { insurance_daily_reviewers: reviewer ? [{ user_id: 'u-own' }] : [] } });
    const v = await mount(core, probe(core, ['insurance.daily.review', 'finance.finance.view']));
    assert.equal(globalThis.__t.result.has['insurance.daily.review'], reviewer);
    assert.equal(globalThis.__t.result.has['finance.finance.view'], true);
    await v.unmount();
  }
});

// ── Navigation ───────────────────────────────────────────────────────────────
const items = () => core.NAV_GROUPS.flatMap((g) => g.children || g.items || []).filter((i) => i?.route);
test('navigation: the clinical manager sees only clinical routes; the owner-only register stays hidden for everyone but the owner check', () => {
  const rcm = person('u-rcm', 'regional_clinical_manager');
  const visible = items().filter((i) => core.isNavItemVisible(i, rcm, () => true));
  assert.ok(visible.length > 0);
  for (const i of visible) assert.equal(core.clinicalRoute(i.route), 'open', i.route + ' ' + i.id);
  assert.ok(!visible.some((i) => i.id === 'financial-analytics' || i.id === 'transaction-audit'));
  for (const role of ['regional_manager', 'admin', 'regional_clinical_manager']) {
    const audit = items().find((i) => i.id === 'transaction-audit');
    assert.equal(core.isNavItemVisible(audit, person('u-x', role), () => true), false, role);
  }
});

test('navigation: Financial Analytics is shown to a regional manager with the named grant only', () => {
  const fa = items().find((i) => i.id === 'financial-analytics');
  const rm = person('u-rm', 'regional_manager');
  assert.equal(core.isNavItemVisible(fa, rm, (k) => k === 'finance.regional_reports.view'), true);
  assert.equal(core.isNavItemVisible(fa, rm, () => false), false);
  assert.equal(core.isNavItemVisible(fa, person('u-om', 'office_manager'), (k) => k === 'finance.regional_reports.view'),
    core.isNavItemVisible(fa, person('u-om', 'office_manager'), () => false), 'the grant means nothing for other roles');
});

// ── Purchasing boundary ──────────────────────────────────────────────────────
const RECORD = { kind: 'order', source: 'synthetic', id: 'r1', item: 'Gloves', purchased: '2026-01-02', office_name: 'Brick', vendor: 'Vendor A',
  quantity: 2, received: 2, amount: 12.5, currency: 'USD', reference: 'PO-1', status: 'Received', evidence: 'INVOICE-SYNTH-1', reason: 'restock' };
const purchasingRpc = (name) => (name === 'purchasing_record_offices' ? { data: [{ id: BRICK, name: 'Brick' }], error: null }
  : name === 'purchasing_records' ? { data: { count: 1, rows: [RECORD] }, error: null } : { data: null, error: { message: 'x' } });

test('clinical manager purchasing: Inventory and read-only purchase records only; no invoices, register, spending, evidence or edits', async () => {
  window.history.replaceState(null, '', '/purchasing-records?view=supply-spending');
  test.after(() => window.history.replaceState(null, '', '/'));
  setup({ profile: person('u-rcm', 'regional_clinical_manager'), rpc: purchasingRpc });
  const v = await mount(core, () => core.React.createElement(core.PurchasingRecords));
  window.history.replaceState(null, '', '/');
  assert.deepEqual(v.buttons().filter((b) => ['Invoices', 'Purchases', 'Inventory'].includes(b)), ['Inventory', 'Purchases']);
  assert.match(v.text(), /Inventory & purchases/);
  assert.ok(v.c.querySelector('[data-stub="./OnHandStock"]'), 'inventory shown first');
  assert.equal(v.c.querySelector('a[href*="docs.google.com"]'), null, 'no paid invoice register link');
  assert.equal(v.c.querySelector('[data-stub="./VendorInvoices"]'), null);
  await v.click('Purchases');
  assert.doesNotMatch(v.text(), /Supply Spending|Add purchase record|INVOICE-SYNTH-1|Evidence|Change reason|paid invoice register/);
  assert.ok(!v.buttons().includes('Edit'));
  assert.equal(v.c.querySelector('[data-stub="./SupplySpending"]'), null);
  assert.equal(v.c.querySelector('[data-stub="./PurchaseEditor"]'), null);
  assert.match(v.text(), /Gloves/);
  assert.ok(globalThis.__t.calls.every(([k, n]) => k !== 'rpc' || ['purchasing_record_offices', 'purchasing_records'].includes(n)));
  await v.unmount();
});

test('other purchasing roles are unchanged: invoices first, register link, spending, add and edit', async () => {
  for (const role of ['admin', 'staff', 'super_admin']) {
    setup({ profile: person('u-' + role, role), rpc: purchasingRpc });
    const v = await mount(core, () => core.React.createElement(core.PurchasingRecords));
    assert.deepEqual(v.buttons().filter((b) => ['Invoices', 'Purchases', 'Inventory'].includes(b)), ['Invoices', 'Purchases', 'Inventory'], role);
    assert.ok(v.c.querySelector('a[href*="docs.google.com"]'), role);
    assert.ok(v.c.querySelector('[data-stub="./VendorInvoices"]'), role);
    await v.click('Purchases');
    assert.match(v.text(), /Supply Spending/); assert.match(v.text(), /Add purchase record/); assert.match(v.text(), /Evidence/);
    assert.ok(v.buttons().includes('Edit'), role);
    await v.unmount();
  }
});

test('purchasing: switching from a clinical account to an admin account rebuilds the workspace (no carried-over section)', async () => {
  setup({ profile: person('u-rcm', 'regional_clinical_manager'), rpc: purchasingRpc });
  const v = await mount(core, () => core.React.createElement(core.PurchasingRecords));
  await v.click('Purchases');
  globalThis.__t.auth = { ...globalThis.__t.auth, user: { id: 'u-adm' }, userProfile: person('u-adm', 'admin') };
  await v.rerender();
  assert.ok(v.c.querySelector('[data-stub="./VendorInvoices"]'), 'admin starts on invoices, not the previous section');
  await v.unmount();
});

// ── Named regional Financial Analytics ───────────────────────────────────────
const regionalBody = (url, over = {}) => {
  const p = url.searchParams;
  return { office_id: p.get('officeId'), period_start: p.get('startDate'), period_end: p.get('endDate'), as_of_date: p.get('endDate'),
    daily: { source: 'dentrix_ascend', coverage: 'reported', rows: [
      { activity_date: p.get('startDate'), gross_production: 100, collections_total: 0, payment_transactions: 0, completed_procedures: 3 },
      { activity_date: p.get('endDate'), gross_production: null, collections_total: Infinity, payment_transactions: null, completed_procedures: null }] },
    monthly: { source: 'recorded_monthly_operational_totals', coverage: 'reported', rows: [] },
    reconciliation: { source: 'dentrix_vs_eassist_email', coverage: 'reported', basis: 'same_office_activity_date', rows: [
      { activity_date: p.get('startDate'), metric: 'collections_total', dentrix_amount: 5, email_amount: 4, difference: 1 }] }, ...over };
};
const rmScope = { user_office_assignments: [{ user_id: 'u-ny', office_id: BRICK, all_offices: false }, { user_id: 'u-ny', office_id: STATEN, all_offices: false }] };
const regional = (route) => mount(core, () => core.React.createElement(core.RegionalFinancialAnalytics, { profile: person('u-ny', 'regional_manager') }), { route });
const fetches = () => globalThis.__t.calls.filter(([k]) => k === 'fetch').map(([, u]) => new URL(u));

test('regional report: only assigned offices; each request names one office and the selected period; missing values show a dash', async () => {
  setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, fetch: (url) => ({ ok: true, json: async () => regionalBody(url) }) });
  const v = await regional('/financial-analytics?start=2026-01-01&end=2026-01-31');
  const options = [...v.c.querySelectorAll('select option')].map((o) => o.value);
  assert.deepEqual(options.sort(), [BRICK, STATEN].sort());
  const f = fetches();
  assert.ok(f.length >= 1 && f.every((u) => u.pathname === '/v2/financial/regional-report' && [BRICK, STATEN].includes(u.searchParams.get('officeId'))
    && u.searchParams.get('startDate') === '2026-01-01' && u.searchParams.get('endDate') === '2026-01-31'));
  assert.match(v.text(), /\$100\.00/); assert.match(v.text(), /\$0\.00/, 'a real zero stays zero');
  assert.match(v.text(), /2026-01-31—/, 'missing and non-finite amounts show a dash');
  await v.unmount();
});

test('regional report fails closed: another office, another period, an unverified source or an unassigned office', async () => {
  const bad = [(u) => regionalBody(u, { office_id: 'office-x' }), (u) => regionalBody(u, { period_start: '2025-01-01' }),
    (u) => regionalBody(u, { daily: { source: 'estimate', coverage: 'reported', rows: [] } })];
  for (const body of bad) {
    setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, fetch: (url) => ({ ok: true, json: async () => body(url) }) });
    const v = await regional(`/financial-analytics?office=${BRICK}&start=2026-01-01&end=2026-01-31`);
    assert.ok(v.c.querySelector('[role="alert"]'), v.text().slice(0, 120));
    assert.doesNotMatch(v.text(), /\$100\.00/);
    await v.unmount();
  }
  setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, fetch: (url) => ({ ok: true, json: async () => regionalBody(url) }) });
  const v = await regional('/financial-analytics?office=office-not-assigned&start=2026-01-01&end=2026-01-31');
  assert.match(v.text(), /Select an assigned office/);
  assert.equal(fetches().length, 0, 'no request for an unassigned office');
  await v.unmount();
  setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, faults: { user_office_assignments: true } });
  const e = await regional('/financial-analytics');
  assert.match(e.text(), /Office access could not be verified/); assert.equal(fetches().length, 0);
  await e.unmount();
});

test('regional report: Staten Island reconciliation is not applicable (no eAssist comparison shown)', async () => {
  setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, fetch: (url) => ({ ok: true, json: async () => regionalBody(url) }) });
  const si = await regional(`/financial-analytics?office=${STATEN}&tab=reconciliation&start=2026-01-01&end=2026-01-31`);
  assert.match(si.text(), /Not applicable\. Staten Island has no eAssist service/);
  assert.doesNotMatch(si.text(), /Matched financial measures/);
  await si.unmount();
  setup({ profile: person('u-ny', 'regional_manager'), db: rmScope, fetch: (url) => ({ ok: true, json: async () => regionalBody(url) }) });
  const nj = await regional(`/financial-analytics?office=${BRICK}&tab=reconciliation&start=2026-01-01&end=2026-01-31`);
  assert.match(nj.text(), /Matched financial measures/);
  await nj.unmount();
});

// ── Financial Analytics entry ────────────────────────────────────────────────
const entry = await bundle(`export { default as Entry } from './pages/financial-analytics';`, plugin(/pages\/financial-analytics$/, (a) => {
  if (/hooks\/useRolePermissions$/.test(a.path)) return { path: stubs };
  if (/RegionalFinancialAnalytics$/.test(a.path)) return { path: 'regional', namespace: 'auto', pluginData: { importer: '' } };
  return undefined;
}));
const entryView = (profile, perms) => { setup({ profile, perms }); return mount(entry, () => entry.React.createElement(entry.Entry)); };

test('entry: a regional manager with the named grant gets the regional report; without it the general page; unknown fails closed', async () => {
  const rm = person('u-ny', 'regional_manager');
  const granted = await entryView(rm, { loading: false, permissionsMap: { 'finance.regional_reports.view': true }, hasPermission: () => true });
  assert.ok(granted.c.querySelector('[data-stub="regional"]'), granted.c.innerHTML.slice(0, 300)); await granted.unmount();
  for (const unknown of [null, undefined]) {
    const v = await entryView(rm, { loading: false, permissionsMap: { 'finance.regional_reports.view': unknown }, hasPermission: () => true });
    assert.match(v.text(), /Financial reporting access could not be verified/); assert.equal(v.c.querySelector('[data-stub="regional"]'), null);
    await v.unmount();
  }
  const waiting = await entryView(rm, { loading: true, permissionsMap: {}, hasPermission: () => false });
  assert.match(waiting.text(), /Checking financial reporting access/); await waiting.unmount();
  const general = await entryView(rm, { loading: false, permissionsMap: { 'finance.regional_reports.view': false }, hasPermission: () => false });
  assert.equal(general.c.querySelector('[data-stub="regional"]'), null);
  assert.doesNotMatch(general.text(), /could not be verified|Checking financial reporting/); await general.unmount();
  for (const role of ['super_admin', 'admin', 'office_manager']) {
    const v = await entryView(person('u-' + role, role), { loading: false, permissionsMap: { 'finance.regional_reports.view': true }, hasPermission: () => true });
    assert.equal(v.c.querySelector('[data-stub="regional"]'), null, role); await v.unmount();
  }
});
