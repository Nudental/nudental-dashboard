const { financialTestService, OFFICE, LOCATION } = require('./financial-test-service.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../recovered-frontend'),parser=require(path.join(process.env.NDASH_PARSER_ROOT||root,'node_modules/@babel/parser'));
function find(n,p){if(!n||typeof n!=='object')return; if(p(n))return n;for(const v of Object.values(n)){const r=find(v,p);if(r)return r}}
function setup({fail,missing,negative=false}={}){const calls=[],ascendApi={};for(const method of ['getProduction','getCollections','getPatients'])ascendApi[method]=async(...args)=>{const id=args.at(-1),n=id===LOCATION.one?1:id===LOCATION.two?2:10,sign=negative&&id===LOCATION.one?-1:1;calls.push({method,args,id});if(fail===method&&id===LOCATION.two)throw Error('QA unavailable');const row=method==='getProduction'?{grossProduction:100*n,netProduction:80*n,adjustments:-20*n}:method==='getCollections'?{totalCollections:40*n*sign,insuranceCollections:30*n*sign,patientCollections:10*n*sign}:{};if(missing&&id===LOCATION.two)delete row[missing];return row};const reader=financialTestService(ascendApi,{[OFFICE.one]:LOCATION.one,[OFFICE.two]:LOCATION.two}).fetchFinancialReportForOffices;return {reader,calls,ascendApi}}
const start='2026-06-01',end='2026-06-30',ids=[OFFICE.one,OFFICE.two];
test('selected financial reports sum only chosen office amounts and preserve requested dates',async()=>{const r=setup(),p=await r.reader('getProduction',start,end,ids),c=await r.reader('getCollections',start,end,ids);assert.equal(p.grossProduction,300);assert.equal(p.netProduction,240);assert.equal(p.adjustments,-60);assert.equal(c.totalCollections,120);assert.equal(c.insuranceCollections,90);assert.equal(c.patientCollections,30);assert.equal(r.calls.length,4);assert(r.calls.every(c=>[LOCATION.one,LOCATION.two].includes(c.id)&&c.args[0]===start&&c.args[1]===end))});
test('signed collections are combined before views apply their display rules',async()=>{const c=await setup({negative:true}).reader('getCollections',start,end,ids);assert.equal(c.totalCollections,40);assert.equal(c.patientCollections,10);assert.equal(c.insuranceCollections,30)});
test('duplicates do not inflate totals or repeat reads',async()=>{const r=setup();assert.equal((await r.reader('getProduction',start,end,[OFFICE.one,OFFICE.two,OFFICE.one])).netProduction,240);assert.equal(r.calls.length,2)});
test('Explicit All and single-office responses retain their request and value', async () => {
  for (const officeIds of [['all'],[OFFICE.one],[OFFICE.one,OFFICE.one]]) {
    const r=setup(), single=officeIds[0]===OFFICE.one;
    const p=await r.reader('getProduction',start,end,officeIds);
    assert.equal(p.netProduction,single?80:800);
    assert.deepEqual(r.calls.map(c=>c.id),[single?LOCATION.one:null]);
  }
});
test('Missing, mixed, unknown and unsupported scopes issue no broad read', async () => {
  const r=setup();
  for(const ids of [undefined,[],['all',OFFICE.two],[OFFICE.one,'missing'],['constructor']]) {
    await assert.rejects(r.reader('getProduction',start,end,ids),{name:'OfficeScopeError'});
  }
  await assert.rejects(r.reader('sync',start,end,ids),/Unsupported/);
  assert.equal(r.calls.length,0);
});
test('partial provider failures cannot produce a successful selected aggregate',async()=>{for(const method of ['getProduction','getCollections'])await assert.rejects(setup({fail:method}).reader(method,start,end,ids),/unavailable/)});
test('A missing field is withheld without discarding complete financial measures', async () => {
  for(const [method,field,other,total] of [
    ['getProduction','grossProduction','netProduction',240],
    ['getProduction','netProduction','grossProduction',300],
    ['getCollections','totalCollections','patientCollections',30],
    ['getCollections','patientCollections','totalCollections',120],
  ]) {
    const data=await setup({missing:field}).reader(method,start,end,ids);
    assert.equal(data[field],null);
    assert.equal(data[other],total);
  }
});
test('zeroes and collection aliases survive while unsigned write-offs cannot supply adjustments',async()=>{const r=setup();r.ascendApi.getCollections=async()=>({total_collections:0,insurance_collections:0,patient_collections:0});r.ascendApi.getProduction=async()=>({grossProduction:0,netProduction:0,writeOffs:-1});assert.equal((await r.reader('getCollections',start,end,ids)).totalCollections,0);assert.equal((await r.reader('getProduction',start,end,ids)).adjustments,null)});

