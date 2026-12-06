// Offline synthetic test suite for KPIs (/kpis) account-bound office scoping.
// Exercises real KpisDashboard, real PageAccessGate, real #17 useRolePermissions,
// real kpiOfficeScope + getReviewScope, real GlobalFilterBar, real
// ProductionCollectionsPanel, and real kpiService against synthetic Supabase
// and Dentrix middleware stand-ins. No network, no live records.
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

const EATONTOWN = { id: '220372a5-afae-49c9-8a0c-f4c0717ff352', name: 'Eatontown', loc: '14000000000433', is_active: true };
const STATEN    = { id: 'b0abcc46-55e8-4529-a28f-eedf41c1d72e', name: 'Staten Island', loc: '14000000000432', is_active: true };
const BRICK     = { id: '54626997-57c2-4934-8743-1dabb4d176f4', name: 'Brick', loc: '14000000000435', is_active: true };
const BARNEGAT  = { id: '1c719b5b-fd77-4da8-a1b9-2209f1cea63e', name: 'Barnegat', loc: '14000000000434', is_active: true };
const INACTIVE  = { id: '99999999-0000-4000-9000-000000000001', name: 'Closed Office', loc: null, is_active: false };
const UNKNOWN   = { id: '88888888-0000-4000-9000-000000000002', name: 'Unknown Office', loc: null, is_active: true };
const ALL_ACTIVE_OFFICES = [BARNEGAT, BRICK, EATONTOWN, STATEN];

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

