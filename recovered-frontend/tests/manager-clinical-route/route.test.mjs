// Approved hosted QA staff decision, ported to release sources: office
// managers get the scoped Office Finance report instead of general Financial
// Analytics; the regional clinical manager is held to clinical routes at the
// layout entry. Offline, inert, synthetic principals and offices only.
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
const autoStub = path.join(here, 'auto-stub.js');
const frontendModules = path.resolve(src, '../node_modules');
const layoutDir = path.join(src, 'components/layout');

// Real: React, the router, MainLayout, OfficeMonthlyReport, the route rules,
// the office-scope service and the follow-up destination helper. Explicit
// stubs: account, office, toast, database, birthday hook. Everything else in
// the layout chrome is an inert universal stub.
const REAL = /OfficeMonthlyReport$|config\/managerReportRoute$|config\/clinicalAccess$|(^|\/)communicationsAccess$|services\/rcmReview$|patient-follow-up\/destination$/;
const EXPLICIT = /contexts\/(AuthContext|OfficeContext|ToastContext)$|lib\/supabase$|hooks\/useBirthdayCheck$/;
const plugin = { name: 'route-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.importer === stubs || a.importer === autoStub || a.importer.includes(`${path.sep}node_modules${path.sep}`) || a.importer.startsWith('auto:')) return undefined;
    if (a.kind === 'entry-point' || !a.path.startsWith('.')) return undefined;
    if (EXPLICIT.test(a.path)) return { path: stubs };
    if (REAL.test(a.path)) return undefined;
    return { path: `auto:${a.path}`, namespace: 'auto' };
  });
  b.onLoad({ filter: /.*/, namespace: 'auto' }, (a) => {
    const spec = a.path.slice(5);
    const names = new Set();
    for (const file of [layoutSource]) {
      for (const m of file.matchAll(/import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
        if (m[2] !== spec) continue;
        const named = m[1].match(/\{([^}]*)\}/);
        if (named) named[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach((n) => names.add(n));
      }
    }
    const lines = [`import { universal, component } from ${JSON.stringify(autoStub)};`];
    for (const n of names) lines.push(`export const ${n} = ${/^[A-Z]/.test(n) ? 'component' : 'universal()'};`);
    lines.push('export default component;');
    return { contents: lines.join('\n'), loader: 'js', resolveDir: here };
  });
} };

let layoutSource = '';
async function bundle(source) {
  layoutSource = source;
  const out = await esbuild.build({
    stdin: { contents: `${source}
      export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';
      export { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
      export { managerReportRoute } from '../../config/managerReportRoute';
      export { clinicalRoute } from '../../config/clinicalAccess';`,
    resolveDir: layoutDir, loader: 'jsx', sourcefile: path.join(layoutDir, 'MainLayout.jsx') },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules'), frontendModules],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' }, plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'route-')), 'layout.mjs');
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

const current = await bundle(fs.readFileSync(path.join(layoutDir, 'MainLayout.jsx'), 'utf8'));
const baseRev = process.env.ROUTE_BASE_REV;
const base = baseRev ? await bundle(execFileSync('git', ['show', `${baseRev}:recovered-frontend/src/components/layout/MainLayout.jsx`], { cwd: src, encoding: 'utf8' })) : null;

// Synthetic offices and principals (no real identities).
const A = 'office-a', B = 'office-b', C = 'office-c', CLOSED = 'office-closed';
const OFFICES = [
  { id: A, name: 'Office A', is_active: true }, { id: B, name: 'Office B', is_active: true },
  { id: C, name: 'Office C', is_active: true }, { id: CLOSED, name: 'Closed', is_active: false },
];
const person = (id, role, extra = {}) => ({ id, role, office_id: null, status: 'Active', is_active: true, is_approved: true, ...extra });
const monthRows = (officeId, args, override = {}) => {
  const [fy, fm] = args.p_from.split('-').map(Number); const [ty, tm] = args.p_to.split('-').map(Number);
  const rows = [];
  for (let y = fy, m = fm; y * 12 + m <= ty * 12 + tm; m === 12 ? (y += 1, m = 1) : (m += 1)) {
    rows.push({ office_id: officeId, report_year: y, report_month: m, net_production: 1000, collections_total: 900, new_patients: 3, broken_appointments: 1, case_acceptance: 0.5, ...override });
  }
  return rows;
};