for(const [mode,file,marker] of [['trend','index.jsx','const loadMonthlyTrend'],['comparison','components/ChartVisualization.jsx','const fetchBoth'],['forecast','components/ChartVisualization.jsx','const fetchCurrent']]){
 const source=fs.readFileSync(path.join(root,'src/pages/financial-analytics',file),'utf8'),ast=parser.parse(source,{sourceType:'module',plugins:['jsx']}),call=find(ast,n=>n.type==='CallExpression'&&(n.callee.name==='useEffect'||n.callee.property?.name==='useEffect')&&source.slice(n.start,n.end).includes(marker)),effect=source.slice(call.arguments[0].start,call.arguments[0].end);
 let trendPeriods;
 if (mode==='trend') {
   const node=find(ast,n=>n.type==='VariableDeclarator'&&n.id.name==='getFinancialTrendPeriods').init;
   trendPeriods=vm.runInNewContext('('+source.slice(node.start,node.end)+')');
 }
 test(`${mode}: actual effect uses selected signed financial reports without All Offices calls`,async()=>{const r=setup({negative:true}),state={},env={...financialTestService(r.ascendApi,{[OFFICE.one]:LOCATION.one,[OFFICE.two]:LOCATION.two}),officeScopePending:false,officeScopeInvalid:false,appliedDateRange:{start,end},appliedOffices:ids,fetchFinancialReportForOffices:r.reader,ascendApi:r.ascendApi,getLocationIdByOfficeId:id=>({[OFFICE.one]:LOCATION.one,[OFFICE.two]:LOCATION.two})[id],getFinancialTrendPeriods:trendPeriods,monthLabel:()=> 'Jun26',getPreviousPeriod:()=>({prevStart:'2026-05-01',prevEnd:'2026-05-31'}),daysInRange:()=>30,daysInMonth:()=>30,console:{warn(){}}};if(mode!=='trend'){const validator=find(ast,n=>n.type==='VariableDeclarator'&&n.id.name==='requireFinancialReports').init;env.requireFinancialReports=vm.runInNewContext('('+source.slice(validator.start,validator.end)+')');}for(const name of ['MonthlyTrendError','MonthlyTrendLoading','MonthlyTrendData','Loading','Error','CurrentData','PreviousData','PrevPeriod','Data'])env['set'+name]=value=>state[name]=value;vm.runInNewContext('('+effect+')',env)();await new Promise(setImmediate);assert(r.calls.filter(c=>c.method!=='getPatients').every(c=>[LOCATION.one,LOCATION.two].includes(c.id)));if(mode==='trend'){assert.equal(state.MonthlyTrendData.length,12);assert.equal(new Set(state.MonthlyTrendData.map(p=>p.startDate)).size,12);assert.equal(state.MonthlyTrendData[0].revenue,240);assert.equal(state.MonthlyTrendData[0].collections,40)}else if(mode==='comparison'){assert.equal(state.CurrentData.netProduction,240);assert.equal(state.CurrentData.totalCollections,40);assert.equal(state.CurrentData.collectionRate,40/240*100);assert.equal(state.PreviousData.netProduction,240)}else{assert.equal(state.Data.netProduction,240);assert.equal(state.Data.totalCollections,40);assert.equal(state.Data.projectedNetProduction,240);assert.equal(state.Data.projectedCollections,40)}});
}
