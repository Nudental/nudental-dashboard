// Independent regression tests: the Operations office heatmap (OfficesTab) and
// scorecard (ScorecardsTab) must keep unavailable/missing/malformed production
// and collections apart from a true zero. Synthetic data only; every external
// import is stubbed and network access throws.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require(path.join(process.env.NDASH_PARSER_ROOT, 'node_modules/esbuild'));
const nodeModules = path.join(process.env.NDASH_PARSER_ROOT, 'node_modules');
const {JSDOM} = require(path.join(process.env.PW_TEST_NODE_MODULES || nodeModules, 'node_modules', 'jsdom'));
const src = path.resolve(__dirname, '../recovered-frontend/src');

const office = '00000000-0000-4000-8000-000000000001';
const location = '101';
const officeB = '00000000-0000-4000-8000-000000000002';
const locationB = '102';
const period = {startYear: 2181, startMonth: 2, endYear: 2181, endMonth: 2, year: 2181, month: 2, officeIds: [office]};

const STUBS = {
  ascendApi: 'export const ascendApi = globalThis.__api;',
  supabase: `const q = {select: () => q, eq: () => q, in: () => Promise.resolve({data: []}), order: () => q, limit: () => q,
    then: (r) => Promise.resolve({data: []}).then(r)};
    export const supabase = {from: () => q};`,
  dashboardEnvironment: "export const DASHBOARD_API_ORIGIN = 'https://invalid.test';",
  offices: `export const LOCATION_ID_MAP = {'${office}': '${location}', '${officeB}': '${locationB}'};
    export const OFFICE_MAP = {'${office}': {name: 'Synthetic', color: '#000'}, '${officeB}': {name: 'Synthetic B', color: '#111'}};
    export const resolveOfficeName = (id) => (id === '${officeB}' || id === 'Synthetic B' ? 'Synthetic B' : 'Synthetic');`,
  dashboardFetch: "export const dashboardFetch = () => { throw new Error('External access denied'); };",
  AppIcon: 'export default function Icon() { return null; }',
};

let bundled;
const ports = [];
const windows = [];
class TrackedMessageChannel extends MessageChannel {
  constructor() { super(); ports.push(this.port1, this.port2); }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.before(async () => { bundled = await bundle(); });
test.after(() => {
  for (const port of ports) port.close();
  for (const w of windows) w.close();
});
async function bundle() {
  const entry = `
    export * as ops from './services/operationsService';
    export { default as OfficesTab } from './pages/operations/components/OfficesTab';
    export { default as ScorecardsTab } from './pages/operations/components/ScorecardsTab';
    export { default as PerformanceTab } from './pages/operations/components/PerformanceTab';
    export * as React from 'react';
    export { createRoot } from 'react-dom/client';
    export { act } from 'react';`;
  const result = await esbuild.build({
    stdin: {contents: entry, resolveDir: src, loader: 'js'},
    bundle: true, write: false, format: 'cjs', platform: 'browser', jsx: 'automatic',
    loader: {'.js': 'jsx'}, nodePaths: [nodeModules], logLevel: 'silent',
    define: {'process.env.NODE_ENV': '"development"'},
    plugins: [{name: 'stubs', setup(b) {
      b.onResolve({filter: /.*/}, (args) => {
        const base = args.path.split('/').pop();
        if (args.path.startsWith('.') && Object.hasOwn(STUBS, base)) return {path: base, namespace: 'stub'};
        return undefined;
      });
      b.onLoad({filter: /.*/, namespace: 'stub'}, (args) => ({contents: STUBS[args.path], loader: 'jsx'}));
    }}],
  });
  return result.outputFiles[0].text;
}

function load(api) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {url: 'https://invalid.test/operations'});
  const g = dom.window;
  g.__api = api;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  g.console = {warn() {}, error() {}, log() {}, info() {}};
  const module = {exports: {}};
  windows.push(g);
  class ResizeObserver { observe() {} unobserve() {} disconnect() {} }
  const fn = new Function('module', 'exports', 'require', 'globalThis', 'window', 'document', 'MessageChannel', 'ResizeObserver', 'navigator', bundled);
  fn(module, module.exports, (id) => { throw new Error('No external require: ' + id); }, g, g, g.document, TrackedMessageChannel, ResizeObserver, g.navigator);
  return {...module.exports, window: g};
}

