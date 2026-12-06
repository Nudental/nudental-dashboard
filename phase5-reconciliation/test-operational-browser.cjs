// Run with the frontend dependencies, Playwright Core and a Chromium binary available.
// Only the real page components and listed feature modules are compiled; unrelated widgets and I/O use fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const frontend = path.resolve(__dirname, '../recovered-frontend');
const src = path.join(frontend, 'src');
const deps = process.env.NDASH_PARSER_ROOT || frontend;
const fromFrontend = createRequire(path.join(deps, 'package.json'));
const { build } = fromFrontend('esbuild');
const parser = fromFrontend('@babel/parser');
const playwright = process.env.NDASH_PLAYWRIGHT || 'playwright-core';
const { chromium } = require(playwright);
const pages = ['daily-entry-form', 'daily-morning-huddle', 'executive-overview', 'office-performance'];
const real = new Set([
  ...pages.map(page => 'pages/' + page + '/index'), 'hooks/useTodayHuddles','utils/businessDate',
  'pages/daily-entry-form/components/EntryDatePicker', 'pages/daily-entry-form/components/DentrixDailyCloseoutTab',
  'pages/executive-overview/components/ScheduledProductionCard','pages/executive-overview/components/ChecklistCompletionGauge',
  'pages/executive-overview/components/ConnectionStatus','components/DentrixDataSourceBanner',
  'services/pushNotificationService','services/supplyNotificationService','services/dailyEntryBulkImportService',
]);
async function compile() {
  const fixture = path.join(__dirname, 'operational-browser-fixture.js');
  const entry = [
    "import React from 'react'; import {createRoot} from 'react-dom/client';",
    ...pages.map((p,i) => "import P"+i+" from './pages/"+p+"/index';"),
    "import {businessDate,previousWeekday} from './utils/businessDate';",
    "import {notifyHuddleSubmitted} from './services/pushNotificationService';",
    "import {getStoredNotifications} from './services/supplyNotificationService';",
    'Object.assign(window.qa,{businessDate,previousWeekday,notifyHuddleSubmitted,getStoredNotifications});',
    "const root=createRoot(document.getElementById('root'));",
    "const routes={" + pages.map((p,i) => JSON.stringify('/'+p)+':P'+i).join(',') + '};',
    'root.render(React.createElement(routes[location.pathname]));',
  ].join('\n');
  const adapterExports = new Map();
  const buildResult = await build({
    stdin:{contents:entry,resolveDir:src,sourcefile:'qa-entry.jsx',loader:'jsx'},
    bundle:true,format:'iife',write:false,nodePaths:[path.join(deps,'node_modules')],
    define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'},logLevel:'silent',
    plugins:[{name:'isolate-operational-pages',setup(builder) {
      builder.onResolve({filter:/.*/}, args => {
        if (args.path === 'qa:fixture') return {path:fixture};
        const projectImport = args.importer.startsWith(src) || args.importer === 'qa-entry.jsx' || args.importer.endsWith('qa-entry.jsx');
        if (!projectImport || (!args.path.startsWith('.') && args.path !== 'react-router-dom')) return;
        const target = path.resolve(args.resolveDir,args.path);
        const rel = path.relative(src,target).replaceAll('\\','/').replace(/\.(jsx?|tsx?)$/,'');
        if (real.has(rel)) return;
        const importer = fs.readFileSync(args.importer,'utf8');
        const imports = parser.parse(importer,{sourceType:'module',plugins:['jsx']}).program.body
          .filter(n => n.type === 'ImportDeclaration' && n.source.value === args.path);
        const keys = new Set(imports.flatMap(n => n.specifiers.map(k => k.type === 'ImportDefaultSpecifier' ? 'default' : k.imported.name)));
        const adapter = args.importer + '|' + args.path;
        adapterExports.set(adapter,{keys,slug:path.basename(args.path)});
        return {path:adapter,namespace:'qa-stub'};
      });
      builder.onLoad({filter:/.*/,namespace:'qa-stub'},args => {
        const {keys,slug}=adapterExports.get(args.path);
        return {contents:"import {getAdapter} from 'qa:fixture';\n" + [...keys].map(k => k === 'default'
          ? 'export default getAdapter('+JSON.stringify(slug)+');'
          : 'export const '+k+'=getAdapter('+JSON.stringify(k)+');').join('\n')};
      });
    }}],
  });
  return buildResult.outputFiles[0].text;
}

