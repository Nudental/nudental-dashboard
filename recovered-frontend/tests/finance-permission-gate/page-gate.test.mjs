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
    if (a.path === './RegionalFinancialAnalytics') return {path: path.join(pageDir,'RegionalFinancialAnalytics.jsx')};
    if (a.importer.endsWith('RegionalFinancialAnalytics.jsx') && !/^(react|react-dom)(\/|$)/.test(a.path)) {
      if (a.path === '../../config/eassistReference') return undefined;
      if (['react-router-dom','recharts','../../services/rcmReview','../../lib/dashboardFetch','../../config/dashboardEnvironment'].includes(a.path)) {
        return {path: 'regional-adapters', namespace: 'fixture'};
      }
      throw Error('Unexpected named Finance dependency: ' + a.path);
    }
    if (a.path === stubs || a.importer === stubs || a.importer.endsWith('stub-permissions.js') || a.importer.endsWith('stub-chart.jsx')) return undefined;
    if (a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
    if (a.importer.includes(`${path.sep}services${path.sep}dentrixNormalizedService`) || a.importer.includes(`${path.sep}services${path.sep}goalsService`) || a.importer.includes(`${path.sep}constants${path.sep}`)) {
      if (/ascendApi$|lib\/supabase$|^date-fns$/.test(a.path)) return { path: stubs };
      return undefined;
    }
    if (real.has(a.path) || a.path === path.join(src, 'services/goalsService.js')) return undefined;
    if (/hooks\/useRolePermissions$/.test(a.path)) return { path: path.join(here, 'stub-permissions.js') };
    if (/components\/ChartVisualization$/.test(a.path)) return { path: path.join(here, 'stub-chart.jsx') };
    if (a.kind === 'entry-point') return undefined;
    return { path: stubs };
  });
  b.onLoad({filter: /.*/, namespace: 'fixture'}, () => ({
    resolveDir: here, contents: `
      export const Link = ({children}) => children;
      export const useSearchParams = () => [new URLSearchParams(), () => {}];
      export const ResponsiveContainer = () => null, LineChart = ResponsiveContainer, CartesianGrid = ResponsiveContainer,
        XAxis = ResponsiveContainer, YAxis = ResponsiveContainer, Tooltip = ResponsiveContainer, Legend = ResponsiveContainer, Line = ResponsiveContainer;
      export const DASHBOARD_API_ORIGIN = 'https://invalid.test', dashboardEnvironment = {isQa: false};
      export function getReviewScope(profile) {
        globalThis.__fin.calls.push(['named.getReviewScope', profile.id]);
        return Promise.resolve({offices: [{id:'00000000-0000-4000-8000-000000000001',name:'Synthetic office'}]});
      }
      export async function dashboardFetch(url, options) {
        const request = new URL(url);
        const officeId = request.searchParams.get('officeId');
        const start = request.searchParams.get('startDate');
        const end = request.searchParams.get('endDate');
        globalThis.__fin.calls.push(['named.report', options.method, request.pathname, officeId]);
        return {ok:true, json: async () => ({
          office_id:officeId, period_start:start, period_end:end,
          daily:{source:'dentrix_ascend',coverage:'reported',rows:[]},
          monthly:{source:'recorded_monthly_operational_totals',coverage:'reported',rows:[]},
        })};
      }
    `,
  }));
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

const reply = (name, args) => {
  const custom = globalThis.__fin.override?.(name, args);
  if (custom !== undefined) return custom;
  if (name === 'ascendApi.getProduction') return { grossProduction: 10, netProduction: 9, adjustments: -1 };
  if (name === 'ascendApi.getCollections') return { totalCollections: 8 };
  if (name === 'ascendApi.getPatients') return { newPatients: 1 };
  if (name === 'db.getAccessibleOffices') return [];
  return null;
};
const namedPermission = 'finance.regional_reports.view';
const perms = (granted, loading = false, named = false) => () => ({
  loading, permissionsMap: loading ? {} : {[namedPermission]: named}, hasPermission: k => granted.includes(k),
});