function api({prod, coll}) {
  const settle = (v) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  return {
    getProduction: async (s, e, id) => { assert.equal(id, location); return settle(prod); },
    getCollections: async (s, e, id) => { assert.equal(id, location); return settle(coll); },
    getPatients: async () => ({newPatients: 4}),
    getProviderPerformance: async () => ({}),
  };
}

// Each case: production report, collections report, expected gross/net/coll.
const CASES = [
  ['populated', {grossProduction: 100, netProduction: 80}, {totalCollections: 50}, [100, 80, 50]],
  ['populated decimal strings', {grossProduction: '100.25', netProduction: '80.5'}, {totalCollections: '50.75'}, [100.25, 80.5, 50.75]],
  ['true zero', {grossProduction: 0, netProduction: 0}, {totalCollections: 0}, [0, 0, 0]],
  ['true zero as string', {grossProduction: '0', netProduction: '0.00'}, {totalCollections: '0'}, [0, 0, 0]],
  ['missing fields', {}, {}, [null, null, null]],
  ['null fields', {grossProduction: null, netProduction: null}, {totalCollections: null}, [null, null, null]],
  ['zero-filled unavailable', {grossProduction: 0, netProduction: 0, source: 'unavailable'}, {totalCollections: 0, source: 'unavailable'}, [null, null, null]],
  ['populated but marked unavailable', {grossProduction: 100, netProduction: 80, source: 'unavailable'}, {totalCollections: 50, source: 'unavailable'}, [null, null, null]],
  ['error responses', {grossProduction: 0, netProduction: 0, error: 'Missing source'}, {totalCollections: 0, error: 'Missing source'}, [null, null, null]],
  ['malformed values', {grossProduction: '5abc', netProduction: [80]}, {totalCollections: true}, [null, null, null]],
  ['blank and non-finite', {grossProduction: '', netProduction: 'Infinity'}, {totalCollections: ' '}, [null, null, null]],
  ['rejected requests', new Error('timeout'), new Error('timeout'), [null, null, null]],
  ['null bodies', null, null, [null, null, null]],
  ['production unavailable, collections zero', {grossProduction: 0, netProduction: 0, source: 'unavailable'}, {totalCollections: 0}, [null, null, 0]],
  ['production zero, collections unavailable', {grossProduction: 0, netProduction: 0}, {totalCollections: 0, source: 'unavailable'}, [0, 0, null]],
];

test('Heatmap service keeps unavailable, missing and malformed amounts null and a true zero as 0', async () => {
  for (const [name, prod, coll, [gross, net, total]] of CASES) {
    const {ops} = load(api({prod, coll}));
    const [row] = await ops.fetchOfficesHeatmap(period);
    assert.deepEqual([row.grossProduction, row.netProduction, row.totalCollections], [gross, net, total], name);
    assert.equal(row.newPatients, 4, name + ': patients unaffected');
  }
});

test('Scorecard service keeps unavailable, missing and malformed amounts null and a true zero as 0', async () => {
  for (const [name, prod, coll, [gross, net, total]] of CASES) {
    const {ops} = load(api({prod, coll}));
    const [row] = await ops.fetchScorecardData(period);
    assert.deepEqual([row.ucr_fee, row.net_production, row.collections.actual], [gross, net, total], name);
    assert.equal(row.production.actual, net, name);
    if (total === null) {
      assert.equal(row.collections.badge, null, name + ': no badge for unavailable collections');
      assert.equal(row.collection_rate.actual, null, name + ': no collection rate');
    }
    if (net === null) {
      assert.equal(row.production.badge, null, name + ': no badge for unavailable production');
      assert.equal(row.collection_rate.actual, null, name + ': no collection rate');
    }
  }
});

