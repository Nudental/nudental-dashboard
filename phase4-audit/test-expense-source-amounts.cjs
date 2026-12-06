const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { financialTestService, OFFICE, LOCATION } = require('./financial-test-service.cjs');

const frontend = path.join(__dirname, '../recovered-frontend');
const deps = path.join(process.env.NDASH_PARSER_ROOT || frontend, 'node_modules');
const esbuild = require(path.join(deps, 'esbuild'));
const React = require(path.join(deps, 'react'));
const { renderToStaticMarkup } = require(path.join(deps, 'react-dom/server'));
const map = Object.fromEntries(Object.entries(OFFICE).map(([name, id]) => [id, {name}]));
const locations = Object.fromEntries(Object.entries(OFFICE).map(([name, id]) => [id, LOCATION[name]]));
const all = Object.keys(map).map(id => ({id}));
const period = { startDate: '2030-01-03', endDate: '2030-01-09' };
const empty = {grossProduction: null, netProduction: null, totalCollections: null};

function compiled(file, imports) {
  const source = fs.readFileSync(path.join(frontend, 'src', file), 'utf8');
  const {code} = esbuild.transformSync(source, {loader: 'jsx', format: 'cjs'});
  const module = {exports: {}};
  vm.runInNewContext(code, { module, require(name) {
    assert.ok(Object.hasOwn(imports, name), 'Unexpected module: '+name);
    return imports[name];
  }, Intl, console });
  return module.exports;
}

function harness(modify = () => {}) {
  const calls = [];
  const api = {};
  for (const kind of ['getProduction', 'getCollections']) {
    api[kind] = async (startDate, endDate, locationId) => {
      calls.push({kind, startDate, endDate, locationId});
      const report = {source: 'sqlite', startDate, endDate};
      if (kind === 'getProduction') Object.assign(report, {locationId, grossProduction: 30, netProduction: 21});
      else Object.assign(report, {totalCollections: 18});
      modify(kind, report, locationId);
      return report;
    };
  }
  const service = financialTestService(api, locations);
  const reader = compiled('services/expenseReportAmounts.js', {
    '../constants/offices':{OFFICE_MAP:map}, './ascendApi':{ascendApi:api}, './dentrixNormalizedService':service,
  });
  const read = async (officeIds, dates=period) => JSON.parse(JSON.stringify(await reader.fetchDentrixDenominators({...dates,officeIds})));
  return {read, scope: reader.expenseOfficeScope, calls};
}

test('the expense page can request an assigned office or the confirmed whole organization', () => {
  const {scope} = harness();
  const ids = (...v) => Array.from(v[0] || []);
  assert.deepEqual(ids(scope('one', all, true)), [OFFICE.one]);
  assert.deepEqual(ids(scope('All Offices', all, true)), ['all']);
  assert.deepEqual(ids(scope('All Offices', [all[0]], false)), [OFFICE.one]);
  assert.deepEqual(ids(scope('two', all.slice(0,2), false)), [OFFICE.two]);
  for(const selection of ['unknown', '', null, undefined, ['one','two'], 'one / two']){
    assert.equal(scope(selection, all, true), null);
  }
  for(const accessible of [[], [{id:'unmapped'}], null]) assert.equal(scope('All Offices', accessible, true), null);
  assert.equal(scope('All Offices', all.slice(0,2), true), null);
  assert.equal(scope('All Offices', all, false), null);
  assert.equal(scope('four', all.slice(0,2), true), null);
});

test('both summary reads use the exact applied dates and each unique selected location', async () => {
  const {read,calls} = harness();
  assert.deepEqual(await read([OFFICE.two,OFFICE.one,OFFICE.two]), {grossProduction:60,netProduction:42,totalCollections:36});
  assert.equal(calls.length,4);
  assert.deepEqual([...new Set(calls.map(c=>c.locationId))].sort(), [LOCATION.one, LOCATION.two].sort());
  assert.ok(calls.every(c=>c.startDate===period.startDate && c.endDate===period.endDate));
  for (const officeIds of [undefined,[],['all',OFFICE.one],['unknown']]) assert.deepEqual(await read(officeIds), empty);
  assert.deepEqual(await read([OFFICE.one], {...period,endDate:'2030-02-30'}),empty);
  assert.deepEqual(await read([OFFICE.one], {...period,endDate:'2030-01-01'}),empty);
  assert.equal(calls.length,4);
  assert.deepEqual(await read(['all']), {grossProduction:30,netProduction:21,totalCollections:18});
  assert.deepEqual(calls.slice(-2).map(c=>c.locationId),[null,null]);
});

test('signed source net and verified zeros survive without substituting adjustments or payment components', async () => {
  for(const v of [0,'0','-4.75',3,'+4.5']){
    const {read} = harness((kind,row)=>Object.assign(row,kind==='getProduction'
      ?{netProduction:v,grossProduction:0,adjustments:-99,writeOffs:45}
      :{totalCollections:0,patientCollections:18,insuranceCollections:10}));
    assert.deepEqual(await read([OFFICE.one]), {grossProduction:0,netProduction:Number(v),totalCollections:0});
  }
  const {read} = harness((kind,row)=> {
    if(kind==='getProduction') {delete row.netProduction;row.adjustments=10;}
    else {delete row.totalCollections;row.patientCollections=10;row.insuranceCollections=8;}
  });
  assert.deepEqual(await read([OFFICE.one]), {grossProduction:30,netProduction:null,totalCollections:null});
});