async function render(mod, { profile, permissions, office, canSwitch, override, applyOffices }) {
  globalThis.__fin = { calls: [], reply, profile, permissions, office, canSwitch, override };
  const { React, createRoot, act } = mod;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => { root.render(React.createElement(mod.default)); });
  for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  if (applyOffices) {
    globalThis.__fin.chart = undefined; globalThis.__fin.calls = [];
    await act(async () => { globalThis.__fin.filter.select([...applyOffices]); });
    await act(async () => { globalThis.__fin.filter.apply(); });
    for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
  const result = { text: c.textContent, chart: globalThis.__fin.chart, calls: globalThis.__fin.calls, denied: Boolean(c.querySelector('#denied')), content: Boolean(c.querySelector('[data-stub]')), regionalStatus: c.querySelector('[role="status"]')?.textContent, regionalAlert: c.querySelector('[role="alert"]')?.textContent, namedSections: !!c.querySelector('nav[aria-label="Financial Analytics sections"]') };
  await act(async () => root.unmount()); c.remove();
  return result;
}

const STAFF = { id: 'u-staff', role: 'front_office' };
const NY = { id: 'u-ny', role: 'regional_manager' };
const REGIONAL = { id: 'u-ordinary-regional', role: 'regional_manager' };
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
  assert.match(r.regionalStatus, /Checking financial reporting access/);
  assert.deepEqual(finance(r), []);
});