async function render(mod, { path: start, profile, user = profile && { id: profile.id }, assignments = [], rpc, faults, gate = 'ok', steps = 8 }) {
  const state = { calls: [], db: { user_office_assignments: assignments, offices: OFFICES, staff_workflow_grants: [] }, faults,
    rpc: rpc || ((name, args) => ({ data: monthRows(args.p_office_id, args), error: null })),
    authState: { userProfile: profile, user, loading: false, profileLoading: false, profileGateStatus: gate, signOut: () => {} } };
  state.auth = () => state.authState;
  globalThis.__route = state;
  const { React, createRoot, act, MemoryRouter, Routes, Route, useLocation } = mod;
  const Outlet = () => React.createElement('div', { id: 'outlet' }, `OUTLET ${useLocation().pathname}`);
  const app = () => React.createElement(MemoryRouter, { initialEntries: [start] },
    React.createElement(Routes, null, React.createElement(Route, { element: React.createElement(mod.default) },
      React.createElement(Route, { path: '*', element: React.createElement(Outlet) }))));
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  const settle = async () => { for (let i = 0; i < steps; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  await act(async () => { root.render(app()); });
  await settle();
  const snap = () => ({
    text: c.textContent, outlet: c.querySelector('#outlet')?.textContent ?? null,
    heading: c.querySelector('h1')?.textContent ?? null, alert: c.querySelector('[role="alert"]')?.textContent ?? null,
    options: [...c.querySelectorAll('select option')].map((o) => o.value).filter((v) => v.startsWith('office')),
    cells: [...c.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent)),
    calls: [...state.calls],
  });
  const result = snap();
  result.switchTo = async (nextProfile, nextUser = nextProfile && { id: nextProfile.id }) => {
    state.calls.length = 0;
    state.authState = { ...state.authState, userProfile: nextProfile, user: nextUser };
    await act(async () => { root.render(app()); }); await settle();
    return snap();
  };
  result.select = async (id) => {
    state.calls.length = 0;
    const sel = c.querySelector('select');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, id); sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await settle();
    return snap();
  };
  result.unmount = async () => { await act(async () => root.unmount()); c.remove(); };
  return result;
}
const rpcOffices = (calls) => calls.filter(([k]) => k === 'rpc').map(([, , a]) => a.p_office_id);

// ── Decision matrix (pure rules) ─────────────────────────────────────────────
const PATHS = ['/', '/executive-overview', '/financial-analytics', '/executive-monthly-analytics', '/office-performance',
  '/kpis', '/transaction-audit', '/reports', '/provider-performance', '/my-office-scorecard', '/rcm', '/rcm-dashboard',
  '/purchasing-records', '/office-texts', '/admin-system-dashboard', '/audit-reports', '/Financial-Analytics/'];
const decide = (mod, role, p) => {
  const clinical = role === 'regional_clinical_manager' ? mod.clinicalRoute(p) : 'open';
  if (clinical === 'scorecard') return 'scorecard';
  const fin = mod.managerReportRoute(role, p);
  if (fin === 'scorecard') return 'scorecard';
  if (fin?.title) return `report:${fin.title}`;
  if (clinical === 'restricted' || fin === 'restricted') return 'denied';
  return 'page';
};
const EXPECTED = {
  office_manager: { '/': 'scorecard', '/executive-overview': 'scorecard', '/financial-analytics': 'report:Office Finance',
    '/Financial-Analytics/': 'report:Office Finance', '/executive-monthly-analytics': 'report:Monthly Trends',
    '/transaction-audit': 'denied', '/reports': 'denied', '/provider-performance': 'denied' },
  regional_manager: { '/executive-monthly-analytics': 'report:Monthly Trends' },
  regional_clinical_manager: { '/': 'scorecard', '/executive-overview': 'scorecard', '/office-performance': 'scorecard', '/kpis': 'scorecard',
    '/financial-analytics': 'denied', '/Financial-Analytics/': 'denied', '/executive-monthly-analytics': 'denied', '/transaction-audit': 'denied',
    '/reports': 'denied', '/provider-performance': 'denied', '/rcm': 'denied', '/admin-system-dashboard': 'denied', '/audit-reports': 'denied' },
};

test('decision matrix: office manager, regional manager and clinical manager follow the approved QA rules; other roles unchanged', () => {
  for (const role of ['office_manager', 'regional_manager', 'regional_clinical_manager', 'super_admin', 'admin', 'staff', 'front_office', 'back_office', 'insurance_verifier', undefined]) {
    for (const p of PATHS) {
      assert.equal(decide(current, role, p), EXPECTED[role]?.[p] ?? 'page', `${role} ${p}`);
    }
  }
});

