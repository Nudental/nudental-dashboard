const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm'),parser=require(path.join(process.env.NDASH_PARSER_ROOT,'node_modules/@babel/parser'));
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/financial-analytics/components/PivotTable.jsx'),'utf8'),ast=parser.parse(source,{sourceType:'module',plugins:['jsx']});
function find(n,p){if(!n||typeof n!=='object')return;if(p(n))return n;for(const v of Object.values(n)){if(Array.isArray(v)){for(const c of v){const r=find(c,p);if(r)return r}}else{const r=find(v,p);if(r)return r}}}
const effect=find(ast,n=>n.type==='CallExpression'&&n.callee.name==='useEffect').arguments[0];
function setup(scope='one,two'){const state={},calls=[],api={},env={officeIdsKey:scope,startDate:'2026-06-01',endDate:'2026-06-15',rows:[],requestIdRef:{current:0},NU_DENTAL_OFFICES:[{id:'one',name:'One'},{id:'two',name:'Two'}],LOCATION_ID_MAP:{one:'loc-one',two:'loc-two'},ascendApi:api,console:{error(){}}};for(const key of ['Rows','InitialLoading','Refreshing','Error'])env['set'+key]=v=>state[key]=v;for(const method of ['getProduction','getCollections','getAdjustmentsSummary'])api[method]=async(start,end,id)=>{calls.push({method,start,end,id});const n=id==='loc-one'?1:2;return method==='getProduction'?{grossProduction:120*n,adjustments:-20*n,netProduction:100*n}:method==='getCollections'?{patientCollections:40*n,insuranceCollections:50*n,totalCollections:90*n}:{totalAdjustments:-20*n}};const context=vm.createContext(env);return{state,calls,api,env,run:()=>vm.runInContext('('+source.slice(effect.start,effect.end)+')',context)()}}
const tick=()=>new Promise(setImmediate);
test('healthy pivot totals preserve complete selected financial amounts and dates',async()=>{const r=setup();r.run();await tick();assert.equal(r.state.Rows.length,3);const total=r.state.Rows.at(-1);assert.equal(total.grossProduction,360);assert.equal(total.productionAdjustments,-60);assert.equal(total.netProduction,300);assert.equal(total.totalCollections,270);assert.equal(total.collectionRate,0.9);assert(r.calls.every(c=>c.start==='2026-06-01'&&c.end==='2026-06-15'&&['loc-one','loc-two'].includes(c.id)))});
test('all failed requests clear previous rows and show unavailable instead of Total0',async()=>{const r=setup();r.env.rows=[{officeName:'QA old',netProduction:999}];for(const name of Object.keys(r.api))r.api[name]=async()=>{throw Error('QA failure')};r.run();await tick();assert.equal(r.state.Rows.length,0);assert.match(r.state.Error,/unavailable/);assert.equal(r.state.Refreshing,false);assert.equal(r.state.InitialLoading,false)});
test('one failed office never produces a complete-looking partial total',async()=>{for(const method of ['getProduction','getCollections']){const r=setup(),normal=r.api[method];r.api[method]=async(...args)=>{if(args[2]==='loc-two')throw Error('QA partial failure');return normal(...args)};r.run();await tick();assert.equal(r.state.Rows.length,0);assert.match(r.state.Error,/unavailable/)}});
test('missing, invalid and error financial payloads are rejected',async()=>{for(const bad of [null,{}, {grossProduction:120,netProduction:100,adjustments:NaN}, {grossProduction:120,netProduction:100,adjustments:-20,error:'QA error'}]){const r=setup();r.api.getProduction=async()=>bad;if(bad?.adjustments!==undefined)r.api.getAdjustmentsSummary=async()=>null;r.run();await tick();assert.equal(r.state.Rows.length,0);assert.match(r.state.Error,/unavailable/)}});
test('a verified production adjustment remains usable when the separate adjustment read fails',async()=>{const r=setup();r.api.getAdjustmentsSummary=async()=>{throw Error('QA adjustment source unavailable')};r.run();await tick();assert.equal(r.state.Rows.at(-1).productionAdjustments,-60);assert.equal(r.state.Error,null)});
test('true zeros and undefined rate preserve successful empty-activity financial rows',async()=>{const r=setup();r.api.getProduction=async()=>({grossProduction:0,adjustments:0,netProduction:0});r.api.getCollections=async()=>({patientCollections:0,insuranceCollections:0,totalCollections:0});r.api.getAdjustmentsSummary=async()=>({totalAdjustments:0});r.run();await tick();assert.equal(r.state.Rows.length,3);assert.equal(r.state.Rows.at(-1).netProduction,0);assert.equal(r.state.Rows.at(-1).totalCollections,0);assert.equal(r.state.Rows.at(-1).collectionRate,null);assert.equal(r.state.Error,null)});
test('signed collection arithmetic is preserved across office totals',async()=>{const r=setup(),normal=r.api.getCollections;r.api.getCollections=async(...args)=>{const row=await normal(...args);return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,-v]))};r.run();await tick();assert.equal(r.state.Rows.at(-1).totalCollections,-270);assert.equal(r.state.Rows.at(-1).collectionRate,-0.9)});
test('an empty resolved office selection does not invent a Total0 row',async()=>{const r=setup('missing');r.run();await tick();assert.equal(r.calls.length,0);assert.equal(r.state.Rows.length,0);assert.match(r.state.Error,/unavailable/)});
test('existing request guard ignores an obsolete failed refresh',async()=>{const r=setup(),pending=[];for(const method of Object.keys(r.api))r.api[method]=(...args)=>new Promise((resolve,reject)=>pending.push({method,args,resolve,reject}));r.run();const old=pending.slice();r.env.officeIdsKey='one';r.run();for(const p of pending.slice(old.length))p.resolve(p.method==='getProduction'?{grossProduction:120,netProduction:100,adjustments:-20}:p.method==='getCollections'?{patientCollections:40,insuranceCollections:50,totalCollections:90}:{totalAdjustments:-20});await tick();old.forEach(p=>p.reject(Error('Old failure')));await tick();assert.equal(r.state.Rows.at(-1).netProduction,100);assert.equal(r.state.Error,null)});

test('pivot preserves positive and negative signed production adjustments and verified zero', async () => {
  for (const amount of [-3, 0, 4]) {
    for (const source of ['summary', 'production']) {
      const r = setup('one');
      r.api.getProduction = async () => ({grossProduction: 100, netProduction: 100 + amount, adjustments: source === 'summary' ? null : amount, writeOffs: 27});
      r.api.getAdjustmentsSummary = async () => source === 'summary'
        ? {totalProductionAdjustments: amount, writeOffs: 27}
        : {totalProductionAdjustments: 0, source: 'unavailable', writeOffs: 27};
      r.run();
      await tick();
      assert.equal(r.state.Error, null);
      assert.equal(r.state.Rows.length, 2);
      assert.ok(r.state.Rows.every(row => row.productionAdjustments === amount));
    }
  }
});

test('a write-off alone or unavailable production cannot establish a pivot adjustment', async () => {
  for (const prod of [{writeOffs: 27}, {source: 'unavailable', adjustments: 0}]) {
    const r = setup('one');
    r.api.getProduction = async () => ({grossProduction: 100, netProduction: 80, ...prod});
    r.api.getAdjustmentsSummary = async () => ({writeOffs: 27});
    r.run();
    await tick();
    assert.equal(r.state.Rows.length, 0);
    assert.match(r.state.Error, /unavailable/);
  }
});