for (const [label, profile, granted] of [
  ['ordinary regional with finance.finance.view', REGIONAL, ['finance.finance.view', 'finance.finance.analytics.view']],
  ['ordinary regional with analytics:financial_view', REGIONAL, ['analytics:financial_view']],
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

test('a personally authorized regional account mounts its named report without legacy reads', async () => {
  const r = await render(current, {profile: NY, permissions: perms([], false, true)});
  assert.equal(r.namedSections, true);
  assert.match(r.text, /Analytics Charts · Synthetic office/);
  assert.deepEqual(r.calls, [
    ['named.getReviewScope', NY.id],
    ['named.report', 'GET', '/v2/financial/regional-report', '00000000-0000-4000-8000-000000000001'],
  ]);
  assert.deepEqual(finance(r), []);
});

test('unavailable personal authorization holds both financial surfaces even with a broad report grant', async () => {
  const r = await render(current, {profile: REGIONAL, permissions: perms(['finance.finance.view'], false, null)});
  assert.match(r.regionalAlert, /could not be verified/);
  assert.equal(r.namedSections, false);
  assert.equal(r.content, false);
  assert.deepEqual(r.calls, []);
});

test('control: the unpatched page requests Finance data for a denied account', { skip: !base && 'set FIN_BASE_REV to run' }, async () => {
  const r = await render(base, { profile: STAFF, permissions: perms([]) });
  assert.equal(r.denied, true);
  const f = finance(r);
  const api = f.filter(([n]) => n.startsWith('ascendApi.')).length;
  const db = f.filter(([n]) => n.startsWith('db.')).length;
  console.log(`# control: ${api} Finance API requests and ${db} goal DB calls for a denied account`);
  assert.ok(api > 0);
});

// Positive-path fan-out: complete 12-month trend, no unused requests, and a
// single-office account never requests another scope.
test('allowed, all offices: 12 months of production and collections, no unused patient requests', async () => {
  const r = await render(current, { profile: OWNER, permissions: perms([]) });
  const byName = {};
  for (const [n] of finance(r)) byName[n] = (byName[n] || 0) + 1;
  console.log(`# inventory all-offices: ${JSON.stringify(byName)}`);
  assert.deepEqual(byName, { 'db.getAccessibleOffices': 1, 'db.getFinancialGoalContext': 1, 'ascendApi.getProduction': 12, 'ascendApi.getCollections': 12, 'ascendApi.getFinancialFilterOptions': 1 });
});

test('single-office account: every request is scoped to its own office, once', async () => {
  const BRICK = '54626997-57c2-4934-8743-1dabb4d176f4';
  const r = await render(current, { profile: { id: 'u-om', role: 'office_manager' }, permissions: perms(['finance.finance.view']), office: BRICK, canSwitch: false });
  const api = finance(r).filter(([n]) => n.startsWith('ascendApi.'));
  const scopes = {};
  for (const c of api) scopes[`${c[0]}@${c[c.length - 1]}`] = (scopes[`${c[0]}@${c[c.length - 1]}`] || 0) + 1;
  console.log(`# inventory single-office: ${JSON.stringify(scopes)}`);
  assert.deepEqual(scopes, { 'ascendApi.getProduction@14000000000435': 12, 'ascendApi.getCollections@14000000000435': 12, 'ascendApi.getFinancialFilterOptions@14000000000435': 1 });
});

test('single-office account whose office is not known yet: nothing is requested', async () => {
  const r = await render(current, { profile: { id: 'u-om', role: 'office_manager' }, permissions: perms(['finance.finance.view']), office: '', canSwitch: false });
  assert.deepEqual(finance(r), []);
});

// Trend accuracy: 12 observations, real zeros kept, unavailable never shown as zero.
const trendOf = (r) => ({ rows: r.chart?.data?.trendData ?? null, error: r.chart?.data?.error ?? null });

test('trend: 12 consecutive monthly observations of production and collections', async () => {
  const r = await render(current, { profile: OWNER, permissions: perms([]) });
  const { rows, error } = trendOf(r);
  assert.equal(error, null);
  assert.equal(rows.length, 12);
  const starts = rows.map((x) => x.startDate);
  for (let i = 1; i < 12; i += 1) {
    const [y0, m0] = starts[i - 1].split('-').map(Number); const [y1, m1] = starts[i].split('-').map(Number);
    assert.equal((y1 * 12 + m1) - (y0 * 12 + m0), 1, 'consecutive months');
  }
  assert.ok(rows.every((x) => x.revenue === 9 && x.collections === 8 && x.ucrProduction === 10 && x.adjustments === -1), 'adjustments stay signed');
});

test('trend: an actual zero month stays zero and is not treated as missing', async () => {
  const r = await render(current, { profile: OWNER, permissions: perms([]), override: (name) => (
    name === 'ascendApi.getProduction' ? { grossProduction: 0, netProduction: 0, adjustments: 0 }
      : name === 'ascendApi.getCollections' ? { totalCollections: 0 } : undefined) });
  const { rows, error } = trendOf(r);
  assert.equal(error, null);
  assert.equal(rows.length, 12);
  assert.ok(rows.every((x) => x.revenue === 0 && x.collections === 0 && x.ucrProduction === 0 && x.adjustments === 0));
});

test('trend: a missing gross or adjustment value is unavailable (null), not zero', async () => {
  const r = await render(current, { profile: OWNER, permissions: perms([]), override: (name) => (
    name === 'ascendApi.getProduction' ? { netProduction: 9 } : undefined) });
  const { rows, error } = trendOf(r);
  assert.equal(error, null);
  assert.equal(rows.length, 12);
  assert.ok(rows.every((x) => x.revenue === 9 && x.ucrProduction === null && x.adjustments === null));
});

test('trend: one month without collections makes the whole trend unavailable, never a zero', async () => {
  let n = 0;
  const r = await render(current, { profile: OWNER, permissions: perms([]), override: (name) => {
    if (name !== 'ascendApi.getCollections') return undefined;
    n += 1; return n === 7 ? { message: 'unavailable' } : undefined;
  } });
  const { rows, error } = trendOf(r);
  assert.match(error || '', /unavailable/);
  assert.deepEqual(rows, []);
});

// The trend's multi-office path goes through the shared service; test it directly.
const service = await (async () => {
  const out = await esbuild.build({
    stdin: { contents: "export { financialAmount, fetchFinancialReportForOffices, resolveFinancialOfficeScope, resolveLocationId, locationListParam, singleLocationParam } from '../../services/dentrixNormalizedService'; export { getFinancialGoalContext } from " + JSON.stringify(path.join(src, 'services/goalsService.js')) + ";", resolveDir: pageDir, loader: 'js', sourcefile: 'svc.js' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-svc-')), 'svc.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
})();

test('trend service: a multi-office selection asks each office once and sums them; one missing office is unavailable, not zero', async () => {
  const BRICK = '54626997-57c2-4934-8743-1dabb4d176f4'; const BARNEGAT = '1c719b5b-fd77-4da8-a1b9-2209f1cea63e';
  const full = { insuranceCollections: 5, patientCollections: 3, totalCollections: 8 };
  globalThis.__fin = { calls: [], reply, override: (name) => (name === 'ascendApi.getCollections' ? full : undefined) };
  const sum = await service.fetchFinancialReportForOffices('getCollections', '2026-01-01', '2026-01-31', [BRICK, BARNEGAT]);
  const scopes = globalThis.__fin.calls.map((c) => c[c.length - 1]).sort();
  assert.equal(globalThis.__fin.calls.length, 2);
  assert.ok(!scopes.includes(null) && !scopes.includes('null'), 'never an unscoped call');
  assert.equal(new Set(scopes).size, 2);
  assert.deepEqual(sum, { insuranceCollections: 10, patientCollections: 6, totalCollections: 16 });
  globalThis.__fin = { calls: [], reply, override: (name, args) => (name === 'ascendApi.getCollections' && (args[2] === scopes[0] ? { message: 'unavailable' } : full)) || undefined };
  assert.deepEqual(await service.fetchFinancialReportForOffices('getCollections', '2026-01-01', '2026-01-31', [BRICK, BARNEGAT]),
    { insuranceCollections: null, patientCollections: null, totalCollections: null }, 'one office without values: every total unavailable, never zero');
  globalThis.__fin = { calls: [], reply, override: (name, args) => (name === 'ascendApi.getCollections' && (args[2] === scopes[0] ? { error: 'x' } : full)) || undefined };
  await assert.rejects(service.fetchFinancialReportForOffices('getCollections', '2026-01-01', '2026-01-31', [BRICK, BARNEGAT]), /unavailable/, 'an office error rejects the report');
});

// Office scope: only the explicit all-office state means all; an empty or
// unmapped selection is withheld, never sent unscoped.
const QA_LIKE = '00000000-0000-4000-8000-0000000000aa'; // synthetic, deliberately unmapped
const BRICK_ID = '54626997-57c2-4934-8743-1dabb4d176f4';

test('office scope: explicit all, mapped offices, and everything else withheld', () => {
  assert.deepEqual(service.resolveFinancialOfficeScope(['all']), { all: true, officeIds: [], locationIds: [] });
  assert.deepEqual(service.resolveFinancialOfficeScope([BRICK_ID]).locationIds, ['14000000000435']);
  for (const bad of [[], null, undefined, [''], [null], [QA_LIKE], ['all', BRICK_ID], [BRICK_ID, QA_LIKE], 'all']) {
    assert.throws(() => service.resolveFinancialOfficeScope(bad), { name: 'OfficeScopeError' }, JSON.stringify(bad));
  }
  assert.throws(() => service.resolveLocationId([QA_LIKE]), { name: 'OfficeScopeError' });
  assert.equal(service.resolveLocationId(['all']), null);
  assert.equal(service.locationListParam(['all']), null);
  assert.equal(service.locationListParam([BRICK_ID, '1c719b5b-fd77-4da8-a1b9-2209f1cea63e']), '14000000000435,14000000000434');
  assert.throws(() => service.singleLocationParam([BRICK_ID, '1c719b5b-fd77-4da8-a1b9-2209f1cea63e']), { name: 'OfficeScopeError' });
});

test('shared report call: an empty or unmapped office scope makes no request at all', async () => {
  for (const bad of [[], [QA_LIKE], ['all', QA_LIKE]]) {
    globalThis.__fin = { calls: [], reply };
    await assert.rejects(service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', bad), { name: 'OfficeScopeError' });
    assert.deepEqual(globalThis.__fin.calls, [], JSON.stringify(bad));
  }
  globalThis.__fin = { calls: [], reply };
  await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', ['all']);
  assert.deepEqual(globalThis.__fin.calls.map((c) => [c[0], c[c.length - 1]]), [['ascendApi.getProduction', 'null']]);
});

test('goal context: an empty or mixed selection is rejected without reading goals', async () => {
  const offices = [{ id: BRICK_ID, name: 'Office B' }];
  for (const bad of [[], null, ['all', BRICK_ID], [QA_LIKE]]) {
    globalThis.__fin = { calls: [], reply };
    await assert.rejects(service.getFinancialGoalContext(offices, bad, '2026-01'), /unavailable/);
    assert.deepEqual(globalThis.__fin.calls, [], JSON.stringify(bad));
  }
});

test('single-office account whose office has no verified location: withheld, zero Finance requests', async () => {
  const c = document.createElement('div');
  const r = await render(current, { profile: { id: 'u-om', role: 'office_manager' }, permissions: perms(['finance.finance.view']), office: QA_LIKE, canSwitch: false });
  const api = finance(r).filter(([n]) => n.startsWith('ascendApi.') || n === 'db.getFinancialGoalContext' || n === 'db.getAccessibleOffices');
  assert.deepEqual(api, []);
  assert.match(r.text, /withheld because the selected office could not be matched/);
  void c;
});

// Source contract (preserved middleware get_production_summary /
// get_collections_summary): totals are zero-filled with source:"unavailable"
// when the source tables are empty; adjustments are always returned, signed.
test('source contract: an "unavailable" source is never treated as an observed zero', async () => {
  const BARNEGAT_ID = '1c719b5b-fd77-4da8-a1b9-2209f1cea63e';
  const zeroUnavailable = { grossProduction: 0, netProduction: 0, adjustments: 0, writeOffs: 0, source: 'unavailable' };
  for (const scope of [['all'], [BRICK_ID], [BRICK_ID, BARNEGAT_ID]]) {
    globalThis.__fin = { calls: [], reply, override: (name) => (name === 'ascendApi.getProduction' ? zeroUnavailable : undefined) };
    await assert.rejects(service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', scope), /unavailable/, JSON.stringify(scope));
  }
  globalThis.__fin = { calls: [], reply, override: (name) => (name === 'ascendApi.getProduction' ? { ...zeroUnavailable, source: 'sqlite' } : undefined) };
  assert.equal((await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', [BRICK_ID])).netProduction, 0, 'an observed zero stays zero');
});

test('source contract: multi-office adjustments stay signed and a missing value is unavailable', async () => {
  const BARNEGAT_ID = '1c719b5b-fd77-4da8-a1b9-2209f1cea63e';
  const rows = { '14000000000435': { grossProduction: 100, netProduction: 90, adjustments: -10, writeOffs: 10, source: 'sqlite' },
    '14000000000434': { grossProduction: 50, netProduction: 55, adjustments: 5, writeOffs: 0, source: 'sqlite' } };
  globalThis.__fin = { calls: [], reply, override: (name, args) => (name === 'ascendApi.getProduction' ? rows[args[2]] : undefined) };
  const sum = await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', [BRICK_ID, BARNEGAT_ID]);
  assert.deepEqual(sum, { grossProduction: 150, netProduction: 145, adjustments: -5 });
  const { adjustments, ...noAdjustments } = rows['14000000000434']; void adjustments;
  globalThis.__fin = { calls: [], reply, override: (name, args) => (name === 'ascendApi.getProduction' ? (args[2] === '14000000000434' ? noAdjustments : rows[args[2]]) : undefined) };
  assert.deepEqual(await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', [BRICK_ID, BARNEGAT_ID]),
    { grossProduction: 150, netProduction: 145, adjustments: null },
    'a missing adjustment is unavailable: not 0, not the opposite-signed writeOffs magnitude, and gross/net stay valid');
});

test('trend: a month whose source is unavailable makes the whole trend unavailable', async () => {
  let n = 0;
  const r = await render(current, { profile: OWNER, permissions: perms([]), override: (name) => {
    if (name !== 'ascendApi.getCollections') return undefined;
    n += 1; return n === 3 ? { totalCollections: 0, source: 'unavailable' } : undefined;
  } });
  const { rows, error } = trendOf(r);
  assert.match(error || '', /unavailable/);
  assert.deepEqual(rows, []);
});

// Required vs optional fields (Finance finding on eabaa40). The two-office
// trend requires net production and total collections; gross production,
// adjustments and the collection components are optional and stay null when
// any selected office lacks them. Synthetic values only.
const TWO = [BRICK_ID, '1c719b5b-fd77-4da8-a1b9-2209f1cea63e'];
const BARNEGAT_LOC = '14000000000434';
const twoOffice = (prod, coll) => (name, args) => {
  const barnegat = args[2] === BARNEGAT_LOC;
  if (name === 'ascendApi.getProduction') return barnegat ? prod : { grossProduction: 10, netProduction: 9, adjustments: -1, source: 'sqlite' };
  if (name === 'ascendApi.getCollections') return barnegat ? coll : { insuranceCollections: 5, patientCollections: 3, totalCollections: 8, source: 'sqlite' };
  return undefined;
};
const FULL_PROD = { grossProduction: 10, netProduction: 9, adjustments: -1, source: 'sqlite' };
const FULL_COLL = { insuranceCollections: 5, patientCollections: 3, totalCollections: 8, source: 'sqlite' };
const twoOfficeTrend = (override) => render(current, { profile: OWNER, permissions: perms([]), override, applyOffices: TWO });

test('two-office trend: every request is scoped, and complete data sums both offices', async () => {
  const r = await twoOfficeTrend(twoOffice(FULL_PROD, FULL_COLL));
  const { rows, error } = trendOf(r);
  assert.equal(error, null);
  assert.equal(rows.length, 12);
  const trendCalls = r.calls.filter(([n]) => n === 'ascendApi.getProduction' || n === 'ascendApi.getCollections');
  assert.ok(trendCalls.length >= 48 && trendCalls.every((c) => c[c.length - 1] !== 'null'), 'never an unscoped call');
  assert.ok(rows.every((x) => x.revenue === 18 && x.collections === 16 && x.ucrProduction === 20 && x.adjustments === -2), 'adjustments stay signed');
});

test('two-office trend: missing gross production keeps net production (gross unavailable, not zero)', async () => {
  const { grossProduction, ...noGross } = FULL_PROD; void grossProduction;
  const { rows, error } = trendOf(await twoOfficeTrend(twoOffice(noGross, FULL_COLL)));
  assert.equal(error, null);
  assert.equal(rows.length, 12);
  assert.ok(rows.every((x) => x.revenue === 18 && x.ucrProduction === null && x.adjustments === -2 && x.collections === 16));
});

test('two-office trend: a missing collection component keeps the valid total', async () => {
  for (const drop of ['patientCollections', 'insuranceCollections']) {
    const { [drop]: gone, ...partial } = FULL_COLL; void gone;
    const { rows, error } = trendOf(await twoOfficeTrend(twoOffice(FULL_PROD, partial)));
    assert.equal(error, null, drop);
    assert.equal(rows.length, 12, drop);
    assert.ok(rows.every((x) => x.collections === 16 && x.revenue === 18), drop);
  }
});

test('two-office trend: both adjustment fields missing is unavailable (null), never numeric zero', async () => {
  const { adjustments, ...noAdj } = FULL_PROD; void adjustments;
  for (const prod of [noAdj, { ...noAdj, writeOffs: 1 }]) {
    const { rows, error } = trendOf(await twoOfficeTrend(twoOffice(prod, FULL_COLL)));
    assert.equal(error, null);
    assert.equal(rows.length, 12);
    assert.ok(rows.every((x) => x.adjustments === null && x.revenue === 18 && x.ucrProduction === 20), JSON.stringify(prod));
  }
});

test('two-office trend: a missing required field (net production or total collections) withholds the trend', async () => {
  const { netProduction, ...noNet } = FULL_PROD; void netProduction;
  const { totalCollections, ...noTotal } = FULL_COLL; void totalCollections;
  for (const [prod, coll, label] of [[noNet, FULL_COLL, 'net'], [FULL_PROD, noTotal, 'total'], [FULL_PROD, { ...FULL_COLL, totalCollections: '' }, 'blank total']]) {
    const { rows, error } = trendOf(await twoOfficeTrend(twoOffice(prod, coll)));
    assert.match(error || '', /unavailable/, label);
    assert.deepEqual(rows, [], label);
  }
});

test('multi-office service: totals are never derived from components, and each field stands alone', async () => {
  const { totalCollections, ...noTotal } = FULL_COLL; void totalCollections;
  globalThis.__fin = { calls: [], reply, override: twoOffice(FULL_PROD, noTotal) };
  assert.deepEqual(await service.fetchFinancialReportForOffices('getCollections', '2026-01-01', '2026-01-31', TWO),
    { insuranceCollections: 10, patientCollections: 6, totalCollections: null });
  globalThis.__fin = { calls: [], reply, override: twoOffice({ ...FULL_PROD, grossProduction: true, netProduction: '9' }, FULL_COLL) };
  assert.deepEqual(await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', TWO),
    { grossProduction: null, netProduction: 18, adjustments: -2 }, 'a boolean is not a number; a numeric string is the existing wire format');
});

// Source contract for amounts: only finite numbers and plain decimal strings
// are observations. Anything Number() would quietly turn into 0 is unavailable.
const MALFORMED = ['', ' ', '\t\n', [], [0], ['5'], {}, true, false, '0x10', '0b1', '0o7', '1,000', '$5', '5 ', ' 5', 'NaN', 'Infinity', '-Infinity', Infinity, NaN, '1e999', null, undefined];

test('amount parser: true zero kept, supported numbers and decimal strings accepted, everything else unavailable', () => {
  for (const [input, expected] of [[0, 0], [-0, -0], ['0', 0], ['0.00', 0], [-12.5, -12.5], ['-12.5', -12.5], ['+3', 3], ['.5', 0.5], ['5.', 5], ['1e3', 1000], [1e3, 1000]]) {
    assert.equal(Object.is(service.financialAmount(input), expected), true, JSON.stringify(input));
  }
  for (const input of MALFORMED) assert.equal(service.financialAmount(input), null, String(JSON.stringify(input)));
});

test('multi-office service: malformed amounts are unavailable (null), never 0; a true 0 sums as 0', async () => {
  for (const bad of MALFORMED) {
    globalThis.__fin = { calls: [], reply, override: twoOffice({ ...FULL_PROD, grossProduction: bad }, FULL_COLL) };
    const sum = await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', TWO);
    assert.equal(sum.grossProduction, null, String(JSON.stringify(bad)));
    assert.equal(sum.netProduction, 18);
  }
  globalThis.__fin = { calls: [], reply, override: twoOffice({ ...FULL_PROD, grossProduction: 0, adjustments: '0' }, FULL_COLL) };
  const zero = await service.fetchFinancialReportForOffices('getProduction', '2026-01-01', '2026-01-31', TWO);
  assert.equal(zero.grossProduction, 10); assert.equal(zero.adjustments, -1);
});

test('trend: whitespace, arrays or booleans in a required field withhold the trend; in an optional field they are null', async () => {
  for (const bad of [' ', [], true, '0x10']) {
    for (const [prod, coll] of [[{ ...FULL_PROD, netProduction: bad }, FULL_COLL], [FULL_PROD, { ...FULL_COLL, totalCollections: bad }]]) {
      const single = trendOf(await render(current, { profile: OWNER, permissions: perms([]), override: (name) => (
        name === 'ascendApi.getProduction' ? prod : name === 'ascendApi.getCollections' ? coll : undefined) }));
      assert.match(single.error || '', /unavailable/, `all offices ${JSON.stringify(bad)}`);
      assert.deepEqual(single.rows, []);
      const two = trendOf(await twoOfficeTrend(twoOffice(prod, coll)));
      assert.match(two.error || '', /unavailable/, `two offices ${JSON.stringify(bad)}`);
    }
    const optional = trendOf(await render(current, { profile: OWNER, permissions: perms([]), override: (name) => (
      name === 'ascendApi.getProduction' ? { ...FULL_PROD, grossProduction: bad, adjustments: bad } : name === 'ascendApi.getCollections' ? FULL_COLL : undefined) }));
    assert.equal(optional.error, null);
    assert.ok(optional.rows.every((x) => x.ucrProduction === null && x.adjustments === null && x.revenue === 9), JSON.stringify(bad));
  }
});

// Write-offs are a separate measure: they never stand in for missing adjustments,
// and a valid adjustment keeps its own sign. Synthetic amounts only.
const ADJ_CASES = [
  ['missing adjustments, write-offs present', { grossProduction: 120, netProduction: 100, writeOffs: -20, source: 'sqlite' }, null],
  ['real zero adjustments, write-offs present', { grossProduction: 120, netProduction: 120, adjustments: 0, writeOffs: -20, source: 'sqlite' }, 0],
  ['negative adjustments', { grossProduction: 120, netProduction: 100, adjustments: -20, writeOffs: -7, source: 'sqlite' }, -20],
  ['positive adjustments', { grossProduction: 100, netProduction: 105, adjustments: 5, writeOffs: -7, source: 'sqlite' }, 5],
];

test('trend, all offices and one office: write-offs never become adjustments; zero and signed values kept', async () => {
  for (const scope of [{}, { applyOffices: [BRICK_ID] }]) {
    for (const [label, prod, expected] of ADJ_CASES) {
      const { rows, error } = trendOf(await render(current, { profile: OWNER, permissions: perms([]), ...scope, override: (name) => (
        name === 'ascendApi.getProduction' ? prod : name === 'ascendApi.getCollections' ? FULL_COLL : undefined) }));
      assert.equal(error, null, label);
      assert.equal(rows.length, 12, label);
      assert.ok(rows.every((x) => Object.is(x.adjustments, expected) && x.revenue === prod.netProduction), `${JSON.stringify(scope)} ${label}: ${rows[0]?.adjustments}`);
    }
  }
});

test('trend, two offices: write-offs never become adjustments; zero and signed values sum signed', async () => {
  for (const [label, prod, expected] of ADJ_CASES) {
    const { rows, error } = trendOf(await twoOfficeTrend(twoOffice(prod, FULL_COLL)));
    assert.equal(error, null, label);
    assert.equal(rows.length, 12, label);
    // Brick answers FULL_PROD (adjustments -1); a missing Barnegat value makes the sum unavailable.
    const sum = expected === null ? null : expected - 1;
    assert.ok(rows.every((x) => Object.is(x.adjustments, sum)), `${label}: ${rows[0]?.adjustments}`);
  }
});

test('trend control: the unpatched page shows write-offs in place of missing adjustments', { skip: !base && 'set FIN_BASE_REV to run' }, async () => {
  const { rows } = trendOf(await render(base, { profile: OWNER, permissions: perms([]), override: (name) => (
    name === 'ascendApi.getProduction' ? ADJ_CASES[0][1] : name === 'ascendApi.getCollections' ? FULL_COLL : undefined) }));
  assert.ok(rows.length === 12 && rows.every((x) => x.adjustments === 20), 'the defect: write-offs displayed as the adjustment');
});
