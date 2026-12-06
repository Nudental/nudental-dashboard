// Four remaining pages after PR #9 (six gated routes) and PR #28 (eight sweep
// routes): Users Management, Office Performance, Expense Report, and KPIs.
// Offline, inert, synthetic principals; verifies hook-order safety, zero
// component/data reads while held or denied, preserved authorized grants,
// fail-closed empty-map handling, Dr. G's approved QA positive general-staff
// StaffOfficeScorecard path on /office-performance when broad Office
// Performance is disabled, dedicated /my-office-scorecard navigation, and
// real-hook #17 principal+role binding.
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
const autoStub = path.join(here, 'auto-stub.js');
const gate = path.join(src, 'components', 'PageAccessGate.jsx');
const scorecardDir = path.join(src, 'pages', 'staff-office-scorecard');
const scorecardFile = path.join(scorecardDir, 'index.jsx');
const frontendModules = path.resolve(src, '../node_modules');

const EXPLICIT = /^react-router-dom$|contexts\/AuthContext$|hooks\/useRbacGuard$|components\/AppIcon$|lib\/supabase$/;
const importsOf = (text) => {
  const map = new Map();
  for (const m of text.matchAll(/import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const [, clause, spec] = m;
    const entry = map.get(spec) || { def: null, names: new Set() };
    const def = clause.match(/^([A-Za-z_$][\w$]*)/);
    if (def && !clause.startsWith('{') && !clause.startsWith('*')) entry.def = def[1];
    const named = clause.match(/\{([^}]*)\}/);
    if (named) named[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach((n) => entry.names.add(n));
    map.set(spec, entry);
  }
  return map;
};

function makePlugin({ realPermsFile = null, entryFile, entryText }) {
  return {
    name: 'remaining-four-stubs',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if ([stubs, permsStub, autoStub].includes(a.importer) || a.importer.includes(`${path.sep}node_modules${path.sep}`) || a.importer.startsWith('auto:')) return undefined;
        if (/hooks\/useRolePermissions$/.test(a.path)) {
          return { path: realPermsFile || permsStub };
        }
        if (/contexts\/AuthContext$/.test(a.path)) return { path: 'auth-ext', namespace: 'ext' };
        if (/lib\/supabase$/.test(a.path)) return { path: realPermsFile ? 'supa-real17' : 'supa-ext', namespace: 'ext' };
        if (/kpiOfficeScope$/.test(a.path)) return { path: 'kpi-scope-ext', namespace: 'ext' };
        if (EXPLICIT.test(a.path)) return { path: stubs };
        if (a.importer === gate || a.importer === scorecardFile || a.importer === realPermsFile || a.kind === 'entry-point') return undefined;
        if (!a.path.startsWith('.')) return undefined;
        const resolved = path.resolve(a.resolveDir, a.path);
        if (resolved === gate.replace(/\.jsx$/, '')) return undefined;
        if (resolved === scorecardDir || resolved === scorecardFile || resolved === scorecardFile.replace(/\.jsx$/, '')) {
          return { path: scorecardFile };
        }
        // esbuild gives an in-memory historical entry its original path. That
        // file on disk belongs to the current revision and can have other imports.
        const text = path.resolve(a.importer) === entryFile ? entryText : fs.readFileSync(a.importer, 'utf8');
        const entry = importsOf(text).get(a.path) || { def: null, names: new Set() };
        return { path: `${a.importer}::${a.path}`, namespace: 'auto', pluginData: entry };
      });
      b.onLoad({ filter: /.*/, namespace: 'ext' }, (a) => {
        if (a.path === 'auth-ext') {
          return {
            contents: 'export const useAuth = () => ({ user: globalThis.__gate.user, userProfile: globalThis.__gate.profile, loading: false, profileLoading: false });',
            loader: 'js',
          };
        }
        if (a.path === 'supa-ext') {
          return {
            contents: `const chain = (table) => {
              const c = new Proxy(() => {}, {
                get: (_, k) => (k === 'then'
                  ? (res) => {
                      globalThis.__gate.calls.push('supabase.' + table);
                      const rows = globalThis.__gate.tableRows?.[table] ?? [];
                      return Promise.resolve({ data: rows, error: null }).then(res);
                    }
                  : () => c),
              });
              return c;
            };
            export const supabase = { from: (t) => chain(t) };`,
            loader: 'js',
          };
        }
        if (a.path === 'supa-real17') {
          return {
            contents: `export const supabase = { from: (t) => globalThis.__real17Supa.from(t) };`,
            loader: 'js',
          };
        }
        if (a.path === 'kpi-scope-ext') {
          return {
            contents: `export const BROAD_KPI_OFFICE_ROLES = ['super_admin', 'admin', 'regional_manager', 'regional_clinical_manager'];
            export const clampKpiOfficeSelection = (ids, offices, scoped) => (scoped ? (ids?.length ? ids : offices.map((o) => o.id)) : (ids || []));
            export const resolveKpiOfficeScope = async (profile) => {
              globalThis.__gate.calls.push('./kpiOfficeScope:resolveKpiOfficeScope');
              const broad = BROAD_KPI_OFFICE_ROLES.includes(profile?.role);
              return { isOfficeScoped: !broad, offices: [{ id: '54626997-57c2-4934-8743-1dabb4d176f4', name: 'Brick' }] };
            };`,
            loader: 'js',
          };
        }
        return undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'auto' }, (a) => {
        const { def, names } = a.pluginData;
        const label = a.path.split('::')[1];
        const kind = (n) => (/^use[A-Z]/.test(n) ? `hook(${JSON.stringify(label + ':' + n)})` : /^[A-Z][A-Z0-9_]+$/.test(n) ? 'constant()' : /^[A-Z]/.test(n) ? 'component' : `universal(${JSON.stringify(label + ':' + n)})`);
        const lines = [`import { universal, component, hook, constant } from ${JSON.stringify(autoStub)};`];
        for (const n of names) lines.push(`export const ${n} = ${kind(n)};`);
        lines.push(`export default ${def ? kind(def) : 'universal(' + JSON.stringify(label) + ')'};`);
        return { contents: lines.join('\n'), loader: 'js', resolveDir: here };
      });
    },
  };
}