// ── Office manager: scoped Office Finance instead of general Financial Analytics ──
test('office manager at Financial Analytics: Office Finance for the assigned office only; the general page never mounts', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  const r = await render(current, { path: '/financial-analytics', profile: om });
  assert.equal(r.outlet, null, 'general Financial Analytics is not mounted');
  assert.equal(r.heading, 'Office Finance');
  assert.deepEqual(r.options, [A]);
  assert.ok(rpcOffices(r.calls).length >= 1 && rpcOffices(r.calls).every((id) => id === A), JSON.stringify(rpcOffices(r.calls)));
  assert.ok(r.calls.every(([k, n]) => k !== 'rpc' || n === 'office_manager_monthly_summary'));
  assert.ok(!r.calls.some(([, t]) => t === 'staff_workflow_grants'), 'no staff grant read for managers');
  assert.equal(r.cells.length, 6, 'six monthly rows by default');
  await r.unmount();
});

test('office manager: one, two or no assigned offices; a wildcard row grants nothing; inactive offices excluded', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  const two = await render(current, { path: '/financial-analytics', profile: om,
    assignments: [{ user_id: 'u-om', office_id: B, all_offices: false }, { user_id: 'u-om', office_id: CLOSED, all_offices: false }] });
  assert.deepEqual(two.options, [A, B]);
  const switched = await two.select(B);
  assert.ok(rpcOffices(switched.calls).length >= 1 && rpcOffices(switched.calls).every((id) => id === B));
  await two.unmount();

  const wildcardPlusB = await render(current, { path: '/financial-analytics', profile: person('u-om2', 'office_manager'),
    assignments: [{ user_id: 'u-om2', office_id: null, all_offices: true }, { user_id: 'u-om2', office_id: B, all_offices: false }] });
  assert.deepEqual(wildcardPlusB.options, [B], 'wildcard with one explicit office yields that office only');
  await wildcardPlusB.unmount();

  const none = await render(current, { path: '/financial-analytics', profile: person('u-om3', 'office_manager'),
    assignments: [{ user_id: 'u-om3', office_id: null, all_offices: true }] });
  assert.match(none.text, /No active office is assigned/);
  assert.equal(rpcOffices(none.calls).length, 0, 'no report request without an assigned office');
  assert.equal(none.outlet, null);
  await none.unmount();
});

test('office manager: inactive, unapproved or non-Active profiles get no offices and no report requests', async () => {
  for (const extra of [{ is_active: false }, { is_approved: false }, { status: 'Suspended' }]) {
    const r = await render(current, { path: '/financial-analytics', profile: person('u-om', 'office_manager', { office_id: A, ...extra }) });
    assert.match(r.text, /No active office is assigned/, JSON.stringify(extra));
    assert.equal(r.calls.length, 0, JSON.stringify(extra));
    await r.unmount();
  }
});

test('office report fails closed: scope errors, report errors and rows for another office are never shown', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  const scope = await render(current, { path: '/financial-analytics', profile: om, faults: { user_office_assignments: true } });
  assert.match(scope.alert || '', /could not be verified/);
  assert.equal(rpcOffices(scope.calls).length, 0);
  await scope.unmount();
  for (const rpc of [() => ({ data: null, error: { message: 'x' } }), (n, a) => ({ data: monthRows(B, a), error: null }), () => ({ data: {}, error: null })]) {
    const r = await render(current, { path: '/financial-analytics', profile: om, rpc });
    assert.match(r.alert || '', /Verified office totals are unavailable/);
    assert.equal(r.cells.length, 0);
    await r.unmount();
  }
});

test('office report: a missing measure shows a dash, a real zero stays zero', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  const r = await render(current, { path: '/financial-analytics', profile: om,
    rpc: (n, a) => ({ data: monthRows(A, a, { net_production: null, new_patients: 0, case_acceptance: undefined }), error: null }) });
  assert.ok(r.cells.length === 6 && r.cells.every((row) => row[1] === '—' && row[3] === '0' && row[5] === '—'), JSON.stringify(r.cells[0]));
  await r.unmount();
});

test('office manager: home and executive overview go to the office scorecard; owner reports are denied without mounting them', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  for (const p of ['/', '/executive-overview']) {
    const r = await render(current, { path: p, profile: om });
    assert.equal(r.outlet, 'OUTLET /my-office-scorecard', p);
    await r.unmount();
  }
  for (const p of ['/transaction-audit', '/reports', '/audit-dashboard']) {
    const r = await render(current, { path: p, profile: om });
    assert.equal(r.outlet, null, p); assert.equal(r.heading, 'Access denied', p);
    await r.unmount();
  }
  const ok = await render(current, { path: '/rcm', profile: om });
  assert.equal(ok.outlet, 'OUTLET /rcm');
  await ok.unmount();
});