test('Scorecard collection rate is computed only from available values', async () => {
  const {ops} = load(api({prod: {grossProduction: 100, netProduction: 80}, coll: {totalCollections: 40}}));
  const [row] = await ops.fetchScorecardData(period);
  assert.equal(row.collection_rate.actual, 50);
  const {ops: zero} = load(api({prod: {grossProduction: 100, netProduction: 80}, coll: {totalCollections: 0}}));
  const [z] = await zero.fetchScorecardData(period);
  assert.equal(z.collection_rate.actual, 0, 'a true zero collection is a real 0% rate');
});

async function render(window, element) {
  const {React, createRoot, act} = window.__mod;
  const root = createRoot(window.document.getElementById('root'));
  await act(async () => { root.render(React.createElement(element.type, element.props)); });
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => window.setTimeout(r, 0)); });
  return root;
}

function cellTexts(window, label) {
  const row = Array.from(window.document.querySelectorAll('tbody tr'))
    .find((tr) => tr.textContent.includes('Synthetic') && !tr.textContent.includes('Total') && !tr.textContent.includes('Weighted'));
  assert.ok(row, label + ': office row rendered');
  return Array.from(row.querySelectorAll('td')).map((td) => td.textContent.trim());
}

const SCREEN = [
  ['zero-filled unavailable', {grossProduction: 0, netProduction: 0, source: 'unavailable'}, {totalCollections: 0, source: 'unavailable'}, false],
  ['missing fields', {}, {}, false],
  ['true zero', {grossProduction: 0, netProduction: 0}, {totalCollections: 0}, true],
];

test('Offices heatmap screen shows a dash for unavailable amounts and $0 for a true zero', async () => {
  for (const [name, prod, coll, zero] of SCREEN) {
    const mod = load(api({prod, coll}));
    mod.window.__mod = mod;
    const {React, OfficesTab} = mod;
    const root = await render(mod.window, React.createElement(OfficesTab, {dateRange: period, officeIds: [office], offices: [{id: office, name: 'Synthetic'}]}));
    const cells = cellTexts(mod.window, name);
    const headers = Array.from(mod.window.document.querySelectorAll('thead th')).map((th) => th.textContent.trim());
    for (const label of ['UCR / Gross Fee', 'Net Production', 'Collections']) {
      const idx = headers.findIndex((h) => h.startsWith(label));
      assert.ok(idx >= 0, name + ': column ' + label);
      assert.equal(cells[idx], zero ? '$0' : '—', `${name}: ${label}`);
    }
    await mod.act(async () => root.unmount());
  }
});

test('Scorecard screen shows a dash for unavailable production/collections and $0 for a true zero', async () => {
  for (const [name, prod, coll, zero] of SCREEN) {
    const mod = load(api({prod, coll}));
    mod.window.__mod = mod;
    const {React, ScorecardsTab} = mod;
    const root = await render(mod.window, React.createElement(ScorecardsTab, {dateRange: period, officeIds: [office], offices: [{id: office, name: 'Synthetic'}], lastAvailablePeriod: null}));
    const text = mod.window.document.body.textContent;
    const metric = (label) => {
      const row = Array.from(mod.window.document.querySelectorAll('div'))
        .find((d) => d.children.length === 2 && d.children[0].textContent === label);
      assert.ok(row, `${name}: metric ${label} rendered (${text.slice(0, 120)})`);
      return row.children[1].querySelector('.font-semibold').textContent.trim();
    };
    assert.equal(metric('Net Production'), zero ? '$0' : '—', name + ': net production');
    assert.equal(metric('Collections'), zero ? '$0' : '—', name + ': collections');
    await mod.act(async () => root.unmount());
  }
});

test('Production details keeps office net production null when unavailable and 0 when truly zero', async () => {
  for (const [prod, expected] of [
    [{netProduction: 80}, 80], [{netProduction: 0}, 0], [{}, null],
    [{netProduction: 0, source: 'unavailable'}, null], [{netProduction: 0, error: 'Missing source'}, null],
    [{netProduction: '80oops'}, null], [new Error('timeout'), null],
  ]) {
    const {ops} = load(api({prod, coll: {}}));
    const [row] = await ops.fetchProductionDetails(period);
    assert.equal(row.office_net_production, expected, JSON.stringify(prod));
  }
});