async function bundle(pageFile, source, opts = {}) {
  const dir = path.dirname(path.join(src, pageFile));
  const out = await esbuild.build({
    stdin: {
      contents: `${source}
      export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';`,
      resolveDir: dir,
      loader: 'jsx',
      sourcefile: path.join(src, pageFile),
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules'), frontendModules],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [makePlugin({ ...opts, entryFile: path.resolve(src, pageFile), entryText: source })],
    logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gate4-')), 'page.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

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
dom.window.setInterval = () => 0;
const navOut = await esbuild.build({
  entryPoints: [path.join(src, 'config', 'navConfig.js')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'es2020',
  plugins: [{
    name: 'nav-owner-stub',
    setup(b) {
      b.onResolve({ filter: /ownerRegister$/ }, () => ({ path: 'owner-reg', namespace: 'navstub' }));
      b.onLoad({ filter: /.*/, namespace: 'navstub' }, () => ({
        contents: 'export const canReadRawRegisters = (p) => p?.role === "super_admin";',
        loader: 'js',
      }));
    },
  }],
});
const navFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nav4-')), 'nav.mjs');
fs.writeFileSync(navFile, navOut.outputFiles[0].text);
const navModule = await import(pathToFileURL(navFile).href);
test.after(async () => {
  ports.forEach((p) => { try { p.close(); } catch {} });
  dom.window.close();
  globalThis.setInterval = realSetInterval;
  if (typeof esbuild.stop === 'function') await esbuild.stop();
});

const SYNTHETIC_SCORECARD_ROW = {
  office_id: '54626997-57c2-4934-8743-1dabb4d176f4',
  office_name: 'Brick',
  through_date: '2026-12-05',
  previous_through_date: '2026-11-05',
  current_metrics: {
    production_goal_pct: 94.2,
    collections_goal_pct: 91.5,
    completed_visits: 182,
    new_patients: 24,
    no_show_pct: 6.1,
    acceptance_pct: 78.4,
  },
  previous_metrics: {
    production_goal_pct: 89.0,
    collections_goal_pct: 88.2,
    completed_visits: 170,
    new_patients: 20,
    no_show_pct: 7.3,
    acceptance_pct: 75.0,
  },
  refreshed_at: '2026-12-05T15:00:00Z',
};

const PAGES = {
  users: {
    file: 'pages/users-management/index.jsx',
    grants: ['admin.users.view'],
    deniedRole: { id: 'u-rm', role: 'regional_manager', is_active: true, is_approved: true },
    allowedRole: { id: 'u-admin', role: 'admin', is_active: true, is_approved: true },
    regionalAllowed: false,
    staffScorecardFallback: false,
  },
  officePerf: {
    file: 'pages/office-performance/index.jsx',
    grants: ['performance:office_view', 'performance.office_performance.view'],
    deniedRole: { id: 'u-om', role: 'office_manager', is_active: true, is_approved: true },
    allowedRole: { id: 'u-admin', role: 'admin', is_active: true, is_approved: true },
    allowedPerms: ['performance:office_view'],
    regionalAllowed: true,
    regionalPerms: ['performance:office_view'],
    staffScorecardFallback: true,
  },
  expenseReport: {
    file: 'pages/financial-analytics/ExpenseReport.jsx',
    grants: ['finance.expenses.view'],
    deniedRole: { id: 'u-om', role: 'office_manager', is_active: true, is_approved: true },
    allowedRole: { id: 'u-admin', role: 'admin', is_active: true, is_approved: true },
    regionalAllowed: true,
    staffScorecardFallback: false,
  },
  kpis: {
    file: 'pages/kpis/index.jsx',
    grants: ['performance.kpis.view'],
    extraTabGrant: 'performance.kpis.main.view',
    deniedRole: { id: 'u-om', role: 'office_manager', is_active: true, is_approved: true },
    allowedRole: { id: 'u-admin', role: 'admin', is_active: true, is_approved: true },
    allowedPerms: ['performance.kpis.main.view'],
    regionalAllowed: true,
    regionalPerms: ['performance.kpis.main.view'],
    staffScorecardFallback: false,
  },
};

const OWNER = { id: 'u-owner', role: 'super_admin', is_active: true, is_approved: true };
const RM = { id: 'u-rm', role: 'regional_manager', is_active: true, is_approved: true };
const OM = { id: 'u-om', role: 'office_manager', is_active: true, is_approved: true };
const STAFF = { id: 'u-staff', role: 'staff', is_active: true, is_approved: true };
const INACTIVE_STAFF = { id: 'u-staff-inactive', role: 'staff', is_active: false, is_approved: true };
const UNAPPROVED_STAFF = { id: 'u-staff-unapproved', role: 'staff', is_active: true, is_approved: false };

const perms = (keys = [], loading = false, mapOverride = null) => {
  const map = mapOverride !== null
    ? mapOverride
    : Object.fromEntries([['insurance.daily.review', false], ...keys.map((k) => [k, true])]);
  return {
    loading,
    permissionsMap: map,
    hasPermission: (k) => Boolean(map.__all || map[k]),
  };
};
const signedIn = (profile, p, tableRows = {}) => ({ user: { id: profile.id }, profile, perms: p, tableRows });

const baseRev = process.env.GATE_BASE_REV;
const read = (file) => fs.readFileSync(path.join(src, file), 'utf8');
const readRev = (rev, file) => execFileSync('git', ['show', `${rev}:recovered-frontend/src/${file}`], { encoding: 'utf8', cwd: path.resolve(src, '../..') });

const current = {};
const base = baseRev ? {} : null;
for (const [k, p] of Object.entries(PAGES)) {
  current[k] = await bundle(p.file, read(p.file));
  if (base) base[k] = await bundle(p.file, readRev(baseRev, p.file));
}

const localPermsHook = path.join(src, 'hooks', 'useRolePermissions.js');
const integratedHook = process.env.INTEGRATED_17_HOOK
  || (fs.readFileSync(localPermsHook, 'utf8').includes('principalKey') ? localPermsHook : null);
const real17Pages = {
  ...PAGES,
  pr28AuditReports: { file: 'pages/audit-reports/index.jsx', grants: ['finance.audit_reports.view'], staffScorecardFallback: false },
};
const bundledReal17 = {};
if (integratedHook) {
  for (const [k, p] of Object.entries(real17Pages)) {
    bundledReal17[k] = await bundle(p.file, read(p.file), { realPermsFile: integratedHook });
  }
}

async function walk(mod, steps) {
  const { React, createRoot, act } = mod;
  const errors = [];
  class Boundary extends React.Component {
    constructor(props) { super(props); this.state = { failed: false }; }
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(e) { errors.push(String(e?.message || e)); }
    render() { return this.state.failed ? React.createElement('div', { id: 'boundary' }, 'Something went wrong') : this.props.children; }
  }
  const quiet = console.error;
  console.error = () => {};
  const c = document.createElement('div');
  document.body.appendChild(c);
  const root = createRoot(c);
  const seen = [];
  try {
    for (const step of steps) {
      globalThis.__gate = { ...(globalThis.__gate || {}), ...step, calls: [] };
      await act(async () => { root.render(React.createElement(Boundary, null, React.createElement(mod.default))); });
      for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      seen.push({
        boundary: Boolean(c.querySelector('#boundary')) || /Something went wrong|Users Management Error/i.test(c.textContent),
        denied: Boolean(c.querySelector('#denied')),
        holding: /Checking access/.test(c.textContent),
        scorecard: /My Office Scorecard/.test(c.textContent),
        calls: [...globalThis.__gate.calls],
        text: c.textContent,
      });
    }
  } finally {
    await act(async () => root.unmount());
    c.remove();
    console.error = quiet;
  }
  return { seen, errors };
}

for (const [key, page] of Object.entries(PAGES)) {
  test(`${key}: denied role (${page.deniedRole.role}) - loading then denied, no crash, zero component reads`, async () => {
    const { seen, errors } = await walk(current[key], [
      signedIn(page.deniedRole, perms([], true)),
      signedIn(page.deniedRole, perms([])),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[0].holding && !seen[0].denied);
    assert.ok(seen[1].denied && !seen[1].boundary);
    assert.deepEqual(seen.flatMap((s) => s.calls), []);
  });

  test(`${key}: control - unpatched page hits error boundary on loading -> denied`, { skip: !base && 'set GATE_BASE_REV to run' }, async () => {
    const { seen, errors } = await walk(base[key], [
      signedIn(page.deniedRole, perms([], true)),
      signedIn(page.deniedRole, perms([])),
    ]);
    assert.ok(seen[1].boundary, `expected ${key} base page to hit an error boundary (got: ${seen[1].text.slice(0, 120)})`);
    const combined = `${errors.join(' ')} ${seen[1].text}`;
    assert.match(combined, /hooks/i);
  });

  test(`${key}: office manager without grant is denied with zero component reads`, async () => {
    const { seen, errors } = await walk(current[key], [
      signedIn(OM, perms([], true)),
      signedIn(OM, perms([])),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[1].denied && !seen[1].boundary);
    assert.deepEqual(seen.flatMap((s) => s.calls), []);
  });

  test(`${key}: authorized admin/owner - held while loading (zero reads), then mounts cleanly`, async () => {
    const allowP = perms(page.allowedPerms || []);
    const { seen, errors } = await walk(current[key], [
      signedIn(page.allowedRole, perms([], true)),
      signedIn(page.allowedRole, allowP),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[0].holding);
    assert.deepEqual(seen[0].calls, [], 'nothing requested while access is undecided');
    assert.ok(!seen[1].denied && !seen[1].holding && !seen[1].boundary && !seen[1].scorecard);
  });

  test(`${key}: authorized regional manager behavior is preserved`, async () => {
    const rmPerms = perms(page.regionalPerms || []);
    const { seen, errors } = await walk(current[key], [
      signedIn(RM, perms([], true)),
      signedIn(RM, rmPerms),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[0].holding);
    assert.deepEqual(seen[0].calls, []);
    if (page.regionalAllowed) {
      assert.ok(!seen[1].denied && !seen[1].holding && !seen[1].boundary && !seen[1].scorecard);
    } else {
      assert.ok(seen[1].denied && !seen[1].boundary);
      assert.deepEqual(seen[1].calls, []);
    }
  });

  test(`${key}: authorized holder of existing grant keeps broad access; revoking it handles cleanly without crash`, async () => {
    const holder = OM;
    for (const grant of page.grants) {
      const grantKeys = page.extraTabGrant ? [grant, page.extraTabGrant] : [grant];
      const { seen, errors } = await walk(current[key], [
        signedIn(holder, perms(grantKeys)),
        signedIn(holder, perms([])),
      ]);
      assert.deepEqual(errors, [], grant);
      assert.ok(!seen[0].denied && !seen[0].holding && !seen[0].boundary && !seen[0].scorecard, `${grant} should allow broad page`);
      assert.ok(seen[1].denied && !seen[1].boundary, `revoking ${grant} should deny cleanly`);
      assert.deepEqual(seen[1].calls, [], `no new reads after ${grant} revoked`);
    }
  });

  test(`${key}: account switch allowed -> denied (auth first, profile later) - held, denied, zero incoming reads`, async () => {
    const allowP = perms(page.allowedPerms || []);
    const ownerP = perms([], false, { __all: true });
    const incoming = OM;
    const { seen, errors } = await walk(current[key], [
      signedIn(page.allowedRole, allowP),
      { user: { id: incoming.id }, profile: page.allowedRole, perms: allowP, tableRows: {} },
      { user: { id: incoming.id }, profile: incoming, perms: perms([], true), tableRows: {} },
      signedIn(incoming, perms([])),
      signedIn(OWNER, ownerP),
    ]);
    assert.deepEqual(errors, []);
    assert.ok(seen[1].holding && seen[2].holding);
    assert.deepEqual(seen[1].calls.concat(seen[2].calls, seen[3].calls), []);
    assert.ok(seen[3].denied && !seen[3].boundary);
    assert.ok(!seen[4].denied && !seen[4].holding && !seen[4].boundary);
  });
}

// ─── Positive general-staff requirement (Dr. G's approved QA plan) ───────────
test('officePerf: active approved general staff with broad grant disabled sees assigned-office StaffOfficeScorecard only (no broad report, finance, comp, HR, export, or other-office reads)', async () => {
  const { seen, errors } = await walk(current.officePerf, [
    signedIn(STAFF, perms([], true), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
    signedIn(STAFF, perms([]), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
  ]);
  assert.deepEqual(errors, []);
  assert.ok(seen[0].holding, 'held while permissions load');
  assert.deepEqual(seen[0].calls, [], 'zero reads while held');
  assert.ok(seen[1].scorecard && !seen[1].denied && !seen[1].boundary, 'mounts approved StaffOfficeScorecard');
  assert.deepEqual(seen[1].calls, ['supabase.staff_office_scorecards'], 'queries ONLY verified staff_office_scorecards projection');
  assert.match(seen[1].text, /Brick/);
  assert.match(seen[1].text, /Production goal reached/);
  assert.match(seen[1].text, /94\.2%/);
  assert.match(seen[1].text, /Collections goal reached/);
  assert.match(seen[1].text, /91\.5%/);
  assert.match(seen[1].text, /Completed visits/);
  assert.match(seen[1].text, /New patients/);
  assert.match(seen[1].text, /No-show rate/);
  assert.match(seen[1].text, /Treatment acceptance/);
  assert.doesNotMatch(seen[1].text, /Export|Provider Compensation|Expense Ratio|Eatontown|Barnegat|Staten Island/i);
});

test('officePerf: active approved general staff carrying historical broad Office Performance flags STILL resolves to StaffOfficeScorecard only (zero broad report reads)', async () => {
  for (const historicalFlags of [['performance:office_view'], ['performance.office_performance.view'], ['performance:office_view', 'performance.office_performance.view']]) {
    const { seen, errors } = await walk(current.officePerf, [
      signedIn(STAFF, perms(historicalFlags, true), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
      signedIn(STAFF, perms(historicalFlags), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
    ]);
    assert.deepEqual(errors, [], historicalFlags.join(','));
    assert.ok(seen[0].holding, 'held while loading');
    assert.deepEqual(seen[0].calls, [], 'zero reads while held');
    assert.ok(seen[1].scorecard && !seen[1].denied && !seen[1].boundary, `expected scorecard for ${historicalFlags.join(',')}`);
    assert.deepEqual(seen[1].calls, ['supabase.staff_office_scorecards'], 'no broad OfficePerformanceContent reads even with historical flag');
    assert.doesNotMatch(seen[1].text, /Export|Provider Compensation|Expense Ratio|Eatontown|Barnegat|Staten Island/i);
  }
});

test('officePerf: inactive or unapproved staff are denied with zero reads even when carrying historical broad Office Performance flags', async () => {
  for (const who of [INACTIVE_STAFF, UNAPPROVED_STAFF]) {
    for (const flags of [[], ['performance:office_view', 'performance.office_performance.view']]) {
      const { seen, errors } = await walk(current.officePerf, [
        signedIn(who, perms(flags, true), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
        signedIn(who, perms(flags), { staff_office_scorecards: [SYNTHETIC_SCORECARD_ROW] }),
      ]);
      assert.deepEqual(errors, [], `${who.id}:${flags.join(',')}`);
      assert.ok(seen[1].denied && !seen[1].scorecard && !seen[1].boundary, `${who.id}:${flags.join(',')}`);
      assert.deepEqual(seen.flatMap((s) => s.calls), [], `${who.id}:${flags.join(',')}`);
    }
  }
});

test('officePerf: fails closed when permissionsMap is empty (no Object.keys fail-open bypass)', async () => {
  const { seen, errors } = await walk(current.officePerf, [
    signedIn(OM, perms([], false, {})),
  ]);
  assert.deepEqual(errors, []);
  assert.ok(seen[0].denied && !seen[0].boundary);
  assert.deepEqual(seen[0].calls, []);
});

test('nav reachability: active approved general staff can reach assigned-office Performance via normal click on both My Office Scorecard and Performance -> Office Performance while broad grant is false', () => {
  const { NAV_GROUPS, isNavItemVisible, getVisibleGroup } = navModule;

  const homeGroup = NAV_GROUPS.find((g) => g.id === 'home');
  const perfGroup = NAV_GROUPS.find((g) => g.id === 'performance');
  const scorecardItem = homeGroup.children.find((c) => c.id === 'staff-office-scorecard');
  const officePerfItem = perfGroup.children.find((c) => c.id === 'office-performance');

  const noBroadGrant = () => false;
  const withBroadGrant = (k) => k === 'performance:office_view';

  // Active approved general staff with broad grant FALSE reaches BOTH via normal nav click
  assert.equal(isNavItemVisible(scorecardItem, STAFF, noBroadGrant), true);
  assert.equal(isNavItemVisible(officePerfItem, STAFF, noBroadGrant), true);
  const visiblePerfForStaff = getVisibleGroup(perfGroup, STAFF, noBroadGrant);
  assert.ok(visiblePerfForStaff?.children?.some((c) => c.route === '/office-performance'));

  // Inactive / unapproved staff CANNOT see Office Performance even with historical broad grant
  assert.equal(isNavItemVisible(officePerfItem, INACTIVE_STAFF, withBroadGrant), false);
  assert.equal(isNavItemVisible(officePerfItem, UNAPPROVED_STAFF, withBroadGrant), false);

  // Specially entitled non-staff keep existing nav behavior unchanged
  assert.equal(isNavItemVisible(officePerfItem, OM, noBroadGrant), false);
  assert.equal(isNavItemVisible(officePerfItem, OM, withBroadGrant), true);
  assert.equal(isNavItemVisible(officePerfItem, RM, withBroadGrant), true);
  assert.equal(isNavItemVisible(officePerfItem, OWNER, noBroadGrant), true);

  // Dedicated /my-office-scorecard route remains intact
  const routes = read('Routes.jsx');
  assert.match(routes, /path="\/my-office-scorecard"\s+element=\{<StaffOfficeScorecard\s*\/>\}/);
});

test('kpis: page grant without tab grants still enforces per-tab AccessDenied inside KpisDashboardContent', async () => {
  const { seen, errors } = await walk(current.kpis, [
    signedIn(OM, perms(['performance.kpis.view'])),
  ]);
  assert.deepEqual(errors, []);
  assert.ok(!seen[0].boundary);
  assert.match(seen[0].text, /No KPI tabs are enabled for your role/);
});

// ─── Real-hook #17 integration verification ──────────────────────────────────
if (integratedHook) {
  for (const [key, mod] of Object.entries(bundledReal17)) {
    test(`real #17 hook + ${key}: zero stale-permission reads on demotion, atomic switch, two-step switch, and granted->denied`, async () => {
      const { React, createRoot, act } = mod;
      let resolvers = [];
      let widgetReads = [];
      let scorecardReads = [];
      globalThis.__real17Supa = {
        from(table) {
          if (table === 'staff_office_scorecards') {
            scorecardReads.push('supabase.staff_office_scorecards');
            return {
              select() { return this; },
              order() { return Promise.resolve({ data: [SYNTHETIC_SCORECARD_ROW], error: null }); },
            };
          }
          if (!['insurance_daily_reviewers', 'role_permissions', 'purchasing_record_admins', 'staff_workflow_grants', 'named_payroll_permissions'].includes(table)) {
            widgetReads.push(`supabase.${table}`);
          }
          return {
            select() { return this; },
            eq() { return this; },
            maybeSingle() { return Promise.resolve({ data: null, error: null }); },
            then(resolve, reject) {
              if (table === 'role_permissions') {
                return new Promise((res) => { resolvers.push(res); }).then(resolve, reject);
              }
              return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            },
          };
        },
      };

      const flush = async (rows = []) => {
        for (let i = 0; i < 4; i += 1) {
          while (resolvers.length) {
            const r = resolvers.shift();
            await act(async () => { r({ data: rows, error: null }); });
          }
          await act(async () => { await Promise.resolve(); });
        }
      };

      const c = document.createElement('div');
      document.body.appendChild(c);
      const root = createRoot(c);
      const renderAs = async (user, profile) => {
        globalThis.__gate = { user, profile, calls: [] };
        await act(async () => { root.render(React.createElement(mod.default)); });
        await act(async () => { await Promise.resolve(); });
        return {
          calls: [...globalThis.__gate.calls, ...widgetReads],
          scorecardReads: [...scorecardReads],
          holding: /Checking access/.test(c.textContent),
          denied: Boolean(c.querySelector('#denied')),
          scorecard: /My Office Scorecard/.test(c.textContent),
        };
      };

      try {
        // 1. super_admin loads
        await renderAs({ id: OWNER.id }, OWNER);
        await flush();

        // 2. Same-account demotion super_admin -> office_manager (no grants)
        widgetReads = []; scorecardReads = [];
        const demoteHold = await renderAs({ id: OWNER.id }, { ...OWNER, role: 'office_manager' });
        assert.ok(demoteHold.holding, 'demotion must hold synchronously via #17');
        assert.deepEqual(demoteHold.calls, [], 'zero leaked reads on demotion');
        await flush([]);
        assert.ok(Boolean(c.querySelector('#denied')), 'denied after #17 resolves');

        // 3. Re-load as super_admin, then atomic switch -> office_manager
        await renderAs({ id: OWNER.id }, OWNER);
        await flush();
        widgetReads = []; scorecardReads = [];
        const atomicHold = await renderAs({ id: OM.id }, OM);
        assert.ok(atomicHold.holding, 'atomic switch must hold synchronously via #17');
        assert.deepEqual(atomicHold.calls, [], 'zero leaked reads on atomic switch');
        await flush([]);
        assert.ok(Boolean(c.querySelector('#denied')));

        // 4. Re-load as super_admin, then two-step switch (user first, profile second)
        await renderAs({ id: OWNER.id }, OWNER);
        await flush();
        widgetReads = []; scorecardReads = [];
        const step1 = await renderAs({ id: OM.id }, OWNER);
        assert.ok(step1.holding);
        assert.deepEqual(step1.calls, []);
        const step2 = await renderAs({ id: OM.id }, OM);
        assert.ok(step2.holding, 'two-step profile catch-up must stay held until #17 resolves');
        assert.deepEqual(step2.calls, [], 'zero leaked reads on two-step switch');
        await flush([]);
        assert.ok(Boolean(c.querySelector('#denied')));

        // 5. If officePerf: super_admin -> active approved staff (with broad grant
        //    disabled AND with historical broad flag enabled) holds synchronously
        //    via #17, then mounts StaffOfficeScorecard ONLY (zero broad reads).
        //    Inactive staff with historical broad flag stays denied with zero reads.
        if (real17Pages[key].staffScorecardFallback) {
          for (const staffRows of [[], [{ permission: 'performance:office_view', enabled: true }]]) {
            await renderAs({ id: OWNER.id }, OWNER);
            await flush();
            widgetReads = []; scorecardReads = [];
            const staffHold = await renderAs({ id: STAFF.id }, STAFF);
            assert.ok(staffHold.holding, 'super_admin -> staff must hold synchronously via #17');
            assert.deepEqual(staffHold.calls, [], 'zero leaked broad reads on switch to staff');
            assert.deepEqual(staffHold.scorecardReads, [], 'zero scorecard reads while held');
            await flush(staffRows);
            assert.ok(/My Office Scorecard/.test(c.textContent) && /Brick/.test(c.textContent), 'renders assigned scorecard after #17 resolves');
            assert.deepEqual(widgetReads, [], 'zero broad report reads for staff');
            assert.deepEqual(scorecardReads, ['supabase.staff_office_scorecards']);
          }
          await renderAs({ id: OWNER.id }, OWNER);
          await flush();
          widgetReads = []; scorecardReads = [];
          const inactiveHold = await renderAs({ id: INACTIVE_STAFF.id }, INACTIVE_STAFF);
          assert.ok(inactiveHold.holding);
          assert.deepEqual(inactiveHold.calls, []);
          await flush([{ permission: 'performance:office_view', enabled: true }]);
          assert.ok(Boolean(c.querySelector('#denied')) && !/My Office Scorecard/.test(c.textContent));
          assert.deepEqual(widgetReads, []);
          assert.deepEqual(scorecardReads, []);
        }

        // 6. Granted office_manager -> non-granted office_manager switch
        const grantRows = [{ permission: real17Pages[key].grants[0], enabled: true }];
        if (real17Pages[key].extraTabGrant) {
          grantRows.push({ permission: real17Pages[key].extraTabGrant, enabled: true });
        }
        await renderAs({ id: 'u-om-g' }, { id: 'u-om-g', role: 'office_manager', is_active: true, is_approved: true });
        await flush(grantRows);
        assert.ok(!c.querySelector('#denied') && !/Checking access/.test(c.textContent), 'granted office_manager allowed');

        widgetReads = []; scorecardReads = [];
        const g2dHold = await renderAs({ id: 'u-om-d' }, { id: 'u-om-d', role: 'office_manager', is_active: true, is_approved: true });
        assert.ok(g2dHold.holding, 'granted->denied switch must hold synchronously via #17');
        assert.deepEqual(g2dHold.calls, [], 'zero leaked reads on granted->denied switch');
        await flush([]);
        assert.ok(Boolean(c.querySelector('#denied')));
      } finally {
        resolvers.splice(0).forEach((r) => r({ data: [], error: null }));
        await act(async () => root.unmount());
        c.remove();
      }
    });
  }
}
