const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const deps=process.env.NDASH_PARSER_ROOT||path.join(__dirname,'../recovered-frontend');
const React=require(path.join(deps,'node_modules/react'));
const {renderToStaticMarkup}=require(path.join(deps,'node_modules/react-dom/server'));
const parser=require(path.join(deps,'node_modules/@babel/parser'));
const esbuild=require(path.join(deps,'node_modules/esbuild'));
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/components/layout/MainLayout.jsx'),'utf8');
const ast=parser.parse(source,{sourceType:'module',plugins:['jsx']});
const layout=ast.program.body.flatMap(n=>n.type==='VariableDeclaration'?n.declarations:[]).find(n=>n.id.name==='MainLayout').init;
const normalReturn=layout.body.body.filter(n=>n.type==='ReturnStatement').at(-1).argument;
const code=esbuild.transformSync('module.exports='+source.slice(normalReturn.start,normalReturn.end),{loader:'jsx',format:'cjs'}).code;
// The extracted normal layout receives decisions already made by MainLayout's route guards.
function renderLayout(sidebarWidth, financialRoute = null, clinicalPage = 'open') {
  let pageRenders = 0;
  let reportRenders = 0;
  const blank = () => null;
  const module = { exports: {} };
  const userProfile = { id: 'synthetic-office-manager' };
  vm.runInNewContext(code, {
    module, React, sidebarWidth, financialRoute, clinicalPage, userProfile,
    sidebarCollapsed: sidebarWidth === 64,
    showStaffBanner: false, staffBirthdays: [], dismissStaffBanner: blank,
    commandPaletteOpen: false, setCommandPaletteOpen: blank, mobileDrawerOpen: false,
    setMobileDrawerOpen: blank, handleToggleCollapse: blank, showOwnBirthdayModal: false,
    firstName: 'QA', dismissOwnModal: blank,
    OfflineBanner: blank, BirthdayBanner: blank, CommandPalette: blank,
    Header: blank, Sidebar: blank, MobileQuickActionMenu: blank, BirthdayModal: blank,
    Outlet() {
      pageRenders++;
      return React.createElement('section', { 'data-qa-route': 'true' }, 'Synthetic page');
    },
    OfficeMonthlyReport({ title, profile }) {
      assert.equal(profile, userProfile);
      reportRenders++;
      return React.createElement('section', { 'data-qa-monthly': 'true' }, title);
    }
  });
  const html = renderToStaticMarkup(module.exports);
  return { html, pageRenders, reportRenders };
}

for (const width of [64, 240]) {
  test(`Authenticated layout renders one page with sidebar width ${width}`, () => {
    const { html, pageRenders, reportRenders } = renderLayout(width);
    assert.equal(pageRenders, 1, 'Hidden responsive copies still execute the route component');
    assert.equal(reportRenders, 0);
    assert.equal((html.match(/data-qa-route=/g) || []).length, 1);
    assert.ok(html.includes('Synthetic page'));
  });

  test(`Scoped office report renders once with sidebar width ${width}`, () => {
    const { html, pageRenders, reportRenders } = renderLayout(width, { title: 'Office Finance' });
    assert.equal(pageRenders, 0);
    assert.equal(reportRenders, 1);
    assert.ok(html.includes('Office Finance'));
  });

  test(`Restricted manager and clinical pages mount no report with sidebar width ${width}`, () => {
    for (const [financialRoute, clinicalPage] of [['restricted', 'open'], [null, 'restricted']]) {
      const { html, pageRenders, reportRenders } = renderLayout(width, financialRoute, clinicalPage);
      assert.equal(pageRenders, 0);
      assert.equal(reportRenders, 0);
      assert.ok(html.includes('Access denied'));
    }
  });
}
