const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const { financialTestService } = require('./financial-test-service.cjs');
const frontend = path.join(__dirname, '../recovered-frontend');
const runtime = process.env.NDASH_PARSER_ROOT || frontend;
const esbuild = require(path.join(runtime, 'node_modules/esbuild'));
const servicePath = path.join(frontend,'src/services/operationsService.js');
const serviceCode = esbuild.transformSync(fs.readFileSync(servicePath,'utf8'), {format:'cjs',define:{'import.meta.env':'{}'}}).code;
const moduleForTest = {exports:{}};
vm.runInNewContext(serviceCode, {module:moduleForTest,require(name) {
  if (name==='./dentrixNormalizedService') return financialTestService();
  if(name==='../config/dashboardEnvironment') return {DASHBOARD_API_ORIGIN:'https://synthetic.invalid'};
  if(name==='../constants/offices') return {LOCATION_ID_MAP:{}};
  if(['../lib/dashboardFetch','../lib/supabase','./ascendApi','./rcmService'].includes(name)) return {};
  throw Error('Unexpected dependency: '+name);
}});
const {reportAmount,productionAdjustment} = moduleForTest.exports;
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/operations/components/PerformanceTab.jsx'),'utf8'),start=source.indexOf('// ── 12-month trend'),end=source.indexOf('const trendRecords',start);assert(start>0&&end>start);const region=source.slice(start,end),ids={one:'1001',two:'1002',three:'1003',four:'1004'},months=[{year:2026,month:1},{year:2026,month:2}];
async function run(officeIds,fail){const calls=[],env={officeIds,reportAmount,productionAdjustment,LOCATION_ID_MAP:ids,getLastNMonths:n=>{assert.equal(n,12);return months},safeNum:v=>v==null?null:Number(v),ascendApi:{}};for(const method of ['getProduction','getCollections'])env.ascendApi[method]=async(start,end,location)=>{calls.push({method,start,end,location});const office=Object.keys(ids).find(id=>id===location||ids[id]===location)||'all',n=office==='all'?10:Object.keys(ids).indexOf(office)+1;if(fail===office&&method==='getProduction')throw Error('QA source unavailable');return method==='getProduction'?{netProduction:n*100,grossProduction:n*120,adjustments:-n*20}:{totalCollections:n*90}};const result=await vm.runInNewContext('(async()=>{'+region+';return trendResults})()',env);return{calls,results:JSON.parse(JSON.stringify(result)),rows:JSON.parse(JSON.stringify(result.filter(r=>r.status==='fulfilled').map(r=>r.value)))}}
test('Performance retains one record per selected office and month',async()=>{const r=await run(['one','two']);assert.equal(r.rows.length,4);assert.deepEqual(r.rows.map(x=>x.office_id),['one','two','one','two']);assert.deepEqual([...new Set(r.calls.map(c=>c.location))].sort(),['1001','1002'])});
test('single-office chart values and identity are preserved',async()=>{const r=await run(['one']);assert.equal(r.rows.length,2);assert.ok(r.rows.every(x=>x.office_id==='one'&&x.production_total===100&&x.collections_total===90&&x.gross_production===120&&x.adjustments_net===-20))});
test('All Locations retains the existing combined series',async()=>{const r=await run([]);assert.equal(r.rows.length,2);assert.ok(r.rows.every(x=>x.office_id==='all'&&x.production_total===1000));assert.ok(r.calls.every(c=>c.location===null))});
test('four selected offices produce four distinct series without All leakage',async()=>{const r=await run(['one','two','three','four']);assert.equal(r.rows.length,8);assert.equal(new Set(r.rows.map(x=>x.office_id)).size,4);assert.ok(r.calls.every(c=>c.location!==null))});
test('duplicate offices do not duplicate series or requests',async()=>{const r=await run(['one','two','one']);assert.equal(r.rows.length,4);assert.equal(r.calls.length,8)});
test('unknown selected offices reject rather than broadening to All',async()=>{await assert.rejects(run(['one','missing']),/Unknown office/)});
test('calendar-month endpoints and completed-month selection stay unchanged',async()=>{const r=await run(['one','two']);assert.deepEqual([...new Set(r.calls.map(c=>c.start+'..'+c.end))],['2026-01-01..2026-01-31','2026-02-01..2026-02-28'])});
test('a failed office production read retains nulls and other-office series',async()=>{const r=await run(['one','two'],'one');assert.equal(r.rows.length,4);assert.ok(r.rows.filter(x=>x.office_id==='one').every(x=>x.production_total===null&&x.gross_production===null&&x.collections_total===90));assert.ok(r.rows.filter(x=>x.office_id==='two').every(x=>x.production_total===200&&x.collections_total===180))});
