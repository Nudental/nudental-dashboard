const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/services/api.js'),'utf8');
function load(env,fetch){
  const code=source.replaceAll('import.meta.env','env').replace(/\bexport\s+/g,'');
  return new Function('env','fetch',code+'\nreturn {getOffices,checkHealth};')(env,fetch);
}
test('missing private API configuration blocks requests before network access',async()=>{
  let calls=0;const api=load({},async()=>{calls++;throw Error('Unexpected network');});
  await assert.rejects(api.getOffices(),/VITE_ASCEND_API_KEY/);
  await assert.rejects(api.checkHealth(),/VITE_ASCEND_API_KEY/);
  assert.equal(calls,0);
});
test('provided synthetic configuration is used for ordinary and health requests',async()=>{
  const calls=[],key='synthetic-test-value';
  const api=load({VITE_ASCEND_API_KEY:key},async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({synthetic:true})};});
  assert.deepEqual(await api.getOffices(),{synthetic:true});assert.equal(await api.checkHealth(),true);
  assert.equal(calls.length,2);assert.equal(calls[0].url,'https://api.nudashboard.com/v2/offices');
  assert.equal(calls[1].url,'https://api.nudashboard.com/health');
  for(const call of calls)assert.equal(call.options.headers['X-API-Key'],key);
});

const authSource=fs.readFileSync(path.join(__dirname,'../src/context/AuthContext.jsx'),'utf8');
function localSignIn(password,storage,setUser){
  const body=authSource.slice(authSource.indexOf('const signIn ='),authSource.indexOf('const signOut ='));
  return new Function('supabase','LOCAL_PASS','localStorage','setUser',body+'return signIn;')(null,password,storage,setUser);
}
test('unconfigured legacy password fallback rejects empty and supplied passwords',async()=>{
  let writes=0;const login=localSignIn('',{setItem(){writes++;}},()=>{});
  await assert.rejects(login('synthetic@example.invalid',''),/Invalid password/);
  await assert.rejects(login('synthetic@example.invalid','synthetic-test-value'),/Invalid password/);
  assert.equal(writes,0);
});
test('configured legacy fallback accepts only the supplied synthetic credential',async()=>{
  let writes=0;const login=localSignIn('synthetic-test-value',{setItem(){writes++;}},()=>{});
  await assert.rejects(login('synthetic@example.invalid','wrong'),/Invalid password/);
  assert.equal((await login('synthetic@example.invalid','synthetic-test-value')).id,'local');assert.equal(writes,1);
});
test('unconfigured fallback does not hydrate an old local auth cache',()=>{
  const match=authSource.match(/useEffect\(\(\) => \{([\s\S]*?)\}, \[\]\);/);assert.ok(match);
  let reads=0,users=0,loaded=false;
  new Function('supabase','LOCAL_PASS','localStorage','setUser','setLoading',match[1])(null,'',{getItem(){reads++;return '{}';}},()=>{users++;},v=>{loaded=!v;});
  assert.equal(reads,0);assert.equal(users,0);assert.equal(loaded,true);
});
