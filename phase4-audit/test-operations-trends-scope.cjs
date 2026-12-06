const { financialTestService, OFFICE, LOCATION } = require('./financial-test-service.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/operations/components/TrendsTab.jsx'),'utf8');
const start=source.indexOf('const months = getLastNMonths(12)'),end=source.indexOf('setTrendPoints(points)',start);assert(start>0&&end>start);
const region=source.slice(start,end);
const ids={[OFFICE.one]:LOCATION.one,[OFFICE.two]:LOCATION.two,[OFFICE.three]:LOCATION.three,[OFFICE.four]:LOCATION.four};
async function run(officeIds,fail,productionFields){const calls=[],env={officeIds,LOCATION_ID_MAP:ids,getLastNMonths:n=>{assert.equal(n,12);return[{year:2026,month:1},{year:2026,month:2}]},monthLabel:(y,m)=>`${y}-${m}`,safeNum:v=>v==null?null:Number(v),resolveLocationId:values=>values.length===1?ids[values[0]]:null,ascendApi:{}};
for(const method of ['getProduction','getCollections','getPatients','getAppointmentsSummary'])env.ascendApi[method]=async(start,end,location)=>{calls.push({method,start,end,location});if(fail===method)throw Error('Synthetic reader unavailable');const n=location==null?10:location.split(',').reduce((total,id)=>total+Number(id.slice(-1)),0);return{grossProduction:120*n,netProduction:100*n,adjustments:-20*n,totalCollections:90*n,patientCollections:30*n,insuranceCollections:60*n, ...(method==='getProduction' && productionFields ? productionFields(location) : {}),newPatients:location===[LOCATION.one,LOCATION.two].join(',')?7:n,brokenAppointments:n*2}};
Object.assign(env,financialTestService(env.ascendApi,ids)); const rows=await vm.runInNewContext('(async()=>{'+region+';return points})()',env);return{calls,rows:JSON.parse(JSON.stringify(rows))};}
test('Operations Trends keeps all four readers within the selected office pair',async()=>{const r=await run([OFFICE.one,OFFICE.two]);assert.equal(r.rows.length,2);assert.ok(r.calls.filter(c=>['getPatients','getAppointmentsSummary'].includes(c.method)).every(c=>c.location===[LOCATION.one,LOCATION.two].join(',')));assert.deepEqual([...new Set(r.calls.filter(c=>['getProduction','getCollections'].includes(c.method)).map(c=>c.location))].sort(),[LOCATION.one,LOCATION.two]);assert.ok(r.rows.every(r=>r.ucr_production===360&&r.net_production===300&&r.production_adjustments===-60&&r.collections===270&&r.new_patients===7&&r.broken_appointments===6))});
test('All Locations and explicit All preserve combined requests',async()=>{for(const ids of [[],['all'],[OFFICE.one,'all']]){const r=await run(ids);assert.ok(r.calls.every(c=>c.location===null));assert.ok(r.rows.every(r=>r.net_production===1000&&r.new_patients===10))}});
test('single office uses the mapped location for every chart',async()=>{const r=await run([OFFICE.one]);assert.ok(r.calls.every(c=>c.location===LOCATION.one));assert.ok(r.rows.every(r=>r.net_production===100&&r.new_patients===1))});
test('duplicate selection does not duplicate reads or values',async()=>assert.deepEqual(await run([OFFICE.one,OFFICE.two,OFFICE.one]),await run([OFFICE.one,OFFICE.two])));
test('invalid selected office fails before any request',async()=>assert.rejects(run([OFFICE.one,'missing']),/Unknown office/));
test('full calendar months remain unchanged',async()=>{const r=await run([OFFICE.one,OFFICE.two]);assert.deepEqual([...new Set(r.calls.map(c=>c.start+'..'+c.end))],['2026-01-01..2026-01-31','2026-02-01..2026-02-28'])});
test('unavailable financial data stays null rather than a partial office sum',async()=>{const r=await run([OFFICE.one,OFFICE.two],'getProduction');assert.ok(r.rows.every(r=>r.net_production===null&&r.ucr_production===null&&r.production_adjustments===null&&r.collections===270))});
test('unavailable patient and appointment reads retain null values',async()=>{for(const [method,key]of[['getPatients','new_patients'],['getAppointmentsSummary','broken_appointments']]){const r=await run([OFFICE.one,OFFICE.two],method);assert.ok(r.rows.every(r=>r[key]===null&&r.collections===270))}});
test('chart legends identify the active scope',()=>{const a=source.indexOf('  const selectedIds ='),b=source.indexOf('// Production chart',a);assert(a>0&&b>a);function label(officeIds){return vm.runInNewContext(source.slice(a,b)+';officeKey',{officeIds,officeMap:{[OFFICE.one]:'QA One'},resolveOfficeName:id=>id})}assert.equal(label([]),'All Offices');assert.equal(label(['all']),'All Offices');assert.equal(label([OFFICE.one]),'QA One');assert.equal(label([OFFICE.one,OFFICE.two,OFFICE.one]),'2 Selected Offices')});

test('adjustments follow only the signed direct field in every selected office',async()=>{
  for(const value of [-3,0,5,'+4.5']){
    const result=await run([OFFICE.one,OFFICE.two],null,()=>({adjustments:value,writeOffs:100}));
    assert.ok(result.rows.every(row=>row.production_adjustments===2*Number(value)));
  }
  for(const missing of [undefined,null,'',true,'12oops',[]]){
    const result=await run([OFFICE.one,OFFICE.two],null,loc=>({adjustments:loc===LOCATION.one?4:missing,writeOffs:100}));
    assert.ok(result.rows.every(row=>row.production_adjustments===null && row.net_production===300));
  }
});
