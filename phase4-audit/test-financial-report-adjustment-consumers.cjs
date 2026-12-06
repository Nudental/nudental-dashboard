const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require(path.join(process.env.NDASH_PARSER_ROOT, 'node_modules/esbuild'));
const services = path.resolve(__dirname, '../recovered-frontend/src/services');
const office = '00000000-0000-4000-8000-000000000001';
const location = '101';

function fixture() {
  const api = {
    getProduction: async () => ({netProduction: 80, grossProduction: 100}),
    getCollections: async () => ({totalCollections: 50}),
    getPatients: async () => ({}),
    getProviderPerformance: async () => ({}),
  };
  const goals = {select: () => goals, eq: () => goals, in: () => ({data: []})};
  const modules = {
    './ascendApi': {ascendApi: api},
    '../lib/supabase': {supabase: {from: () => goals}},
    '../config/dashboardEnvironment': {DASHBOARD_API_ORIGIN: 'https://invalid.test'},
    '../constants/offices': {LOCATION_ID_MAP: {[office]: location}, OFFICE_MAP: {[office]: {name: 'Synthetic'}}},
    '../lib/dashboardFetch': {dashboardFetch: () => { throw new Error('External access denied'); }},
  };
  function load(name) {
    const source = fs.readFileSync(path.join(services, name + '.js'), 'utf8');
    const result = esbuild.transformSync(source, {format: 'cjs'});
    const module = {exports: {}};
    vm.runInNewContext(result.code, {
      module, exports: module.exports,
      require: id => { assert.ok(Object.hasOwn(modules, id), 'No external imports'); return modules[id]; },
      console: {warn() {}, error() {}, log() {}},
      crypto: require('node:crypto').webcrypto,
    });
    modules['./' + name] = module.exports;
    return module.exports;
  }
  load('dentrixNormalizedService');
  const rcm = load('rcmService');
  return {ops: load('operationsService'), rcm, api};
}

const period = {startYear: 2181, startMonth: 2, endYear: 2181, endMonth: 2, year: 2181, month: 2, officeIds: [office]};

test('Heatmap and scorecard keep the independent signed adjustment or withhold it', async () => {
  for (const [report, expected] of [
    [{adjustments: 3}, 3], [{adjustments: -3}, -3], [{adjustments: 0}, 0],
    [{totalProductionAdjustments: '1.25'}, 1.25], [{}, null],
    [{adjustments: 'bad'}, null], [{adjustments: 0, source: 'unavailable'}, null],
    [{adjustments: 0, error: 'Missing source'}, null],
  ]) {
    const {ops, api} = fixture();
    api.getProduction = async (start, end, id) => {
      assert.equal(id, location);
      return {grossProduction: 100, netProduction: 80, writeOffs: 27, ...report};
    };
    const [heat] = await ops.fetchOfficesHeatmap(period);
    const [score] = await ops.fetchScorecardData(period);
    assert.equal(heat.adjustments, expected);
    assert.equal(score.production_adjustment, expected);
  }
});

const agingScope = {start: '2181-02-01', end: '2181-02-28', officeId: office};

test('Claim-derived aging preserves a verified balance, including zero, independent of the write-off', async () => {
  const {api, rcm} = fixture();
  api.getArAging = async () => [
    {id: 'synthetic-a', patientBalance: '42.50', writeOffs: 8},
    {id: 'synthetic-b', patientBalance: 0, outstandingBalance: 10, writeOffs: 8},
  ];
  const result = await rcm.fetchArAging(agingScope);
  assert.deepEqual(Array.from(result, row => row.balance), [42.5]);
});

test('Incomplete primary or fallback rows cannot produce partial totals or a second source lookup', async () => {
  for (const corrupt of [{}, {balance: '41oops'}, {balance: false}]) {
    for (const source of ['primary', 'statement', 'claim']) {
      const {api, rcm} = fixture();
      const calls = [];
      const rows = [
        {id: 'synthetic-ok', balance: 42},
        {id: 'synthetic-incomplete', amountBilled: 100, payments: 25, adjustments: 0, writeOffs: 8, ...corrupt},
      ];
      for (const [key, method] of [['primary','getArAging'],['statement','getPatientStatements'],['claim','getClaims']]) {
        api[method] = async () => {
          calls.push(key);
          if (key === source) return rows;
          throw new Error('Fixture source unreachable');
        };
      }
      await assert.rejects(rcm.fetchArAging(agingScope), /source balance is missing or invalid/);
      assert.deepEqual(calls, ['primary','statement','claim'].slice(0, ['primary','statement','claim'].indexOf(source) + 1));
    }
  }
});