// ── Regional clinical manager (Maia's role): clinical routes only at the entry ──
test('clinical manager: financial entry points redirect or deny before any page mounts; clinical pages stay open', async () => {
  const rcm = person('u-rcm', 'regional_clinical_manager', { office_id: A });
  for (const p of ['/', '/executive-overview', '/office-performance', '/kpis']) {
    const r = await render(current, { path: p, profile: rcm });
    assert.equal(r.outlet, 'OUTLET /my-office-scorecard', p);
    await r.unmount();
  }
  for (const p of ['/financial-analytics', '/executive-monthly-analytics', '/rcm', '/transaction-audit', '/admin-system-dashboard']) {
    const r = await render(current, { path: p, profile: rcm });
    assert.equal(r.outlet, null, p); assert.equal(r.heading, 'Access denied', p);
    assert.equal(rpcOffices(r.calls).length, 0, p);
    await r.unmount();
  }
  for (const p of ['/purchasing-records', '/rcm-dashboard', '/my-office-scorecard', '/change-password']) {
    const r = await render(current, { path: p, profile: rcm });
    assert.equal(r.outlet, `OUTLET ${p}`, p);
    await r.unmount();
  }
  // The clinical route shell never grants messaging: the communications
  // entitlement decides, and the clinical role has none.
  for (const p of ['/office-texts', '/internal-campaigns', '/Office-Texts/']) {
    const r = await render(current, { path: p, profile: rcm });
    assert.equal(r.outlet, null, p); assert.equal(r.heading, 'Access denied', p);
    await r.unmount();
  }
});

// ── Other roles are unchanged ────────────────────────────────────────────────
test('regional manager and owner keep the general Financial Analytics page (the #25 page); regional Monthly Trends is scoped', async () => {
  for (const profile of [person('u-rm', 'regional_manager'), person('u-own', 'super_admin'), person('u-adm', 'admin'), person('u-st', 'staff', { office_id: A })]) {
    const r = await render(current, { path: '/financial-analytics', profile });
    assert.equal(r.outlet, 'OUTLET /financial-analytics', profile.role);
    await r.unmount();
  }
  const rm = await render(current, { path: '/executive-monthly-analytics', profile: person('u-rm', 'regional_manager'),
    assignments: [{ user_id: 'u-rm', office_id: null, all_offices: true }] });
  assert.equal(rm.heading, 'Monthly Trends');
  assert.deepEqual(rm.options, [A, B, C], 'regional coverage: active offices only');
  await rm.unmount();
});

// ── Account switches ─────────────────────────────────────────────────────────
test('account switch: hold while the loaded profile belongs to another account; then decide for the new account', async () => {
  const om = person('u-om', 'office_manager', { office_id: A });
  const r = await render(current, { path: '/financial-analytics', profile: om });
  assert.equal(r.heading, 'Office Finance');
  const mid = await r.switchTo(om, { id: 'u-rm' });
  assert.match(mid.text, /Verifying account access/);
  assert.equal(mid.outlet, null); assert.equal(mid.heading, null);
  assert.equal(rpcOffices(mid.calls).length, 0, 'no report request for the previous account');
  const after = await r.switchTo(person('u-rm', 'regional_manager'));
  assert.equal(after.outlet, 'OUTLET /financial-analytics');
  const back = await r.switchTo(person('u-rcm', 'regional_clinical_manager'));
  assert.equal(back.heading, 'Access denied'); assert.equal(back.outlet, null);
  const om2 = await r.switchTo(person('u-om2', 'office_manager', { office_id: B }));
  assert.deepEqual(om2.options, [B]);
  assert.ok(rpcOffices(om2.calls).every((id) => id === B));
  await r.unmount();
});

test('control: the unpatched layout mounts general Financial Analytics for an office manager and a clinical manager', { skip: !base && 'set ROUTE_BASE_REV to run' }, async () => {
  for (const profile of [person('u-om', 'office_manager', { office_id: A }), person('u-rcm', 'regional_clinical_manager')]) {
    const r = await render(base, { path: '/financial-analytics', profile });
    assert.equal(r.outlet, 'OUTLET /financial-analytics', profile.role);
    await r.unmount();
  }
});