// ── Cross-office aggregates (Dr.G follow-up) ────────────────────────────────

test('completeTotal reports a total only when every expected office reported', async () => {
  const {ops} = load(api({prod: {}, coll: {}}));
  const t = (values, expected) => { const r = ops.completeTotal(values, expected); return [r.value, r.covered, r.expected, r.complete]; };
  assert.deepEqual(t([1, 2], 2), [3, 2, 2, true]);
  assert.deepEqual(t([0, 0], 2), [0, 2, 2, true]);
  assert.deepEqual(t([0, 5], 2), [5, 2, 2, true]);
  assert.deepEqual(t([1, null], 2), [null, 1, 2, false]);
  assert.deepEqual(t([null, null], 2), [null, 0, 2, false]);
  assert.deepEqual(t([1], 2), [null, 1, 2, false], 'an office absent from the list is missing');
  assert.deepEqual(t([1, NaN], 2), [null, 1, 2, false]);
  assert.deepEqual(t([1, '2'], 2), [null, 1, 2, false], 'only numbers count');
  assert.deepEqual(t([], 0), [null, 0, 0, false]);
  assert.equal(ops.fmtCoverage({covered: 1, expected: 2}), 'Incomplete: 1 of 2 offices');
});

// Two synthetic offices; prior-year (2180) responses differ from current (2181).
function twoOfficeApi(current, prior = current) {
  const pick = (start, loc) => (start.startsWith('2180') ? prior : current)[loc];
  const settle = (v) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  return {
    getProduction: async (s, e, loc) => settle(pick(s, loc)?.prod),
    getCollections: async (s, e, loc) => settle(pick(s, loc)?.coll),
    getPatients: async (s, e, loc) => settle(pick(s, loc)?.pat),
    getProviderPerformance: async () => ({}),
  };
}
const full = (gross, adj, net, coll, np, ap) => ({
  prod: {grossProduction: gross, adjustments: adj, netProduction: net},
  coll: {totalCollections: coll},
  pat: {newPatients: np, activePatients: ap},
});
const A = full(200, -40, 160, 120, 4, 30);
const B = full(100, -20, 80, 40, 2, 10);
const ZERO = full(0, 0, 0, 0, 0, 0);
const UNAVAILABLE = {
  prod: {grossProduction: 0, adjustments: 0, netProduction: 0, source: 'unavailable'},
  coll: {totalCollections: 0, source: 'unavailable'},
  pat: {newPatients: 0, activePatients: 0, source: 'unavailable'},
};
const MISSING = {prod: {}, coll: {}, pat: {}};
const PARTIAL = {...B, coll: {}, pat: {newPatients: 2}}; // collections + active patients missing
const FAILED = {prod: new Error('timeout'), coll: new Error('timeout'), pat: new Error('timeout')};

const two = {startYear: 2181, startMonth: 2, endYear: 2181, endMonth: 2, officeIds: [office, officeB]};
const INC = 'Incomplete: 1 of 2 offices';
const NONE = 'Incomplete: 0 of 2 offices';

