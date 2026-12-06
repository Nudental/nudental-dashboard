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
const period = {startYear: 2181, startMonth: 2, endYear: 2181, endMonth: 2, year: 2181, month: 2, officeIds: [office]};

const STUBS = {
  ascendApi: 'export const ascendApi = globalThis.__api;',
  supabase: `const q = {select: () => q, eq: () => q, in: () => Promise.resolve({data: []}), order: () => q, limit: () => q,
    then: (r) => Promise.resolve({data: []}).then(r)};
    export const supabase = {from: () => q};`,
  dashboardEnvironment: "export const DASHBOARD_API_ORIGIN = 'https://invalid.test';",
  offices: `export const LOCATION_ID_MAP = {'${office}': '${location}'};
    export const OFFICE_MAP = {'${office}': {name: 'Synthetic'}};
    export const resolveOfficeName = () => 'Synthetic';`,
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
  const fn = new Function('module', 'exports', 'require', 'globalThis', 'window', 'document', 'MessageChannel', bundled);
  fn(module, module.exports, (id) => { throw new Error('No external require: ' + id); }, g, g, g.document, TrackedMessageChannel);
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
