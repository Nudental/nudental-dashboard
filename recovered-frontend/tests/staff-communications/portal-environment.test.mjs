// Portal origin and QA frame-src: production fixed; QA only the named synthetic
// QA communications service, or none. Offline; synthetic configuration values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');
const stubs = path.join(here, 'stubs.jsx');
const envStub = path.join(here, 'portal-env-stub.js');

async function bundle(contents, { stubEnv }) {
  const out = await esbuild.build({
    stdin: { contents, resolveDir: src, loader: 'jsx', sourcefile: 'entry.jsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => {
      if (a.importer === stubs || a.importer === envStub || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
      if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
      if (stubEnv && /config\/dashboardEnvironment$/.test(a.path)) return { path: envStub };
      if (/contexts\/AuthContext$|contexts\/OfficeContext$|^react-router-dom$|hooks\/useRbacGuard$|lib\/supabase$/.test(a.path)) return { path: stubs };
      return undefined;
    }); } }], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'portal-')), 'entry.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href + '?' + Math.random());
}

const policy = await bundle("export * from './config/environmentPolicy'; export { buildQaHeaders } from './config/qaHeaders';", { stubEnv: false });
const REF = 'abcdefghijklmnopqrst'; // synthetic, valid-looking, not a real project
const qa = (extra = {}) => ({ VITE_APP_ENV: 'qa', VITE_QA_SUPABASE_PROJECT_REF: REF, VITE_SUPABASE_URL: `https://${REF}.supabase.co`,
  VITE_QA_API_ORIGIN: policy.QA_API_ORIGIN, VITE_SUPABASE_ANON_KEY: 'synthetic', VITE_ASCEND_API_KEY: 'synthetic', ...extra });

test('production portal origin is fixed and cannot be redirected by QA settings', () => {
  assert.equal(policy.resolveDashboardEnvironment({}).portalOrigin, 'https://api.nudashboard.com');
  assert.throws(() => policy.resolveDashboardEnvironment({ VITE_QA_PORTAL_ORIGIN: policy.QA_PORTAL_ORIGIN }), /QA configuration cannot be used in production/);
});

test('QA: no portal unless the build names exactly the synthetic QA communications service', () => {
  assert.equal(policy.resolveDashboardEnvironment(qa(), policy.QA_FRONTEND_HOST).portalOrigin, null);
  assert.equal(policy.resolveDashboardEnvironment(qa({ VITE_QA_PORTAL_ORIGIN: policy.QA_PORTAL_ORIGIN }), policy.QA_FRONTEND_HOST).portalOrigin, policy.QA_PORTAL_ORIGIN);
  for (const bad of ['https://api.nudashboard.com', 'http://nudashboard-qa-api.nuholdingllc.com', `${policy.QA_PORTAL_ORIGIN}/x`,
    `${policy.QA_PORTAL_ORIGIN}?a=1`, 'https://nudashboard-qa-api.nuholdingllc.com.evil.invalid', 'https://user@nudashboard-qa-api.nuholdingllc.com']) {
    assert.throws(() => policy.resolveDashboardEnvironment(qa({ VITE_QA_PORTAL_ORIGIN: bad }), policy.QA_FRONTEND_HOST), /portal|origin/i, bad);
  }
});

const csp = (headers) => { const line = headers.split('\n').find((l) => l.includes('Content-Security-Policy:')); return line.slice(line.indexOf(': ') + 2).split('; '); };
test('QA headers: frame-src is the exact QA service when named, otherwise none; nothing else widened', () => {
  const unset = csp(policy.buildQaHeaders(qa()));
  assert.ok(unset.includes("frame-src 'none'"));
  const set = csp(policy.buildQaHeaders(qa({ VITE_QA_PORTAL_ORIGIN: policy.QA_PORTAL_ORIGIN })));
  assert.ok(set.includes(`frame-src ${policy.QA_PORTAL_ORIGIN}`));
  assert.equal(set.filter((d) => d.startsWith('frame-src')).length, 1);
  assert.ok(!set.join(';').includes('api.nudashboard.com'), 'never the production portal');
  assert.deepEqual(set.filter((d) => !d.startsWith('frame-src')), unset.filter((d) => !d.startsWith('frame-src')), 'other directives unchanged');
  assert.ok(set.includes("default-src 'self'") && set.includes("frame-ancestors 'none'"));
});

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/office-texts' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'sessionStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });

const OWNER = { id: 'u-owner', role: 'super_admin' };
const db = () => ({ data: [], error: null });
async function renderWith(origin, props) {
  globalThis.__portalOrigin = origin;
  const page = await bundle("export { default } from './pages/patient-follow-up/index.jsx'; export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';", { stubEnv: true });
  globalThis.__comm = { calls: [], profile: OWNER, user: { id: OWNER.id }, db, office: {}, location: { pathname: '/', search: '', hash: '' } };
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = page.createRoot(c);
  await page.act(async () => { root.render(page.React.createElement(page.default, props)); });
  const frame = c.querySelector('iframe');
  const r = { src: frame ? new URL(frame.getAttribute('src')) : null, unconfigured: Boolean(c.querySelector('#portal-unconfigured')), calls: [...globalThis.__comm.calls] };
  await page.act(async () => root.unmount()); c.remove();
  return r;
}

for (const props of [{ communications: 'office-texts' }, { communications: 'internal-campaigns' }, {}, { officeCalls: true }]) {
  const label = props.communications || (props.officeCalls ? 'office-calls' : 'patient-follow-up');
  test(`${label}: QA without a named portal shows no frame and hands off no session`, async () => {
    const r = await renderWith(null, props);
    assert.equal(r.src, null); assert.ok(r.unconfigured);
    assert.ok(!r.calls.includes('getSession'));
  });
  test(`${label}: QA with the named service frames only that origin`, async () => {
    const r = await renderWith('https://nudashboard-qa-api.nuholdingllc.com', props);
    assert.equal(r.src.origin, 'https://nudashboard-qa-api.nuholdingllc.com');
  });
}