// Expected Total row text by column, then Weighted Avg row text.
const AGG_CASES = [
  ['populated', {[location]: A, [locationB]: B},
    {'UCR / Gross Fee': '$300', 'Prod. Adjustments': '-$60', 'Net Production': '$240', 'Collections': '$160', 'Unique Patients': '40', 'New Patients': '6'},
    {'UCR / Gross Fee': '$150', 'Adj %': '20.0%', 'Net Production': '$120', 'Collections': '$80', 'Collection %': '66.7%', 'New Patients': '3'}],
  ['all true zero', {[location]: ZERO, [locationB]: ZERO},
    {'UCR / Gross Fee': '$0', 'Prod. Adjustments': '$0', 'Net Production': '$0', 'Collections': '$0', 'Unique Patients': '0', 'New Patients': '0'},
    {'UCR / Gross Fee': '$0', 'Adj %': '—', 'Net Production': '$0', 'Collection %': '—', 'New Patients': '0'}],
  ['mixed zero and populated', {[location]: ZERO, [locationB]: B},
    {'UCR / Gross Fee': '$100', 'Prod. Adjustments': '-$20', 'Net Production': '$80', 'Collections': '$40', 'Unique Patients': '10', 'New Patients': '2'},
    {'UCR / Gross Fee': '$50', 'Adj %': '20.0%', 'Net Production': '$40', 'Collection %': '50.0%', 'New Patients': '1'}],
  ['one office partially missing', {[location]: A, [locationB]: PARTIAL},
    {'UCR / Gross Fee': '$300', 'Prod. Adjustments': '-$60', 'Net Production': '$240', 'Collections': INC, 'Unique Patients': INC, 'New Patients': '6'},
    {'UCR / Gross Fee': '$150', 'Adj %': '20.0%', 'Collections': INC, 'Collection %': INC, 'Unique Patients': INC}],
  ['one office unavailable', {[location]: A, [locationB]: UNAVAILABLE},
    {'UCR / Gross Fee': INC, 'Prod. Adjustments': INC, 'Net Production': INC, 'Collections': INC, 'Unique Patients': INC, 'New Patients': INC},
    {'UCR / Gross Fee': INC, 'Adj %': INC, 'Net Production': INC, 'Collection %': INC, 'New Patients': INC}],
  ['one office missing everything', {[location]: A, [locationB]: MISSING},
    {'UCR / Gross Fee': INC, 'Net Production': INC, 'Collections': INC, 'New Patients': INC},
    {'Adj %': INC, 'Collection %': INC}],
  ['one office request failed', {[location]: A, [locationB]: FAILED},
    {'UCR / Gross Fee': INC, 'Net Production': INC, 'Collections': INC, 'New Patients': INC},
    {'Adj %': INC, 'Collection %': INC}],
  ['both offices unavailable', {[location]: UNAVAILABLE, [locationB]: MISSING},
    {'UCR / Gross Fee': NONE, 'Net Production': NONE, 'Collections': NONE, 'New Patients': NONE},
    {'Adj %': NONE, 'Collection %': NONE}],
  ['mixed unavailable production, zero collections', {[location]: A, [locationB]: {...ZERO, prod: UNAVAILABLE.prod}},
    {'UCR / Gross Fee': INC, 'Net Production': INC, 'Collections': '$120', 'New Patients': '4'},
    {'Collection %': INC, 'Adj %': INC, 'Collections': '$60'}],
];

function aggregateRows(window) {
  const headers = Array.from(window.document.querySelectorAll('thead th')).map((th) => th.textContent.trim());
  const read = (kind) => {
    const cells = Array.from(window.document.querySelectorAll(`td[data-aggregate="${kind}"]`));
    if (!cells.length) return null;
    const out = {};
    cells.forEach((td, i) => { out[headers[i + 1]] = td.textContent.trim(); });
    return out;
  };
  return {total: read('total'), avg: read('weighted-avg')};
}

async function click(mod, label) {
  const btn = Array.from(mod.window.document.querySelectorAll('button')).find((b) => b.textContent.trim() === label);
  assert.ok(btn, 'button ' + label);
  await mod.act(async () => { btn.dispatchEvent(new mod.window.MouseEvent('click', {bubbles: true})); });
}

test('Offices heatmap Total and Weighted Avg withhold incomplete aggregates and keep office values', async () => {
  for (const [name, data, total, avg] of AGG_CASES) {
    const mod = load(twoOfficeApi(data));
    mod.window.__mod = mod;
    const root = await render(mod.window, mod.React.createElement(mod.OfficesTab, {dateRange: two, officeIds: [office, officeB], offices: [{id: office, name: 'Synthetic'}, {id: officeB, name: 'Synthetic B'}]}));
    const agg = aggregateRows(mod.window);
    for (const [col, text] of Object.entries(total)) assert.equal(agg.total[col], text, `${name}: Total ${col}`);
    for (const [col, text] of Object.entries(avg)) assert.equal(agg.avg[col], text, `${name}: Weighted Avg ${col}`);
    for (const col of ['Adj %', 'Collection %']) assert.equal(agg.total[col], '—', `${name}: Total ${col} not summed`);
    // The working office's own values stay visible.
    const rowA = Array.from(mod.window.document.querySelectorAll('tbody tr')).find((tr) => tr.children[0]?.textContent.trim() === 'Synthetic');
    assert.ok(rowA, name + ': office A row');
    if (data[location] === A) assert.match(rowA.textContent, /\$160/, name + ': office A net production visible');
    const incompleteCells = mod.window.document.querySelectorAll('td[data-complete="false"]').length;
    const expectsIncomplete = [...Object.values(total), ...Object.values(avg)].some((t) => t.startsWith('Incomplete'));
    assert.equal(incompleteCells > 0, expectsIncomplete, name + ': incomplete cells flagged');
    await mod.act(async () => root.unmount());
  }
});

