// Targeted synthetic collision / zero / missing / blank / boolean test suite
// for multi-office KPI patient metrics and numeric aggregation helpers.
// Exercises real KpisDashboard, real KpiCards, real kpiService, and real
// sumNumericFields against synthetic per-office responses (zero live records).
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
const frontendModules = path.resolve(src, '../node_modules');

const BRICK    = { id: '54626997-57c2-4934-8743-1dabb4d176f4', name: 'Brick', loc: '14000000000435', is_active: true };
const BARNEGAT = { id: '1c719b5b-fd77-4da8-a1b9-2209f1cea63e', name: 'Barnegat', loc: '14000000000434', is_active: true };
const EATONTOWN = { id: '220372a5-afae-49c9-8a0c-f4c0717ff352', name: 'Eatontown', loc: '14000000000433', is_active: true };
const STATEN   = { id: 'b0abcc46-55e8-4529-a28f-eedf41c1d72e', name: 'Staten Island', loc: '14000000000432', is_active: true };
const ALL_OFFICES = [BARNEGAT, BRICK, EATONTOWN, STATEN];

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel;
const ports = [];
globalThis.MessageChannel = class extends NativeMC {
  constructor() { super(); ports.push(this.port1, this.port2); }
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;
test.after(async () => {
  ports.forEach((p) => { try { p.close(); } catch {} });
  dom.window.close();
  globalThis.setInterval = realSetInterval;
  if (typeof esbuild.stop === 'function') await esbuild.stop();
});

const stubPlugin = {
  name: 'multi-office-patient-stubs',
  setup(b) {
    const absTarget = (rel) => path.resolve(src, rel);
    const TARGETS = new Map([
      [absTarget('contexts/AuthContext'), 'auth'],
      [absTarget('contexts/YearComparisonContext'), 'yc'],
      [absTarget('lib/supabase'), 'supabase'],
      [absTarget('lib/dashboardFetch'), 'fetch'],
      [absTarget('config/dashboardEnvironment'), 'env'],
      [absTarget('services/ascendApi'), 'ascend'],
      [absTarget('services/eodTreatmentService'), 'tar'],
      [absTarget('services/filterPresetsService'), 'presets'],
    ]);
    b.onResolve({ filter: /^react-router-dom$/ }, () => ({ path: 'router', namespace: 'mstub' }));
    b.onResolve({ filter: /^recharts$/ }, () => ({ path: 'recharts', namespace: 'mstub' }));
    b.onResolve({ filter: /^\./ }, (a) => {
      const resolved = path.resolve(a.resolveDir, a.path).replace(/\.(js|jsx)$/, '');
      const mapped = TARGETS.get(resolved);
      if (mapped) return { path: mapped, namespace: 'mstub' };
      return undefined;
    });
    // Keep REAL KpiCards, GlobalFilterBar, PageAccessGate, kpiOfficeScope, rcmReview, kpiService.
    // Stub only non-card chart/tab widgets.
    b.onResolve({
      filter: /components\/YearPicker$|components\/YearComparisonPanel$|components\/ProductionCollectionsPanel$|components\/layout\/Breadcrumb$|components\/AppIcon$|components\/ui\/ScrollableTabBar$|^\.\/components\//,
    }, (a) => {
      if (a.path === './components/KpiCards') return undefined;
      return { path: `ui::${a.path}`, namespace: 'mstub' };
    });
    b.onLoad({ filter: /.*/, namespace: 'mstub' }, (a) => {
      if (a.path === 'router') {
        return { contents: 'import React from "react"; export const useNavigate = () => () => {}; export const Link = ({ children }) => React.createElement("a", null, children);', loader: 'js', resolveDir: src };
      }
      if (a.path === 'recharts') {
        return { contents: 'import React from "react"; const N = () => null; export const LineChart = N; export const Line = N; export const ResponsiveContainer = N;', loader: 'js', resolveDir: src };
      }
      if (a.path === 'auth') {
        return { contents: 'export const useAuth = () => globalThis.__mpTest.auth;', loader: 'js', resolveDir: src };
      }
      if (a.path === 'yc') {
        return { contents: 'export const useYearComparison = () => ({ selectedYears: [], isComparisonMode: false, isYearFilterActive: false, getYearColor: () => "#000", resetYears: () => {} });', loader: 'js', resolveDir: src };
      }
      if (a.path === 'env') {
        return { contents: 'export const DASHBOARD_API_ORIGIN = "https://inert.invalid"; export const dashboardEnvironment = { mode: "qa", isQa: true };', loader: 'js', resolveDir: src };
      }
      if (a.path === 'fetch') {
        return { contents: 'export const dashboardFetch = (url, opts) => globalThis.__mpTest.recordFetch(url, opts);', loader: 'js', resolveDir: src };
      }
      if (a.path === 'supabase') {
        return { contents: 'export const supabase = { auth: { getSession: () => Promise.resolve({ data: { session: { access_token: "synthetic" } }, error: null }), refreshSession: () => Promise.resolve({ data: { session: null }, error: null }) }, from: (t) => globalThis.__mpTest.supabaseFrom(t) };', loader: 'js', resolveDir: src };
      }
      if (a.path === 'ascend') {
        return {
          contents: `const call = (m, loc) => Promise.resolve(globalThis.__mpTest.ascend(m, loc));
          export const ascendApi = {
            getProduction: (s, e, loc) => call('getProduction', loc),
            getCollections: (s, e, loc) => call('getCollections', loc),
            getPatients: (s, e, loc) => call('getPatients', loc),
            getAdjustmentsSummary: (s, e, loc) => call('getAdjustmentsSummary', loc),
            getAppointmentsSummary: (s, e, loc) => call('getAppointmentsSummary', loc),
            getDailySummary: (d, loc) => call('getDailySummary', loc),
            getProviderPerformance: (s, e, loc) => call('getProviderPerformance', loc),
            getHygieneRetentionMetrics: (s, e, loc) => call('getHygieneRetentionMetrics', loc),
            getHygieneProcedureMetrics: (s, e, loc) => call('getHygieneProcedureMetrics', loc),
            getProductionByCdtCategory: (s, e, loc) => call('getProductionByCdtCategory', loc),
            getFinancialFilterOptions: (s, e, loc) => call('getFinancialFilterOptions', loc),
            getProductionByProviderAndCdtCategory: (s, e, loc) => call('getProductionByProviderAndCdtCategory', loc),
          };`,
          loader: 'js',
          resolveDir: src,
        };
      }
      if (a.path === 'tar') {
        return {
          contents: 'export const fetchTreatmentPlanCompletion = () => Promise.resolve({ summary: { completion_rate_by_value: 0.75, planned_value: 1000, completed_value: 750, planned_count: 10, completed_count: 7 }, by_office: [] });',
          loader: 'js',
          resolveDir: src,
        };
      }
      if (a.path === 'presets') {
        return { contents: 'export const filterPresetsService = { list: () => Promise.resolve([]), save: () => Promise.resolve(null), remove: () => Promise.resolve() };', loader: 'js', resolveDir: src };
      }
      return { contents: 'import React from "react"; export default function Stub() { return null; }', loader: 'js', resolveDir: src };
    });
  },
};

const out = await esbuild.build({
  stdin: {
    contents: `export { default as KpisDashboard, sumNumericFields } from './pages/kpis/index.jsx';
     export * as kpiService from './services/kpiService.js';
     export { default as React } from 'react';
     export { createRoot } from 'react-dom/client';
     export { act } from 'react';`,
    resolveDir: src,
    loader: 'jsx',
    sourcefile: path.join(src, '__mp_entry.jsx'),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  target: 'es2020',
  nodePaths: [path.join(toolchain, 'node_modules'), frontendModules],
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{"VITE_ASCEND_API_KEY":"synthetic"}' },
  plugins: [stubPlugin],
  logLevel: 'silent',
});
const bundleFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kmp-')), 'entry.mjs');
fs.writeFileSync(bundleFile, out.outputFiles[0].text);
const { KpisDashboard, sumNumericFields, kpiService, React, createRoot, act } = await import(pathToFileURL(bundleFile).href);

const KPI_GRANTS = [
  { permission: 'performance.kpis.view', enabled: true },
  { permission: 'performance.kpis.main.view', enabled: true },
];

function setupEnv({ auth, assignments = [], fixtures }) {
  const state = {
    auth: { loading: false, profileLoading: false, ...auth },
    ascend(method, loc) {
      const key = loc ?? 'ALL';
      const f = fixtures[key] || fixtures.DEFAULT;
      if (method === 'getPatients') return f.patients;
      if (method === 'getProduction') return f.production;
      if (method === 'getCollections') return f.collections;
      if (method === 'getAdjustmentsSummary') return f.adjustments || { totalProductionAdjustments: -100, writeOffs: -80 };
      if (method === 'getAppointmentsSummary') return f.appointments || { brokenAppointments: 2, broken: 1, noShow: 1, completed: 40, totalScheduled: 42 };
      return {};
    },
    recordFetch() {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ brokenAppointments: 2, broken: 1, noShow: 1, completed: 40, totalScheduled: 42 }) });
    },
    supabaseFrom(table) {
      const filters = { eq: {}, in: {} };
      const chain = {
        select() { return chain; },
        eq(c, v) { filters.eq[c] = v; return chain; },
        in(c, v) { filters.in[c] = [...v]; return chain; },
        order() { return chain; },
        maybeSingle() { return Promise.resolve({ data: null, error: null }); },
        then(resolve, reject) {
          let result = { data: [], error: null };
          if (table === 'role_permissions') result = { data: KPI_GRANTS, error: null };
          else if (table === 'user_office_assignments') result = { data: assignments.filter((a) => !filters.eq.user_id || a.user_id === filters.eq.user_id), error: null };
          else if (table === 'offices') {
            let rows = [...ALL_OFFICES];
            if (filters.in.id) rows = rows.filter((o) => filters.in.id.includes(o.id));
            result = { data: rows.map(({ id, name }) => ({ id, name })), error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  globalThis.__mpTest = state;
  globalThis.fetch = (u, o) => state.recordFetch(u, o);
  return state;
}

async function renderKpis(envOpts) {
  setupEnv(envOpts);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const qw = console.warn;
  const qe = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    for (let i = 0; i < 8; i += 1) {
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    }
    const cards = {};
    for (const p of container.querySelectorAll('p')) {
      const label = p.textContent?.trim();
      if (['Net Production', 'New Patients', 'Active Patients', 'Broken Appointments'].includes(label)) {
        const cardEl = p.closest('div.rounded-xl');
        if (cardEl) {
          const valEl = cardEl.querySelector('p.text-2xl');
          cards[label] = { value: valEl?.textContent?.trim() ?? '', full: cardEl.textContent?.trim() ?? '' };
        }
      }
    }
    return { text: container.textContent, cards };
  } finally {
    await act(async () => root.unmount());
    container.remove();
    console.warn = qw;
    console.error = qe;
  }
}

test('multi-office distinct patient collision withholds active/uniquePatients while keeping single-office, practice-wide, additive totals, real zeros, and blank/boolean rejection exact', async () => {
  // Synthetic cross-office collision: Brick has 50 distinct patients, Barnegat
  // has 40 distinct patients, and 15 people visited both offices (true union 75,
  // NOT 90). Practice-wide backend endpoint returns deduplicated 120.
  const collisionFixtures = {
    [BRICK.loc]: {
      patients: { newPatients: 8, activePatients: 50, uniquePatients: 50 },
      production: { grossProduction: 1000, netProduction: 900, adjustments: -100 },
      collections: { totalCollections: 800 },
    },
    [BARNEGAT.loc]: {
      patients: { newPatients: 5, activePatients: 40, uniquePatients: 40 },
      production: { grossProduction: 2000, netProduction: 1800, adjustments: -200 },
      collections: { totalCollections: 1600 },
    },
    ALL: {
      patients: { newPatients: 22, activePatients: 120, uniquePatients: 120 },
      production: { grossProduction: 5000, netProduction: 4500, adjustments: -500 },
      collections: { totalCollections: 4000 },
    },
    DEFAULT: {
      patients: { newPatients: 4, activePatients: 20, uniquePatients: 20 },
      production: { grossProduction: 1000, netProduction: 900, adjustments: -100 },
      collections: { totalCollections: 800 },
    },
  };

  // 1. Service-level multi-office summary & sparklines: active/unique withheld, additive exact
  setupEnv({ auth: { user: { id: 'u' }, userProfile: { id: 'u', role: 'office_manager' } }, fixtures: collisionFixtures });
  const multiSummary = await kpiService.fetchKpiSummary({
    startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11,
    officeIds: [BRICK.id, BARNEGAT.id],
    requireExplicitOffices: true,
  });
  assert.equal(multiSummary.activePatients, null, 'multi-office activePatients must be unavailable (not 50+40=90)');
  assert.equal(multiSummary.uniquePatients, null, 'multi-office uniquePatients must be unavailable (not 50+40=90)');
  assert.equal(multiSummary.activePatientsUnavailableReason, 'multi_office_distinct_patients');
  assert.equal(multiSummary.newPatients, 13, 'additive newPatients across Brick+Barnegat stays exact');
  assert.equal(multiSummary.grossProduction, 3000);
  assert.equal(multiSummary.netProduction, 2700);
  assert.equal(multiSummary.collections, 2400);

  const multiSpark = await kpiService.fetchSparklineData({
    officeIds: [BRICK.id, BARNEGAT.id],
    requireExplicitOffices: true,
  });
  assert.equal(multiSpark.length, 6);
  for (const pt of multiSpark) {
    assert.equal(pt.activePatients, null, 'multi-office sparkline must not sum per-office activePatients');
    assert.equal(pt.production, 2700);
    assert.equal(pt.collections, 2400);
    assert.equal(pt.newPatients, 13);
  }

  // 2. End-to-end rendered KPI page for 2-office manager: neither summary nor secondary fetch adds active/uniquePatients
  const multiOm = { id: 'u-om-multi', role: 'office_manager', office_id: null, is_active: true, is_approved: true, status: 'Active' };
  const multiRender = await renderKpis({
    auth: { user: { id: multiOm.id }, userProfile: multiOm },
    assignments: [
      { user_id: multiOm.id, office_id: BRICK.id, all_offices: false },
      { user_id: multiOm.id, office_id: BARNEGAT.id, all_offices: false },
    ],
    fixtures: collisionFixtures,
  });
  assert.equal(multiRender.cards['Active Patients']?.value, 'N/A', 'multi-office Active Patients card must show N/A');
  assert.match(multiRender.cards['Active Patients']?.full || '', /Unavailable for multi-office view/i);
  assert.notEqual(multiRender.cards['Active Patients']?.value, '90', 'must never render double-counted sum 90');
  assert.equal(multiRender.cards['New Patients']?.value, '13');
  assert.equal(multiRender.cards['Net Production']?.value, '$2,700');

  // 3. Single-office aggregate stays intact
  const singleSummary = await kpiService.fetchKpiSummary({
    startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11,
    officeIds: [BRICK.id],
    requireExplicitOffices: true,
  });
  assert.equal(singleSummary.activePatients, 50);
  assert.equal(singleSummary.uniquePatients, 50);
  assert.equal(singleSummary.activePatientsUnavailableReason, undefined);
  const singleOm = { id: 'u-om-brick', role: 'office_manager', office_id: BRICK.id, is_active: true, is_approved: true, status: 'Active' };
  const singleRender = await renderKpis({
    auth: { user: { id: singleOm.id }, userProfile: singleOm },
    assignments: [{ user_id: singleOm.id, office_id: BRICK.id, all_offices: false }],
    fixtures: collisionFixtures,
  });
  assert.equal(singleRender.cards['Active Patients']?.value, '50');

  // 4. Practice-wide aggregate (broad role, All Locations) stays intact
  const owner = { id: 'u-owner', role: 'super_admin', office_id: null, is_active: true, is_approved: true, status: 'Active' };
  const allSummary = await kpiService.fetchKpiSummary({
    startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11,
    officeIds: [],
    requireExplicitOffices: false,
  });
  assert.equal(allSummary.activePatients, 120);
  assert.equal(allSummary.uniquePatients, 120);
  const allRender = await renderKpis({
    auth: { user: { id: owner.id }, userProfile: owner },
    fixtures: collisionFixtures,
  });
  assert.equal(allRender.cards['Active Patients']?.value, '120');

  // 5. Multi-office numeric helper: retain real zero; reject blank/whitespace/boolean/missing
  assert.deepEqual(sumNumericFields([{ newPatients: 0, netProduction: 0 }, { newPatients: 0, netProduction: '0' }], ['newPatients', 'netProduction']), {
    newPatients: 0,
    netProduction: 0,
  });
  assert.deepEqual(sumNumericFields([{ newPatients: 0 }, { newPatients: 7 }], ['newPatients']), { newPatients: 7 });
  for (const bad of ['', '   ', false, true, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, [], {}, '12px']) {
    assert.equal(
      kpiService.sumCompleteNullable([10, bad]),
      null,
      `sumCompleteNullable must reject ${JSON.stringify(bad)}`
    );
    assert.deepEqual(
      sumNumericFields([{ newPatients: 10 }, { newPatients: bad }], ['newPatients']),
      { newPatients: null },
      `sumNumericFields must reject ${JSON.stringify(bad)}`
    );
  }

  // 6. Real zero vs missing/blank/boolean through fetchKpiSummary multi-office path
  setupEnv({
    auth: { user: { id: multiOm.id }, userProfile: multiOm },
    fixtures: {
      [BRICK.loc]: {
        patients: { newPatients: 0, activePatients: 0, uniquePatients: 0 },
        production: { grossProduction: 0, netProduction: 0, adjustments: 0 },
        collections: { totalCollections: 0 },
      },
      [BARNEGAT.loc]: {
        patients: { newPatients: 0, activePatients: 0, uniquePatients: 0 },
        production: { grossProduction: 0, netProduction: 0, adjustments: 0 },
        collections: { totalCollections: 0 },
      },
    },
  });
  const zeroSummary = await kpiService.fetchKpiSummary({
    startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11,
    officeIds: [BRICK.id, BARNEGAT.id],
    requireExplicitOffices: true,
  });
  assert.equal(zeroSummary.newPatients, 0, 'real zero newPatients across offices must stay 0');
  assert.equal(zeroSummary.netProduction, 0, 'real zero netProduction across offices must stay 0');
  assert.equal(zeroSummary.collections, 0, 'real zero collections across offices must stay 0');
  assert.equal(zeroSummary.activePatients, null, 'multi-office activePatients stays unavailable even on zero');

  setupEnv({
    auth: { user: { id: multiOm.id }, userProfile: multiOm },
    fixtures: {
      [BRICK.loc]: {
        patients: { newPatients: 6, activePatients: 20, uniquePatients: 20 },
        production: { grossProduction: 500, netProduction: 450, adjustments: -50 },
        collections: { totalCollections: 400 },
      },
      [BARNEGAT.loc]: {
        patients: { newPatients: '', activePatients: 15, uniquePatients: 15 },
        production: { grossProduction: false, netProduction: '   ', adjustments: true },
        collections: { totalCollections: null },
      },
    },
  });
  const invalidSummary = await kpiService.fetchKpiSummary({
    startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11,
    officeIds: [BRICK.id, BARNEGAT.id],
    requireExplicitOffices: true,
  });
  assert.equal(invalidSummary.newPatients, null, 'blank string in one office must withhold multi-office newPatients');
  assert.equal(invalidSummary.grossProduction, null, 'boolean false in one office must withhold multi-office grossProduction');
  assert.equal(invalidSummary.netProduction, null, 'whitespace string in one office must withhold multi-office netProduction');
  assert.equal(invalidSummary.collections, null, 'missing null in one office must withhold multi-office collections');
});