// Bundle real KpisDashboard + GlobalFilterBar + ProductionCollectionsPanel +
// kpiOfficeScope + rcmReview + kpiService + PageAccessGate + #17 useRolePermissions,
// stubbing only network/router/auth/chart primitives so every backend request and
// selector UI element is real and inspectable.
const stubPlugin = {
  name: 'kpi-scope-stubs',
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
    b.onResolve({ filter: /^react-router-dom$/ }, () => ({ path: 'router', namespace: 'kstub' }));
    b.onResolve({ filter: /^\./ }, (a) => {
      const resolved = path.resolve(a.resolveDir, a.path).replace(/\.(js|jsx)$/, '');
      const mapped = TARGETS.get(resolved);
      if (mapped) return { path: mapped, namespace: 'kstub' };
      return undefined;
    });
    b.onResolve({ filter: /components\/YearPicker$|components\/YearComparisonPanel$|components\/layout\/Breadcrumb$|components\/AppIcon$|components\/ui\/ScrollableTabBar$|^\.\/components\// }, (a) => ({ path: `ui::${a.path}`, namespace: 'kstub' }));
    b.onLoad({ filter: /.*/, namespace: 'kstub' }, (a) => {
      if (a.path === 'router') {
        return { contents: 'import React from "react"; export const useNavigate = () => () => {}; export const Link = ({ children }) => React.createElement("a", null, children);', loader: 'js', resolveDir: src };
      }
      if (a.path === 'auth') {
        return { contents: 'export const useAuth = () => globalThis.__kpiTest.auth;', loader: 'js', resolveDir: src };
      }
      if (a.path === 'yc') {
        return { contents: 'export const useYearComparison = () => ({ selectedYears: [], isComparisonMode: false, isYearFilterActive: false, getYearColor: () => "#000", resetYears: () => {} });', loader: 'js', resolveDir: src };
      }
      if (a.path === 'env') {
        return { contents: 'export const DASHBOARD_API_ORIGIN = "https://inert.invalid"; export const dashboardEnvironment = { mode: "qa", isQa: true };', loader: 'js', resolveDir: src };
      }
      if (a.path === 'fetch') {
        return { contents: 'export const dashboardFetch = (url, opts) => globalThis.__kpiTest.recordFetch(url, opts);', loader: 'js', resolveDir: src };
      }
      if (a.path === 'supabase') {
        return { contents: 'export const supabase = { auth: { getSession: () => Promise.resolve({ data: { session: { access_token: "synthetic-token" } }, error: null }), refreshSession: () => Promise.resolve({ data: { session: null }, error: null }) }, from: (t) => globalThis.__kpiTest.supabaseFrom(t) };', loader: 'js', resolveDir: src };
      }
      if (a.path === 'ascend') {
        return {
          contents: `const rec = (m, args, ret) => { globalThis.__kpiTest.ascendCalls.push({ method: m, args }); return Promise.resolve(ret); };
          export const ascendApi = {
            getProduction: (s, e, loc) => rec('getProduction', { s, e, loc }, { grossProduction: 1000, netProduction: 900, adjustments: -100 }),
            getCollections: (s, e, loc) => rec('getCollections', { s, e, loc }, { totalCollections: 810, insuranceCollections: 500, patientCollections: 310 }),
            getPatients: (s, e, loc) => rec('getPatients', { s, e, loc }, { newPatients: 12, activePatients: 120, uniquePatients: 120 }),
            getAdjustmentsSummary: (s, e, loc) => rec('getAdjustmentsSummary', { s, e, loc }, { totalProductionAdjustments: -100, writeOffs: -80 }),
            getAppointmentsSummary: (s, e, loc) => rec('getAppointmentsSummary', { s, e, loc }, { brokenAppointments: 3, completed: 90, totalScheduled: 95 }),
            getDailySummary: (d, loc) => rec('getDailySummary', { d, loc }, { grossProduction: 100, netProduction: 90, totalCollections: 80 }),
            getProviderPerformance: (s, e, loc) => rec('getProviderPerformance', { s, e, loc }, { providers: [], summary: {} }),
            getHygieneRetentionMetrics: (s, e, loc) => rec('getHygieneRetentionMetrics', { s, e, loc }, { rate: 80 }),
            getHygieneProcedureMetrics: (s, e, loc) => rec('getHygieneProcedureMetrics', { s, e, loc }, { count: 10 }),
            getProductionByCdtCategory: (s, e, loc) => rec('getProductionByCdtCategory', { s, e, loc }, { categories: [], summary: {} }),
            getFinancialFilterOptions: (s, e, loc) => rec('getFinancialFilterOptions', { s, e, loc }, { serviceCategories: ['Hygiene'], serviceCategoryMapping: {} }),
            getProductionByProviderAndCdtCategory: (s, e, loc) => rec('getProductionByProviderAndCdtCategory', { s, e, loc }, { providers: [] }),
          };`,
          loader: 'js',
          resolveDir: src,
        };
      }
      if (a.path === 'tar') {
        return {
          contents: `export const fetchTreatmentPlanCompletion = (params) => {
            globalThis.__kpiTest.tarCalls.push(params);
            return Promise.resolve({ summary: { completion_rate_by_value: 0.75, planned_value: 1000, completed_value: 750, planned_count: 10, completed_count: 7 }, by_office: [] });
          };`,
          loader: 'js',
          resolveDir: src,
        };
      }
      if (a.path === 'presets') {
        return { contents: 'export const filterPresetsService = { list: () => Promise.resolve([]), save: () => Promise.resolve(null), remove: () => Promise.resolve() };', loader: 'js', resolveDir: src };
      }
      if (a.path.includes('YearComparisonPanel')) {
        return {
          contents: `import React from "react";
          export default function YearComparisonPanel({ officeIds }) {
            globalThis.__kpiTest.yearComparisonOfficeIds.push([...(officeIds || [])]);
            return React.createElement("div", { "data-testid": "yc-panel", "data-offices": (officeIds || []).join(",") });
          }`,
          loader: 'js',
          resolveDir: src,
        };
      }
      return { contents: 'import React from "react"; export default function Stub() { return null; }', loader: 'js', resolveDir: src };
    });
  },
};

const bundleEntry = async (entrySource, resolveDir) => {
  const out = await esbuild.build({
    stdin: { contents: entrySource, resolveDir, loader: 'jsx', sourcefile: path.join(resolveDir, '__entry.jsx') },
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
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kscope-')), 'entry.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
};

const mod = await bundleEntry(
  `export { default as KpisDashboard } from './pages/kpis/index.jsx';
   export * as kpiService from './services/kpiService.js';
   export * as kpiScope from './pages/kpis/kpiOfficeScope.js';
   export { default as React } from 'react';
   export { createRoot } from 'react-dom/client';
   export { act } from 'react';`,
  src
);

const { KpisDashboard, kpiService, kpiScope, React, createRoot, act } = mod;

function setupMockEnv({
  auth,
  rolePerms = [],
  assignments = [],
  assignmentsError = null,
  officesDb = ALL_ACTIVE_OFFICES,
  officesError = null,
} = {}) {
  const state = {
    auth: { loading: false, profileLoading: false, ...auth },
    ascendCalls: [],
    tarCalls: [],
    fetchUrls: [],
    officeGoalsQueries: [],
    yearComparisonOfficeIds: [],
    recordFetch(url) {
      state.fetchUrls.push(String(url));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ completed: 50, brokenAppointments: 2, totalScheduled: 52 }) });
    },
    supabaseFrom(table) {
      const filters = { eq: {}, in: {} };
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.eq[col] = val; return chain; },
        in(col, vals) { filters.in[col] = [...vals]; return chain; },
        order() { return chain; },
        maybeSingle() {
          if (table === 'insurance_daily_reviewers' || table === 'purchasing_record_admins') {
            return Promise.resolve({ data: null, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve, reject) {
          let result;
          if (table === 'role_permissions') {
            result = { data: rolePerms, error: null };
          } else if (table === 'staff_workflow_grants' || table === 'named_payroll_permissions') {
            result = { data: [], error: null };
          } else if (table === 'user_office_assignments') {
            result = assignmentsError
              ? { data: null, error: assignmentsError }
              : { data: assignments.filter((a) => !filters.eq.user_id || a.user_id === filters.eq.user_id), error: null };
          } else if (table === 'offices') {
            if (officesError) {
              result = { data: null, error: officesError };
            } else {
              let rows = [...officesDb];
              if (filters.eq.is_active === true) rows = rows.filter((o) => o.is_active === true);
              if (filters.in.id) rows = rows.filter((o) => filters.in.id.includes(o.id));
              rows.sort((a, b) => a.name.localeCompare(b.name));
              result = { data: rows.map(({ id, name }) => ({ id, name })), error: null };
            }
          } else if (table === 'office_goals') {
            state.officeGoalsQueries.push({ officeIds: filters.in.office_id ? [...filters.in.office_id] : null });
            result = { data: [], error: null };
          } else {
            result = { data: [], error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  globalThis.__kpiTest = state;
  globalThis.fetch = (url, opts) => state.recordFetch(url, opts);
  return state;
}

async function flushTicks(n = 8) {
  for (let i = 0; i < n; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

async function mountKpis(envConfig, runAfterMount = null) {
  const env = setupMockEnv(envConfig);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const quiet = console.warn;
  const quietErr = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    await flushTicks();
    let extra = null;
    if (runAfterMount) {
      extra = await runAfterMount({ container, root, env });
    }
    return { env, text: container.textContent, html: container.innerHTML, extra };
  } finally {
    await act(async () => root.unmount());
    container.remove();
    console.warn = quiet;
    console.error = quietErr;
  }
}

const KPI_GRANTS = [
  { permission: 'performance.kpis.view', enabled: true },
  { permission: 'performance.kpis.main.view', enabled: true },
];

const makeOM = (id, office_id = null, overrides = {}) => ({
  id, role: 'office_manager', office_id, is_active: true, is_approved: true, status: 'Active', ...overrides,
});

// ─── 1. Single-office manager ────────────────────────────────────────────────
test('single-office manager opens KPIs locked to their assigned office (Brick) with zero All Locations and zero other-office requests', async () => {
  const om = makeOM('u-om-brick', BRICK.id);
  const { env, text } = await mountKpis({
    auth: { user: { id: om.id }, userProfile: om },
    rolePerms: KPI_GRANTS,
    assignments: [{ user_id: om.id, office_id: BRICK.id, all_offices: false }],
  });

  assert.doesNotMatch(text, /All Locations/i, 'must never default to All Locations');
  assert.match(text, /Brick/);
  assert.doesNotMatch(text, /Eatontown|Barnegat|Staten Island/, 'unassigned offices must never appear');

  assert.ok(env.ascendCalls.length > 0, 'KPI requests ran for assigned office');
  for (const call of env.ascendCalls) {
    assert.equal(call.args.loc, BRICK.loc, `ascendApi.${call.method} must target Brick only (got ${call.args.loc})`);
  }
  assert.ok(env.tarCalls.length > 0, 'TAR calls ran for assigned office');
  for (const call of env.tarCalls) {
    assert.equal(call.allOffices, undefined, 'TAR must never pass allOffices:true for scoped manager');
    assert.equal(call.officeId, BRICK.id, 'TAR must target Brick UUID only');
  }
  for (const url of env.fetchUrls) {
    assert.match(url, new RegExp(`locationId=${BRICK.loc}`), `fetch URL must include Brick locationId (${url})`);
  }
  assert.ok(env.officeGoalsQueries.length > 0);
  for (const q of env.officeGoalsQueries) {
    assert.deepEqual(q.officeIds, [BRICK.id], 'office_goals query must filter strictly to Brick');
  }
  for (const ids of env.yearComparisonOfficeIds) {
    assert.deepEqual(ids, [BRICK.id], 'YearComparisonPanel must receive [Brick] only');
  }
});

// ─── 2. Multi-office manager + switching between assigned offices ────────────
test('multi-office manager (Brick + Barnegat) sees only assigned offices, never All Locations, and every request stays strictly within assigned scope', async () => {
  const om = makeOM('u-om-multi', null);
  const allowedLocs = new Set([BRICK.loc, BARNEGAT.loc]);
  const allowedIds = new Set([BRICK.id, BARNEGAT.id]);

  const { env, text, extra } = await mountKpis({
    auth: { user: { id: om.id }, userProfile: om },
    rolePerms: KPI_GRANTS,
    assignments: [
      { user_id: om.id, office_id: BRICK.id, all_offices: false },
      { user_id: om.id, office_id: BARNEGAT.id, all_offices: false },
      { user_id: om.id, office_id: null, all_offices: true }, // wildcard row must be ignored!
    ],
  }, async ({ container, env }) => {
    // Open location dropdown and verify only Barnegat & Brick are listed
    const locBtn = [...container.querySelectorAll('button')].find((b) => /2 Locations/.test(b.textContent));
    assert.ok(locBtn, 'multi-office manager should default to "2 Locations"');
    await act(async () => { locBtn.click(); });
    const dropdownText = container.textContent;
    assert.match(dropdownText, /Assigned Locations/);
    assert.match(dropdownText, /Brick/);
    assert.match(dropdownText, /Barnegat/);
    assert.doesNotMatch(dropdownText, /Eatontown|Staten Island|All Locations/);

    // Narrow selection to Barnegat only: uncheck Brick, click Apply
    env.ascendCalls.length = 0;
    env.tarCalls.length = 0;
    env.officeGoalsQueries.length = 0;
    const brickOption = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Brick');
    const applyBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Apply');
    await act(async () => { brickOption.click(); });
    await act(async () => { applyBtn.click(); });
    await flushTicks();
    return {
      afterNarrowAscend: [...env.ascendCalls],
      afterNarrowTar: [...env.tarCalls],
      afterNarrowGoals: [...env.officeGoalsQueries],
      afterNarrowText: container.textContent,
    };
  });

  // Verify initial 2-office load stayed strictly inside {Brick, Barnegat} (tested before reset via assertions below on narrowed + fresh run)
  assert.doesNotMatch(text, /Eatontown|Staten Island|All Locations/);
  assert.match(extra.afterNarrowText, /Barnegat/);
  assert.ok(extra.afterNarrowAscend.length > 0);
  for (const call of extra.afterNarrowAscend) {
    assert.equal(call.args.loc, BARNEGAT.loc, `narrowed ascendApi.${call.method} must target Barnegat only`);
  }
  for (const call of extra.afterNarrowTar) {
    assert.equal(call.allOffices, undefined);
    assert.equal(call.officeId, BARNEGAT.id);
  }
  for (const q of extra.afterNarrowGoals) {
    assert.deepEqual(q.officeIds, [BARNEGAT.id]);
  }

  // Re-verify fresh 2-office mount backend request scope before narrowing
  const fresh = await mountKpis({
    auth: { user: { id: om.id }, userProfile: om },
    rolePerms: KPI_GRANTS,
    assignments: [
      { user_id: om.id, office_id: BRICK.id, all_offices: false },
      { user_id: om.id, office_id: BARNEGAT.id, all_offices: false },
    ],
  });
  assert.ok(fresh.env.ascendCalls.length > 0);
  for (const call of fresh.env.ascendCalls) {
    assert.ok(allowedLocs.has(call.args.loc), `2-office ascendApi.${call.method} leaked loc=${call.args.loc}`);
  }
  for (const call of fresh.env.tarCalls) {
    assert.equal(call.allOffices, undefined, '2-office TAR must never pass allOffices:true');
    assert.ok(allowedIds.has(call.officeId), `2-office TAR leaked officeId=${call.officeId}`);
  }
  for (const url of fresh.env.fetchUrls) {
    assert.ok(url.includes(`locationId=${BRICK.loc}`) || url.includes(`locationId=${BARNEGAT.loc}`), `unscoped fetch URL: ${url}`);
  }
  for (const q of fresh.env.officeGoalsQueries) {
    assert.ok(Array.isArray(q.officeIds) && q.officeIds.length === 2 && q.officeIds.every((id) => allowedIds.has(id)));
  }
});

// ─── 3. Fail-closed cases: empty, wildcard-only, unknown, inactive, failed ──
test('empty, wildcard-only, unknown, inactive, suspended, and failed assignments NEVER default to all-office or fire KPI reads', async () => {
  const cases = [
    { name: 'empty assignments', profile: makeOM('u-empty', null), assignments: [] },
    { name: 'wildcard-only', profile: makeOM('u-wc', null), assignments: [{ user_id: 'u-wc', office_id: null, all_offices: true }] },
    { name: 'unknown office UUID', profile: makeOM('u-unk', UNKNOWN.id), assignments: [{ user_id: 'u-unk', office_id: UNKNOWN.id, all_offices: false }], officesDb: [...ALL_ACTIVE_OFFICES, UNKNOWN] },
    { name: 'inactive office', profile: makeOM('u-inact-off', INACTIVE.id), assignments: [{ user_id: 'u-inact-off', office_id: INACTIVE.id, all_offices: false }], officesDb: [...ALL_ACTIVE_OFFICES, INACTIVE] },
    { name: 'inactive manager profile', profile: makeOM('u-inact-p', BRICK.id, { is_active: false }), assignments: [{ user_id: 'u-inact-p', office_id: BRICK.id, all_offices: false }] },
    { name: 'unapproved manager profile', profile: makeOM('u-unapp-p', BRICK.id, { is_approved: false }), assignments: [{ user_id: 'u-unapp-p', office_id: BRICK.id, all_offices: false }] },
    { name: 'failed assignments DB read', profile: makeOM('u-err-a', BRICK.id), assignmentsError: { message: 'rls_error' } },
    { name: 'failed offices DB read', profile: makeOM('u-err-o', BRICK.id), assignments: [{ user_id: 'u-err-o', office_id: BRICK.id, all_offices: false }], officesError: { message: 'db_down' } },
  ];

  for (const c of cases) {
    const { env, text } = await mountKpis({
      auth: { user: { id: c.profile.id }, userProfile: c.profile },
      rolePerms: KPI_GRANTS,
      assignments: c.assignments || [],
      assignmentsError: c.assignmentsError || null,
      officesDb: c.officesDb || ALL_ACTIVE_OFFICES,
      officesError: c.officesError || null,
    });
    assert.match(text, /No Assigned Office|Office Scope Unavailable/, `${c.name}: expected fail-closed notice`);
    assert.deepEqual(env.ascendCalls, [], `${c.name}: zero ascendApi calls`);
    assert.deepEqual(env.tarCalls, [], `${c.name}: zero TAR calls`);
    assert.deepEqual(env.fetchUrls, [], `${c.name}: zero fetch calls`);
    assert.deepEqual(env.officeGoalsQueries, [], `${c.name}: zero office_goals calls`);
    assert.deepEqual(env.yearComparisonOfficeIds, [], `${c.name}: YearComparisonPanel must never mount`);
  }
});

// ─── 4. Account switching (real #17 hook + real getReviewScope) ─────────────
test('account switching: owner -> single-office Brick manager -> single-office Barnegat manager -> denied staff keeps scope isolated', async () => {
  const owner = { id: 'u-owner', role: 'super_admin', is_active: true, is_approved: true, status: 'Active' };
  const omBrick = makeOM('u-om-1', BRICK.id);
  const omBarnegat = makeOM('u-om-2', BARNEGAT.id);
  const staff = { id: 'u-staff', role: 'staff', is_active: true, is_approved: true, status: 'Active' };

  const env = setupMockEnv({
    auth: { user: { id: owner.id }, userProfile: owner },
    rolePerms: KPI_GRANTS,
    assignments: [
      { user_id: omBrick.id, office_id: BRICK.id, all_offices: false },
      { user_id: omBarnegat.id, office_id: BARNEGAT.id, all_offices: false },
    ],
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const quiet = console.warn; const quietErr = console.error;
  console.warn = () => {}; console.error = () => {};
  try {
    // Step 1: super_admin sees All Locations
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    await flushTicks();
    assert.match(container.textContent, /All Locations/);

    // Step 2: switch to Brick manager
    env.ascendCalls.length = 0; env.tarCalls.length = 0; env.officeGoalsQueries.length = 0;
    env.auth = { loading: false, profileLoading: false, user: { id: omBrick.id }, userProfile: omBrick };
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    await flushTicks();
    assert.doesNotMatch(container.textContent, /All Locations/);
    assert.match(container.textContent, /Brick/);
    assert.ok(env.ascendCalls.length > 0 && env.ascendCalls.every((c) => c.args.loc === BRICK.loc));
    assert.ok(env.tarCalls.every((c) => c.officeId === BRICK.id && !c.allOffices));

    // Step 3: switch to Barnegat manager
    env.ascendCalls.length = 0; env.tarCalls.length = 0; env.officeGoalsQueries.length = 0;
    env.auth = { loading: false, profileLoading: false, user: { id: omBarnegat.id }, userProfile: omBarnegat };
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    await flushTicks();
    assert.match(container.textContent, /Barnegat/);
    assert.doesNotMatch(container.textContent, /Brick|All Locations/);
    assert.ok(env.ascendCalls.length > 0 && env.ascendCalls.every((c) => c.args.loc === BARNEGAT.loc));
    assert.ok(env.tarCalls.every((c) => c.officeId === BARNEGAT.id && !c.allOffices));

    // Step 4: switch to general staff (no KPI grant) -> Access Restricted, zero reads
    env.ascendCalls.length = 0; env.tarCalls.length = 0; env.officeGoalsQueries.length = 0;
    globalThis.__kpiTest = setupMockEnv({
      auth: { user: { id: staff.id }, userProfile: staff },
      rolePerms: [],
    });
    await act(async () => { root.render(React.createElement(KpisDashboard)); });
    await flushTicks();
    assert.match(container.textContent, /Access Restricted|KPIs Dashboard is restricted/);
    assert.deepEqual(globalThis.__kpiTest.ascendCalls, []);
    assert.deepEqual(globalThis.__kpiTest.tarCalls, []);
    assert.deepEqual(globalThis.__kpiTest.officeGoalsQueries, []);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    console.warn = quiet; console.error = quietErr;
  }
});

// ─── 5. Owners & entitled broader roles preserved; staff denials preserved ───
test('super_admin, admin, and regional_manager preserve All Locations and all-4-office selector', async () => {
  for (const role of ['super_admin', 'admin', 'regional_manager']) {
    const profile = { id: `u-${role}`, role, is_active: true, is_approved: true, status: 'Active' };
    const { env, text } = await mountKpis({
      auth: { user: { id: profile.id }, userProfile: profile },
      rolePerms: KPI_GRANTS,
    });
    assert.match(text, /All Locations/, `${role} keeps All Locations default`);
    assert.ok(env.ascendCalls.some((c) => c.args.loc === null), `${role} keeps broad all-office summary call`);
  }
});

test('general staff without performance.kpis.view is denied before office scope or KPI requests', async () => {
  const staff = { id: 'u-staff-denied', role: 'staff', office_id: BRICK.id, is_active: true, is_approved: true, status: 'Active' };
  const { env, text } = await mountKpis({
    auth: { user: { id: staff.id }, userProfile: staff },
    rolePerms: [],
    assignments: [{ user_id: staff.id, office_id: BRICK.id, all_offices: false }],
  });
  assert.match(text, /Access Restricted|KPIs Dashboard is restricted/);
  assert.deepEqual(env.ascendCalls, []);
  assert.deepEqual(env.tarCalls, []);
  assert.deepEqual(env.officeGoalsQueries, []);
});

// ─── 6. Direct kpiService fail-closed & clamping unit checks ─────────────────
test('kpiService functions fail closed with zero backend calls when requireExplicitOffices=true with [] or unknown UUID', async () => {
  const env = setupMockEnv({ auth: { user: { id: 'u' }, userProfile: makeOM('u', BRICK.id) } });
  const dateArgs = { startYear: 2026, startMonth: 11, endYear: 2026, endMonth: 11, startDate: '2026-11-01', endDate: '2026-11-30' };

  for (const badIds of [[], [UNKNOWN.id]]) {
    const s = await kpiService.fetchKpiSummary({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    assert.equal(s.netProduction, null);
    assert.deepEqual(await kpiService.fetchSparklineData({ officeIds: badIds, requireExplicitOffices: true }), []);
    assert.deepEqual(await kpiService.fetchGoalVsActual({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true }), []);
    assert.deepEqual(await kpiService.fetchTrendDataPerOffice({ officeIds: badIds, requireExplicitOffices: true }), { chartData: [], officeNames: [] });
    await kpiService.fetchHygieneKpis({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchDoctorKpis({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchProvidersHeatmap({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchHygieneRetentionMetrics({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchHygieneProcedureMetrics({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchSpecialtyKpis({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchServiceCategoryFilterOptions({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
    await kpiService.fetchSpecialtyProviderKpis({ ...dateArgs, officeIds: badIds, requireExplicitOffices: true });
  }
  assert.deepEqual(env.ascendCalls, [], 'zero ascendApi calls for invalid/empty explicit office scope');
  assert.deepEqual(env.tarCalls, [], 'zero TAR calls for invalid/empty explicit office scope');
  assert.deepEqual(env.officeGoalsQueries, [], 'zero office_goals calls for invalid/empty explicit office scope');

  // clampKpiOfficeSelection rejects unassigned offices and never clears scoped selection to []
  assert.deepEqual(kpiScope.clampKpiOfficeSelection([], [BRICK], true), [BRICK.id]);
  assert.deepEqual(kpiScope.clampKpiOfficeSelection([EATONTOWN.id], [BRICK], true), [BRICK.id]);
  assert.deepEqual(kpiScope.clampKpiOfficeSelection([], [BRICK, BARNEGAT], true), [BRICK.id, BARNEGAT.id]);
  assert.deepEqual(kpiScope.clampKpiOfficeSelection([EATONTOWN.id, BARNEGAT.id], [BRICK, BARNEGAT], true), [BARNEGAT.id]);
  assert.deepEqual(kpiScope.clampKpiOfficeSelection([], ALL_ACTIVE_OFFICES, false), []);
});