test('Offices heatmap Last Year and Diff aggregates use the rows on screen and the same rule', async () => {
  const mod = load(twoOfficeApi({[location]: A, [locationB]: B}, {[location]: B, [locationB]: UNAVAILABLE}));
  mod.window.__mod = mod;
  const root = await render(mod.window, mod.React.createElement(mod.OfficesTab, {dateRange: two, officeIds: [office, officeB], offices: [{id: office, name: 'Synthetic'}, {id: officeB, name: 'Synthetic B'}]}));
  assert.equal(aggregateRows(mod.window).total['Net Production'], '$240');
  await click(mod, 'Last Year');
  let agg = aggregateRows(mod.window);
  assert.equal(agg.total['Net Production'], INC, 'last year total withheld');
  assert.equal(agg.avg['Net Production'], INC, 'last year average is last year, not current');
  assert.equal(agg.avg['Collection %'], INC);
  await click(mod, 'Diff Last Year');
  agg = aggregateRows(mod.window);
  assert.equal(agg.total['Net Production'], INC, 'diff total withheld when an office has no prior value');
  assert.equal(agg.avg, null, 'no weighted average on diff');
  await mod.act(async () => root.unmount());

  const ok = load(twoOfficeApi({[location]: A, [locationB]: B}, {[location]: B, [locationB]: ZERO}));
  ok.window.__mod = ok;
  const root2 = await render(ok.window, ok.React.createElement(ok.OfficesTab, {dateRange: two, officeIds: [office, officeB], offices: [{id: office, name: 'Synthetic'}, {id: officeB, name: 'Synthetic B'}]}));
  await click(ok, 'Last Year');
  assert.equal(aggregateRows(ok.window).avg['Net Production'], '$40', 'last year mean of 80 and 0');
  await click(ok, 'Diff Last Year');
  assert.equal(aggregateRows(ok.window).total['Net Production'], '+$160', 'complete diff total');
  await ok.act(async () => root2.unmount());
});

test('Heatmap service keeps a failed office as an unavailable row', async () => {
  const {ops} = load(twoOfficeApi({[location]: A, [locationB]: B}));
  const rows = await ops.fetchOfficesHeatmap(two);
  assert.deepEqual(rows.map((r) => r.office_id), [office, officeB]);
  const unavailable = load(twoOfficeApi({[location]: A, [locationB]: UNAVAILABLE}));
  const [, b] = await unavailable.ops.fetchOfficesHeatmap(two);
  assert.deepEqual([b.newPatients, b.activePatients, b.uniquePatients], [null, null, null], 'unavailable patient counts are not 0');
});

function goalCards(window) {
  const out = {};
  for (const title of ['Production', 'Collections', 'New Patients', 'Active Patients']) {
    const card = Array.from(window.document.querySelectorAll('div.bg-card'))
      .find((d) => d.firstElementChild?.textContent === title && d.textContent.includes('Goal:'));
    assert.ok(card, 'goal card ' + title);
    out[title] = card.querySelector('span').textContent.trim();
  }
  return out;
}

