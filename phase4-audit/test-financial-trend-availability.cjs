const { financialTestService, OFFICE } = require('./financial-test-service.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm'),parser=require(path.join(process.env.NDASH_PARSER_ROOT,'node_modules/@babel/parser'));const root=path.join(__dirname,'../recovered-frontend'),source=fs.readFileSync(path.join(root,'src/pages/financial-analytics/index.jsx'),'utf8'),ast=parser.parse(source,{sourceType:'module',plugins:['jsx']});
function find(n,p){if(!n||typeof n!=='object')return;if(p(n))return n;for(const v of Object.values(n)){if(Array.isArray(v)){for(const c of v){const r=find(c,p);if(r)return r}}else{const r=find(v,p);if(r)return r}}}
const periods=find(ast,n=>n.type==='VariableDeclarator'&&n.id.name==='getFinancialTrendPeriods').init,getPeriods=vm.runInNewContext('('+source.slice(periods.start,periods.end)+')'),effect=find(ast,n=>n.type==='CallExpression'&&n.callee.property?.name==='useEffect'&&source.slice(n.start,n.end).includes('const loadMonthlyTrend')).arguments[0];
function setup(scope = {}){const state={},calls=[],api={getProduction:async()=>({grossProduction:120,adjustments:-20,netProduction:100}),getCollections:async()=>({patientCollections:40,insuranceCollections:50,totalCollections:90}),getPatients:async()=>({newPatients:1})},env={...financialTestService(),officeScopePending:false,officeScopeInvalid:false,...scope,appliedOffices:[OFFICE.one,OFFICE.two],appliedDateRange:{end:'2026-06-15'},getFinancialTrendPeriods:getPeriods,monthLabel:(y,m)=>y+'-'+m,getLocationIdByOfficeId:()=>null,setMonthlyTrendData:v=>state.data=v,setMonthlyTrendLoading:v=>state.loading=v,setMonthlyTrendError:v=>state.error=v,ascendApi:api,fetchFinancialReportForOffices:(method,start,end,ids)=>{calls.push({method,start,end,ids});return api[method](start,end,ids)},console:{warn(){}}};return{state,calls,api,run:()=>vm.runInNewContext('('+source.slice(effect.start,effect.end)+')',env)()}}
const flush=()=>new Promise(setImmediate);
test('complete financial months retain twelve scoped points and exact final date',async()=>{const r=setup();r.run();await flush();assert.equal(r.state.data.length,12);assert.equal(r.state.data[0].startDate,'2025-07-01');assert.equal(r.state.data.at(-1).endDate,'2026-06-15');assert(r.calls.every(c=>c.ids.join(',')===[OFFICE.one,OFFICE.two].join(',')));assert(r.state.data.every(p=>p.revenue===100&&p.collections===90));assert.equal(r.state.error,null)});
for(const method of ['getProduction','getCollections'])test('a rejected '+method+' month cannot become a zero point',async()=>{const r=setup(),normal=r.api[method];r.api[method]=async(start,...args)=>{if(start==='2026-03-01')throw Error('QA failure');return normal(start,...args)};r.run();await flush();assert.equal(r.state.data.length,0);assert.match(r.state.error,/unavailable/);assert.equal(r.state.loading,false)});
test('a complete financial outage is unavailable rather than twelve zero months',async()=>{const r=setup();r.api.getProduction=r.api.getCollections=async()=>{throw Error('QA outage')};r.run();await flush();assert.equal(r.state.data.length,0);assert.match(r.state.error,/unavailable/)});
test('missing, nonnumeric, infinite and explicit-error source values are rejected',async()=>{for(const bad of [null,{}, {netProduction:'n/a'},{netProduction:' '},{netProduction:false},{netProduction:NaN},{netProduction:Infinity},{netProduction:100,error:'QA'}]){const r=setup();r.api.getProduction=async()=>bad;r.run();await flush();assert.equal(r.state.data.length,0);assert(r.state.error)}});
test('missing collections cannot default to zero',async()=>{for(const bad of [null,{}, {totalCollections:'n/a'},{totalCollections:' '},{totalCollections:false},{totalCollections:Infinity},{totalCollections:90,error:'QA'}]){const r=setup();r.api.getCollections=async()=>bad;r.run();await flush();assert.equal(r.state.data.length,0);assert(r.state.error)}});
test('verified zeroes and supported collection aliases remain valid',async()=>{const r=setup();r.api.getProduction=async()=>({grossProduction:0,adjustments:0,netProduction:0});r.api.getCollections=async()=>({collections:0});r.run();await flush();assert.equal(r.state.data.length,12);assert(r.state.data.every(p=>p.revenue===0&&p.collections===0&&p.productionAvailable));assert.equal(r.state.error,null)});
test('Financial trend uses only financial reads and carries no fabricated patient counts',async()=>{const r=setup();let patientReads=0;r.api.getPatients=async()=>{patientReads++;throw Error('Unexpected patient read')};r.run();await flush();assert.equal(r.state.data.length,12);assert(r.state.data.every(p=>p.revenue===100&&!Object.hasOwn(p,'newPatients')));assert.equal(patientReads,0);assert.equal(r.state.error,null)});
test('recovery clears the previous error and restores the complete trend',async()=>{const r=setup(),normal=r.api.getProduction;r.api.getProduction=async()=>{throw Error('QA failure')};r.run();await flush();assert(r.state.error);r.api.getProduction=normal;r.run();await flush();assert.equal(r.state.data.length,12);assert.equal(r.state.error,null)});
test('a superseded failure cannot replace a newer successful chart',async()=>{const r=setup(),normal=r.api.getProduction,pending=[];r.api.getProduction=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));const cleanup=r.run();cleanup();r.api.getProduction=normal;r.run();await flush();assert.equal(r.state.data.length,12);pending.forEach(p=>p.reject(Error('Obsolete QA failure')));await flush();assert.equal(r.state.error,null);assert.equal(r.state.data.length,12);assert.equal(r.state.loading,false)});
test('actual trend rendering shows the availability alert for every chart type',()=>{const chart=fs.readFileSync(path.join(root,'src/pages/financial-analytics/components/ChartVisualization.jsx'),'utf8'),ca=parser.parse(chart,{sourceType:'module',plugins:['jsx']}),render=find(ca,n=>n.type==='VariableDeclarator'&&n.id.name==='renderTrendChart').init,esbuild=require(path.join(process.env.NDASH_PARSER_ROOT,'node_modules/esbuild')),compiled=esbuild.transformSync('const render='+chart.slice(render.start,render.end)+';render',{loader:'jsx',jsxFactory:'React.createElement',jsxFragment:'React.Fragment'}).code;for(const chartType of ['line','bar','scatter']){const fn=vm.runInNewContext(compiled,{data:{error:'QA unavailable'},loading:false,chartType,trendData:[],React:{createElement:(tag,props,...children)=>({tag,props,children})}});const tree=fn();assert.equal(tree.props.role,'alert');assert(JSON.stringify(tree).includes('QA unavailable'));assert(!JSON.stringify(tree).includes('No data yet'))}});

test('Verified numeric strings keep the adjustment sign and real zero', async () => {
  for (const adjustment of ['-1.50', '0', '1.50']) {
    const r = setup();
    r.api.getProduction = async () => ({netProduction: '0', grossProduction: '1.50', adjustments: adjustment, writeOffs: 9});
    r.api.getCollections = async () => ({totalCollections: '2.25'});
    r.run();
    await flush();
    assert.equal(r.state.data.length, 12);
    for (const point of r.state.data) {
      assert.equal(point.revenue, 0);
      assert.equal(point.collections, 2.25);
      assert.equal(point.adjustments, Number(adjustment));
    }
  }
});

test('Pending and invalid selections never issue a financial read', async () => {
  for (const scope of [{officeScopePending:true},{officeScopeInvalid:true}]) {
    const r=setup(scope);
    r.run(); await flush();
    assert.equal(r.calls.length,0);
    if (scope.officeScopeInvalid) {
      assert.deepEqual(Array.from(r.state.data),[]);
      assert.match(r.state.error,/unavailable/);
    }
  }
});