test('four real operational pages with isolated synthetic data and a non-Eastern browser', {timeout:120000}, async t => {
  const bundle = await compile();
  const browser = await chromium.launch({headless:true,executablePath:process.env.NDASH_CHROME || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({timezoneId:'Asia/Tokyo', serviceWorkers:'block'});
  const external = [];
  await context.route('**/*',route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://ops.example.test') { external.push(url.origin); return route.abort(); }
    if (url.pathname === '/app.js') return route.fulfill({body:bundle,contentType:'application/javascript'});
    return route.fulfill({body:'<div id="root"></div><script src="/app.js"></script>',contentType:'text/html'});
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',e => {errors.push(e.message); console.error('Browser exception:',e.message);});
  await page.clock.setFixedTime(new Date('2026-03-08T03:30:00Z'));
  async function visit(name) {
    await page.goto('https://ops.example.test/'+name);
    await page.waitForFunction(() => Boolean(window.qa?.businessDate));
  }
  async function visible(text) {
    await page.getByText(text,{exact:false}).first().waitFor({timeout:5000});
  }
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('daily-entries-updated')));
  await t.test('EOD date defaults, attestation maximum, and both DST midnight boundaries', async () => {
    await visit('daily-entry-form');
    assert.equal(await page.locator('input[type=date]').first().inputValue({timeout:5000}), '2026-03-07');
    await page.getByRole('button',{name:'Office Daily Review / Attestation'}).click();
    const date=page.locator('input[type=date]').first();
    assert.equal(await date.inputValue(), '2026-03-07');
    assert.equal(await date.getAttribute('max'), '2026-03-07');
    const dates=await page.evaluate(() => [
      '2026-03-08T04:59:59Z','2026-03-08T05:00:00Z','2026-03-08T07:00:00Z','2026-03-09T03:59:59Z','2026-03-09T04:00:00Z',
      '2026-11-01T03:59:59Z','2026-11-01T04:00:00Z','2026-11-01T06:00:00Z','2026-11-02T04:59:59Z','2026-11-02T05:00:00Z'
    ].map(t => qa.businessDate(new Date(t))));
    assert.deepEqual(dates,['2026-03-07','2026-03-08','2026-03-08','2026-03-08','2026-03-09','2026-10-31','2026-11-01','2026-11-01','2026-11-01','2026-11-02']);
  });
  await t.test('Huddle date and office reach workflow, prefill and previous weekday EOD reads',async () => {
    await visit('daily-morning-huddle');
    const date=page.locator('input[type=date]').first();
    assert.equal(await date.inputValue({timeout:5000}), '2026-03-07');
    await visible('No visible EOD entries for the previous weekday');
    await visible('Prefill source sync: Unavailable');
    await page.evaluate(() => {qa.stamp='2026-10-30T14:15:00Z';qa.prefillWarnings=['Production data unavailable: synthetic','Collections data unavailable: synthetic'];});
    await date.fill('2026-11-02');
    await visible('10:15 AM EDT');
    const valueAfterLabel = label => page.getByText(label,{exact:true}).locator('..').locator('div').first().innerText();
    assert.equal(await valueAfterLabel('MTD Net Production Actual'),'—');
    assert.equal(await valueAfterLabel('Monthly Production Goal'),'$95');
    await page.waitForFunction(() => qa.calls.some(c => c.method==='getHuddlePrefill' && c.args[0].date==='2026-11-02'));
    const calls = await page.evaluate(() => qa.calls);
    assert(calls.some(c=>c.method==='getOrCreateHuddleForDate' && c.args[0]==='synthetic-a' && c.args[2]==='2026-11-02'));
    assert(calls.some(c=>c.table==='daily_entries' && c.operations.some(f=>f[1]==='entry_date' && f[2]==='2026-10-30') && c.operations.some(f=>f[1]==='office_id' && f[2]==='synthetic-a')));
    await page.evaluate(() => qa.eodFail=true); await refresh(); await visible('Previous weekday EOD data unavailable');
    await page.evaluate(() => {qa.prefillCoverage={basis:'oldest_completed_incremental_cache_scan',metrics:{new_patients_today:{coverage:'reported'}}};});
    await date.fill('2026-11-04');await visible('Oldest completed report source scan');await visible('Count from the completed appointment source scan');
    assert.equal(await valueAfterLabel("Today's New Patients"),'0');
    await page.evaluate(() => {qa.stamp=null;qa.prefillCoverage.metrics.new_patients_today.coverage='unavailable';});
    await date.fill('2026-11-05');await visible('Today’s count is unavailable');await visible('Oldest completed report source scan: Unavailable');
    assert.equal(await valueAfterLabel("Today's New Patients"),'—');
    await page.evaluate(() => qa.prefillWrongOffice=true);
    await date.fill('2026-11-03');
    await visible('The source did not return a report for this office and date');
    assert(!await page.getByText('10:15 AM EDT',{exact:false}).count());
  });
  await t.test('Overview source, office, real timestamp, absence, failure, loading and recovery',async () => {
    await visit('executive-overview');
    await visible('No visible huddle today');
    await visible('0 submitted or approved today');
    await page.evaluate(() => {qa.huddles=[{office_id:'synthetic-a',huddle_date:'2026-03-07',status:'submitted',updated_at:'2026-03-07T16:45:00Z',
      huddle_provider_blocks:[{scheduled_today:0,daily_goal:null}],huddle_checklist_items:[{section:'front_desk',completed:true}]}];});
    await refresh(); await visible('1 submitted or approved today'); await visible('11:45 AM EST');
    await visible('Daily goal unavailable'); await visible('100%');
    const queries=await page.evaluate(() => qa.calls.filter(row=>row.table==='huddles'));
    assert(queries.length>0 && queries.every(q=>q.operations.some(f=>f[1]==='huddle_date' && f[2]==='2026-03-07') && q.operations.some(f=>f[1]==='office_id' && f[2].join(',')==='synthetic-a')));
    await page.evaluate(() => { qa.hold=new Promise(resolve=>qa.unhold=resolve); }); await refresh(); await visible('Loading huddles');
    // A second refresh completes before the held first request. The earlier event cannot restore old data.
    await page.evaluate(() => {qa.hold=null;qa.huddles=[];});
    await refresh(); await visible('No visible huddle today');
    await page.evaluate(() => qa.unhold()); await visible('0 submitted or approved today');
    assert(!await page.getByText('11:45 AM EST',{exact:false}).count());
    await page.evaluate(() => {qa.huddles=[{office_id:'synthetic-a',huddle_date:'2026-03-07',status:'submitted',updated_at:'2026-03-07T16:45:00Z',
      huddle_provider_blocks:[],huddle_checklist_items:[]}];});
    await page.evaluate(() => {qa.huddlesFail=true;qa.eodFail=true;}); await refresh(); await visible('Huddle count unavailable');
    await visible('Scheduled production unavailable'); assert(!await page.getByText('11:45 AM EST',{exact:false}).count());
    assert(!await page.getByText('All clear',{exact:false}).count());
    await page.evaluate(() => {qa.huddlesFail=false;qa.huddles[0].office_id='outside-assignment';}); await refresh(); await visible('Huddle count unavailable');
    await page.evaluate(() => {qa.huddles[0].office_id='synthetic-a';qa.huddles[0].status='draft';}); await refresh(); await visible('0 submitted or approved today');await visible('draft');
  });
  await t.test('Office Performance identifies collections failure and recovers real zero',async () => {
    await visit('office-performance'); await visible('Verified via Dentrix Ascend');
    await page.evaluate(() => {qa.collectionsFail=true;});await refresh();
    await visible('Dentrix Ascend data unavailable');await visible('collections summary');await visible('Collections unavailable for Mar 2026');
    assert(!await page.getByText('Verified via Dentrix Ascend',{exact:true}).count());
    await page.evaluate(() => {qa.collectionsFail=false;});await refresh();await visible('Verified via Dentrix Ascend');
    assert(!await page.getByText('Collections unavailable for Mar 2026',{exact:false}).count());
    const calls = await page.evaluate(() => qa.calls.filter(c=>c.method==='getCollections'));
    assert(calls.length>0 && calls.every(c=>c.args[2]==='synthetic-location'));
  });
  await t.test('unknown or absent office mappings never trigger the production summary as all offices',async () => {
    for (const scope of ['unmapped','none']) {
      await visit('executive-overview?offices='+scope);
      if (scope==='unmapped') {
        await visible('Group-Wide Office Summary');
        assert.match(await page.getByText('Group-Wide Office Summary',{exact:true}).locator('../..').innerText(),/Unmapped Synthetic Office[\s\S]*Unavailable/);
      } else {
        await visible('No offices available');
        assert.equal(await page.evaluate(()=>qa.calls.filter(c=>c.table==='huddles').length),0);
      }
      assert.equal(await page.evaluate(()=>qa.calls.filter(c=>['getProduction','getProviderPerformance'].includes(c.method)).length),0);
      assert.equal(await page.evaluate(()=>qa.lastCombined.enabled),false);
    }
  });
  await t.test('duplicate local submission alerts collapse and a later resubmission is distinct',async () => {
    const rows=await page.evaluate(async () => {
      const input={officeName:'Synthetic Office',huddleDate:'2026-03-07',viewerId:'synthetic-user',huddleId:'synthetic-huddle',submittedAt:'2026-03-07T15:00:00Z'};
      await Promise.all([qa.notifyHuddleSubmitted(input),qa.notifyHuddleSubmitted(input)]);
      await qa.notifyHuddleSubmitted({...input,submittedAt:'2026-03-07T16:00:00Z'});
      await qa.notifyHuddleSubmitted({...input,viewerId:null});
      return qa.getStoredNotifications().filter(n=>n.type==='huddle_submitted').map(n=>n.tag);
    });
    assert.equal(new Set(rows).size,2);assert.equal(rows.length,2);
  });
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
});