const PERF_CASES = [
  ['populated', {[location]: A, [locationB]: B}, {Production: '$240', Collections: '$160', 'New Patients': '6', 'Active Patients': '40'}, false],
  ['all true zero', {[location]: ZERO, [locationB]: ZERO}, {Production: '$0', Collections: '$0', 'New Patients': '0', 'Active Patients': '0'}, false],
  ['mixed zero and populated', {[location]: ZERO, [locationB]: B}, {Production: '$80', Collections: '$40', 'New Patients': '2', 'Active Patients': '10'}, false],
  ['one office partially missing', {[location]: A, [locationB]: PARTIAL}, {Production: '$240', Collections: INC, 'New Patients': '6', 'Active Patients': INC}, true],
  ['one office unavailable', {[location]: A, [locationB]: UNAVAILABLE}, {Production: INC, Collections: INC, 'New Patients': INC, 'Active Patients': INC}, true],
  ['one office malformed', {[location]: A, [locationB]: {prod: {netProduction: '80oops'}, coll: {totalCollections: [40]}, pat: {newPatients: true, activePatients: ''}}}, {Production: INC, Collections: INC, 'New Patients': INC, 'Active Patients': INC}, true],
  ['one office request failed', {[location]: A, [locationB]: FAILED}, {Production: INC, Collections: INC, 'New Patients': INC, 'Active Patients': INC}, true],
  ['both offices missing', {[location]: MISSING, [locationB]: UNAVAILABLE}, {Production: NONE, Collections: NONE, 'New Patients': NONE, 'Active Patients': NONE}, true],
];

test('Performance goal cards show a total only when every selected office reported it', async () => {
  for (const [name, data, expected, partial] of PERF_CASES) {
    const mod = load(twoOfficeApi(data));
    mod.window.__mod = mod;
    const root = await render(mod.window, mod.React.createElement(mod.PerformanceTab, {dateRange: two, officeIds: [office, officeB], offices: [{id: office, name: 'Synthetic'}, {id: officeB, name: 'Synthetic B'}]}));
    assert.deepEqual(goalCards(mod.window), expected, name);
    const banner = mod.window.document.body.textContent.includes('Partial data:');
    assert.equal(banner, partial, name + ': partial-data banner');
    if (partial) assert.match(mod.window.document.body.textContent, /Partial data: Synthetic B did not report every measure|Partial data: Synthetic, Synthetic B did not report/, name);
    // Office A's own values remain visible in the office table.
    if (data[location] === A) {
      const rowA = Array.from(mod.window.document.querySelectorAll('tbody tr')).find((tr) => tr.children[0]?.textContent.trim() === 'Synthetic');
      assert.ok(rowA, name + ': office table row for Synthetic');
      assert.match(rowA.textContent, /\$160.*\$120/, name + ': office A values visible');
    }
    await mod.act(async () => root.unmount());
  }
});

test('Performance trend reads strict amounts and signed adjustments', async () => {
  const calls = [];
  for (const [prod, coll] of [
    [{grossProduction: 0, netProduction: 0, adjustments: 0, source: 'unavailable'}, {totalCollections: 0, source: 'unavailable'}],
    [{grossProduction: '5abc', netProduction: [80], totalProductionAdjustments: '-3'}, {totalCollections: true}],
  ]) {
    const mod = load({
      getProduction: async (s) => { calls.push(s); return prod; },
      getCollections: async () => coll,
      getPatients: async () => ({}),
      getProviderPerformance: async () => ({}),
    });
    mod.window.__mod = mod;
    // The trend is internal state; verify via the shared strict readers it now uses.
    assert.equal(mod.ops.reportAmount(prod, 'netProduction'), null);
    assert.equal(mod.ops.reportAmount(prod, 'grossProduction'), null);
    assert.equal(mod.ops.reportAmount(coll, 'totalCollections'), null);
    const root = await render(mod.window, mod.React.createElement(mod.PerformanceTab, {dateRange: two, officeIds: [office], offices: [{id: office, name: 'Synthetic'}]}));
    assert.ok(mod.window.document.body.textContent.includes('Collection Rate Trend'), 'trend rendered');
    await mod.act(async () => root.unmount());
  }
  assert.equal(load(api({prod: {}, coll: {}})).ops.productionAdjustment({totalProductionAdjustments: '-3'}), -3);
  assert.ok(calls.length > 12, 'trend requested 12 months');
});
