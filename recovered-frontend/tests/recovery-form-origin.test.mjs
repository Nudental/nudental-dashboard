import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const frontend = fileURLToPath(new URL('../', import.meta.url));
const dependencies = process.env.NDASH_PARSER_ROOT || frontend;
const requireFrontend = createRequire(path.join(dependencies, 'package.json'));
const {build} = requireFrontend('esbuild');
const {chromium} = requireFrontend(process.env.NDASH_PLAYWRIGHT || 'playwright-core');
const component = path.join(frontend, 'src/pages/forgot-password/components/ForgotPasswordForm.jsx');
const policy = path.join(frontend, 'src/config/environmentPolicy.js');

test('the real recovery form requests the reset page for its configured environment', async t => {
  const entry = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import Form from 'form-under-test';
    createRoot(document.querySelector('main')).render(React.createElement(Form,{onSuccess:()=>window.completed=true}));`;
  const compiled = await build({
    stdin:{contents:entry,resolveDir:dependencies},
    nodePaths:[path.join(dependencies,'node_modules')], bundle:true, write:false, format:'iife',
    define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'recovery-test',setup(builder) {
      builder.onResolve({filter:/^form-under-test$/}, () => ({path:component}));
      builder.onResolve({filter:/^reviewed-environment$/}, () => ({path:policy}));
      builder.onResolve({filter:/lib\/supabase$|components\/AppIcon$|config\/dashboardEnvironment$/}, args => ({path:args.path,namespace:'fixture'}));
      builder.onLoad({filter:/.*/,namespace:'fixture'}, args => {
        if (args.path.endsWith('/supabase')) return {contents:
          "export const supabase={auth:{async resetPasswordForEmail(email,options){window.destinations.push(options.redirectTo);return {error:null}}}};"};
        if (args.path.endsWith('/AppIcon')) return {contents:'export default ()=>null'};
        return {contents:"import {resolveDashboardEnvironment} from 'reviewed-environment'; export const dashboardEnvironment=resolveDashboardEnvironment(window.environment,location.hostname);",resolveDir:frontend};
      });
    }}],
  });
  const browser = await chromium.launch({executablePath:process.env.NDASH_CHROME,headless:true});
  t.after(() => browser.close());
  const qaHost='nudashboard-qa.pages.dev';
  for (const [host,mode,destination] of [
    [qaHost,'qa',qaHost], ['qa-recovery.'+qaHost,'qa','qa-recovery.'+qaHost],
    ['nudashboard.com','production','nudashboard.com'], ['www.nudashboard.com','production','nudashboard.com']
  ]) await t.test(host, async () => {
    const page=await browser.newPage({serviceWorkers:'block'});
    try {
      const url='https://'+host+'/forgot-password';
      let unexpected=0;
      await page.route('**/*',route=>{
        if (route.request().isNavigationRequest() && route.request().url()===url) {
          return route.fulfill({status:200,contentType:'text/html',body:'<main></main>'});
        }
        unexpected++;
        return route.abort();
      });
      await page.goto(url);
      await page.evaluate(mode=>{
        const ref='abcdefghijklmnopqrst';
        window.environment=mode==='qa' ? {
          VITE_APP_ENV:'qa',VITE_QA_SUPABASE_PROJECT_REF:ref,VITE_QA_API_ORIGIN:'https://nudashboard-qa-api.nuholdingllc.com',
          VITE_SUPABASE_URL:'https://'+ref+'.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture',VITE_ASCEND_API_KEY:'fixture'
        } : {VITE_APP_ENV:'production'};
        window.destinations=[];
      },mode);
      await page.evaluate(compiled.outputFiles[0].text);
      await page.getByLabel('Email Address').fill('fixture@example.invalid');
      await page.getByRole('button',{name:'Send Reset Email'}).click();
      await page.waitForFunction(()=>window.completed);
      assert.deepEqual(await page.evaluate(()=>window.destinations),['https://'+destination+'/reset-password']);
      assert.equal(unexpected,0);
    } finally {await page.close()}
  });
});