test('partial, malformed and conflicting amounts are withheld independently by field', async () => {
  for (const v of ['', '30oops', [], false, null, Infinity, '0x12', {}]) {
    const {read} = harness((kind,row,loc)=> {
      if(loc!==LOCATION.two) return;
      if(kind==='getProduction') row.netProduction=v;
      else {delete row.totalCollections;row.patientCollections=8;}
    });
    assert.deepEqual(await read([OFFICE.one,OFFICE.two]), {grossProduction:60,netProduction:null,totalCollections:null});
  }
  const {read} = harness((kind,row)=> {
    if(kind==='getProduction') {row.net_production_mtd=2;row.gross_production_mtd='30.00';}
    else {delete row.totalCollections;row.total_collections_mtd='0';}
  });
  assert.deepEqual(await read([OFFICE.one]),{grossProduction:30,netProduction:null,totalCollections:0});
});

test('unavailable source, wrong office echo, wrong dates and failed transport cannot supply denominators',async()=>{
  for(const change of [r=>{r.source='unavailable'},r=>{delete r.source},r=>{r.endDate=period.startDate},
    r=>{r.locationId=LOCATION.two},r=>{r.error='synthetic'},()=>{throw Error('offline')}]) {
    const {read} = harness((kind,row)=>change(row));
    assert.deepEqual(await read([OFFICE.one]),empty);
  }
  const {read} = harness((kind,row)=>{if(kind==='getProduction') delete row.locationId;});
  assert.deepEqual(await read([OFFICE.one]),{grossProduction:null,netProduction:null,totalCollections:18});
});

function cardText(props, label) {
  const noop = () => null;
  const {default:Cards} = compiled('pages/financial-analytics/components/expense-report/ExpenseKPICards.jsx',{
    react: React, '../../../../components/AppIcon':noop, './GustoDataHealth':noop,
    '../../../../services/dentrixNormalizedService': financialTestService(),
  });
  const rendered=renderToStaticMarkup(React.createElement(Cards,props));
  const buttons=rendered.match(/<button\b[\s\S]*?<\/button>/g) || [];
  const match=buttons.find(b=>b.includes('>'+label+'<'));
  assert.ok(match,'Missing '+label);
  return match.replace(/<[^>]*>/g,' ');
}

test('ratio cards use a known numerator and a positive denominator, while real zero collections still support income',()=>{
  const kpis = {totalExpenses:12,payrollExpense:0};
  assert.match(cardText({kpis,collections:48},'Expense % of Collections'), /25\.0%/);
  assert.match(cardText({kpis,netProduction:2},'Payroll % of Net Production'), /0\.0%/);
  assert.doesNotMatch(cardText({kpis:{},collections:48},'Expense % of Collections'), /0\.0%/);
  assert.match(cardText({kpis,collections:0},'Expense % of Collections'), /reported zero/);
  assert.match(cardText({kpis,collections:0},'Net Operating Income'), /-\$12/);
  assert.match(cardText({kpis,collections:0},'Net Operating Margin'), /reported zero/);
  assert.match(cardText({kpis,collections:null},'Expense % of Collections'), /denominator unavailable/);
  assert.match(cardText({kpis,netProduction:-3},'Expense % of Net Production'), /negative/);
});

if (process.env.NDASH_EXPENSE_BASE_REV) {
  test('historical control reproduces the earlier denominator substitutions and reversed adjustment sign', async () => {
    const {execFileSync} = require('node:child_process');
    const revision = process.env.NDASH_EXPENSE_BASE_REV;
    assert.match(revision, /^[a-f0-9]{40}$/);
    const original = file => execFileSync('git',['show',revision+':recovered-frontend/src/pages/'+file],{
      cwd:path.join(__dirname,'..'),encoding:'utf8',
    });
    const report = original('financial-analytics/ExpenseReport.jsx');
    const fn = report.slice(report.indexOf('async function fetchDentrixDenominators'),report.indexOf('const ExpenseReport ='));
    assert.match(fn,/async function fetchDentrixDenominators/);
    let production = {grossProduction:75, netProduction:0, adjustments:13};
    const get = vm.runInNewContext('('+fn.trim().replaceAll('import.meta.env', '{}')+')', {
      DASHBOARD_API_ORIGIN:'https://synthetic.invalid',process:{env:{NODE_ENV:'test'}},window:{},
      getLocationIdByOfficeId:id=>locations[id],
      fetch:async url=>({ok:true,status:200,json:async()=>url.includes('/production/')?production:{patientCollections:15}}),
    });
    const zero=await get({...period,officeIds:[OFFICE.one]});
    assert.equal(zero.netProduction,75); // Historical code discarded the observed zero.
    assert.equal(zero.totalCollections,15); // Only the patient payment component was present.
    production={grossProduction:75,productionAdjustments:12};
    assert.equal((await get({...period,officeIds:[OFFICE.one]})).netProduction,63);
    const trends = original('operations/components/TrendsTab.jsx');
    const expr=trends.slice(trends.indexOf('const adjVal ='),trends.indexOf('const brokenVal ='));
    const adjust = prod=>vm.runInNewContext(expr+';adjVal',{prod,safeNum:v=>v==null?null:Number(v)});
    assert.equal(adjust({adjustments:-5}),5);
    assert.equal(adjust({writeOffs:9}),9);
  });
}
