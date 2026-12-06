// Office Texts / Internal Campaigns: assigned-office read-only access for staff
// and office managers (Dr.G's approved QA plan). Offline, inert, synthetic.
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

const plugin = { name: 'comm-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.importer === stubs || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (/^(react|react-dom|scheduler)(\/|$)/.test(a.path)) return undefined;
    if (/contexts\/AuthContext$|contexts\/OfficeContext$|^react-router-dom$|hooks\/useRbacGuard$|lib\/supabase$/.test(a.path)) return { path: stubs };
    return undefined;
  });
} };

async function bundle(contents, resolveDir) {
  const out = await esbuild.build({
    stdin: { contents, resolveDir, loader: 'jsx', sourcefile: 'entry.jsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [plugin], logLevel: 'silent',
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'comm-')), 'entry.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/office-texts' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'sessionStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// React's scheduler keeps MessageChannel ports open; close them so the run exits.
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });

const nav = await bundle(
  "export { isNavItemVisible, ROUTE_TO_NAV } from './config/navConfig'; export { communicationsAccess, assignedCommunicationsOffice } from './config/communicationsAccess';",
  src);
const page = await bundle(
  "export { default } from './pages/patient-follow-up/index.jsx'; export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';",
  src);

const BRICK = '54626997-57c2-4934-8743-1dabb4d176f4';
const BARNEGAT = '1c719b5b-fd77-4da8-a1b9-2209f1cea63e';
const NY = '2954e9e7-9b8a-4ed3-a624-71f91c36d2c3';
const ok = { is_active: true, is_approved: true };
const P = {
  owner: { id: 'u-owner', role: 'super_admin', email: 'owner@example.invalid' },
  ny: { id: NY, role: 'regional_manager', email: 'NY@thenudental.com' },
  nyWrongId: { id: 'u-other', role: 'regional_manager', email: 'ny@thenudental.com' },
  front: { id: 'u-front', role: 'staff', job_title: 'Front Desk', office_id: BRICK, ...ok },
  back: { id: 'u-back', role: 'staff', job_title: 'Dental Assistant', office_id: BRICK, ...ok },
  general: { id: 'u-gen', role: 'staff', office_id: BRICK, ...ok },
  manager: { id: 'u-om', role: 'office_manager', office_id: BRICK, ...ok },
  inactive: { id: 'u-in', role: 'staff', office_id: BRICK, is_active: false, is_approved: true },
  unapproved: { id: 'u-un', role: 'office_manager', office_id: BRICK, is_active: true, is_approved: false },
  unknownActive: { id: 'u-unk', role: 'staff', office_id: BRICK },
  admin: { id: 'u-admin', role: 'admin', ...ok },
  regional: { id: 'u-rm', role: 'regional_manager', email: 'rm@example.invalid', ...ok },
  rcm: { id: 'u-rcm', role: 'regional_clinical_manager', ...ok },
  verifier: { id: 'u-iv', role: 'insurance_verifier', ...ok },
  marketing: { id: 'u-mk', role: 'marketing', ...ok },
};

test('access rule: owner and Ny full; active approved staff and office managers assigned; everyone else none', () => {
  const expected = { owner: 'full', ny: 'full', front: 'assigned', back: 'assigned', general: 'assigned', manager: 'assigned' };
  for (const [name, profile] of Object.entries(P)) {
    assert.equal(nav.communicationsAccess(profile), expected[name] ?? null, name);
  }
  assert.equal(nav.communicationsAccess(null), null);
});

test('menu: both pages show for owner, Ny and assigned staff/managers; hidden for the rest, whatever their grants', () => {
  for (const id of ['office-texts', 'internal-campaigns']) {
    const item = nav.ROUTE_TO_NAV['/' + id];
    assert.ok(item, id);
    for (const name of ['owner', 'ny', 'front', 'back', 'general', 'manager']) {
      assert.equal(nav.isNavItemVisible(item, P[name], () => false), true, `${id} ${name}`);
    }
    for (const name of ['nyWrongId', 'inactive', 'unapproved', 'unknownActive', 'admin', 'regional', 'rcm', 'verifier', 'marketing']) {
      assert.equal(nav.isNavItemVisible(item, P[name], () => true), false, `${id} ${name}`);
    }
  }
});

test('assigned office: only an office in the user\'s own list that maps to a portal office', () => {
  assert.equal(nav.assignedCommunicationsOffice(BRICK, [{ id: BRICK }]), 'brick');
  assert.equal(nav.assignedCommunicationsOffice(BRICK, [{ id: BARNEGAT }]), null);
  assert.equal(nav.assignedCommunicationsOffice('', [{ id: BRICK }]), null);
  assert.equal(nav.assignedCommunicationsOffice('00000000-0000-4000-8000-0000000000aa', [{ id: '00000000-0000-4000-8000-0000000000aa' }]), null);
  assert.equal(nav.assignedCommunicationsOffice(BRICK, null), null);
});

async function render(view, { profile, user = profile && { id: profile.id }, office, search = '' }) {
  globalThis.__comm = { calls: [], profile, user, office: office ?? { selectedOfficeId: BRICK, offices: [{ id: BRICK }], officesLoading: false }, location: { pathname: '/' + view, search, hash: '' } };
  const { React, createRoot, act } = page;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => { root.render(React.createElement(page.default, { communications: view })); });
  const frame = c.querySelector('iframe');
  const result = { frame: frame ? new URL(frame.getAttribute('src')) : null, sandbox: frame?.getAttribute('sandbox') ?? null, denied: c.querySelector('#denied')?.textContent ?? null, text: c.textContent, calls: [...globalThis.__comm.calls] };
  await act(async () => root.unmount()); c.remove();
  return result;
}

for (const view of ['office-texts', 'internal-campaigns']) {
  test(`${view}: staff and office managers get a read-only frame locked to their assigned office`, async () => {
    for (const name of ['front', 'back', 'general', 'manager']) {
      const r = await render(view, { profile: P[name], search: '?office=barnegat' });
      assert.ok(r.frame, name);
      assert.equal(r.frame.searchParams.get('office'), 'brick', `${name}: the link cannot widen the office`);
      assert.equal(r.frame.searchParams.get('access'), 'assigned-read', name);
      assert.equal(r.frame.searchParams.get('view'), view);
    }
  });

  test(`${view}: owner and Ny keep the existing frame exactly (no assigned marker, link office honoured)`, async () => {
    for (const name of ['owner', 'ny']) {
      const r = await render(view, { profile: P[name], search: '?office=barnegat' });
      assert.equal(r.frame.searchParams.get('office'), 'barnegat', name);
      assert.equal(r.frame.searchParams.get('access'), null, name);
      assert.equal(r.sandbox, 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms');
      const all = await render(view, { profile: P[name] });
      assert.equal(all.frame.searchParams.get('office'), 'all', name);
    }
  });

  test(`${view}: everyone else is denied and no frame or session hand-off is created`, async () => {
    for (const name of ['nyWrongId', 'inactive', 'unapproved', 'unknownActive', 'admin', 'regional', 'rcm', 'verifier', 'marketing']) {
      const r = await render(view, { profile: P[name] });
      assert.equal(r.frame, null, name);
      assert.ok(r.denied, name);
    }
  });

  test(`${view}: no frame while the profile or offices load, or when the profile belongs to another account`, async () => {
    const loading = await render(view, { profile: P.front, office: { selectedOfficeId: '', offices: [], officesLoading: true } });
    assert.equal(loading.frame, null); assert.match(loading.text, /Loading/);
    const stale = await render(view, { profile: P.front, user: { id: 'u-someone-else' } });
    assert.equal(stale.frame, null); assert.equal(stale.denied, null);
    const noProfile = await render(view, { profile: null, user: { id: 'u-front' } });
    assert.equal(noProfile.frame, null);
  });

  test(`${view}: an assigned user without a mapped assigned office is denied, never sent 'all'`, async () => {
    for (const office of [{ selectedOfficeId: '', offices: [], officesLoading: false },
      { selectedOfficeId: BARNEGAT, offices: [{ id: BRICK }], officesLoading: false },
      { selectedOfficeId: '00000000-0000-4000-8000-0000000000aa', offices: [{ id: '00000000-0000-4000-8000-0000000000aa' }], officesLoading: false }]) {
      const r = await render(view, { profile: P.front, office });
      assert.equal(r.frame, null, JSON.stringify(office));
      assert.match(r.denied || '', /assigned office/);
    }
  });
}

test('patient follow-up and office calls are unchanged by the communications gate', async () => {
  globalThis.__comm = { calls: [], profile: P.admin, user: { id: P.admin.id }, office: { selectedOfficeId: '', offices: [], officesLoading: true }, location: { pathname: '/patient-follow-up', search: '?office=brick', hash: '' } };
  const { React, createRoot, act } = page;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => { root.render(React.createElement(page.default, {})); });
  const frame = new URL(c.querySelector('iframe').getAttribute('src'));
  assert.equal(frame.pathname, '/social-growth/portal');
  assert.equal(frame.searchParams.get('office'), 'brick');
  assert.equal(frame.searchParams.get('access'), null);
  await act(async () => root.unmount()); c.remove();
});
