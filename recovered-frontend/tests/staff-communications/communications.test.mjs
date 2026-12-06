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
  "export { isNavItemVisible, ROUTE_TO_NAV } from './config/navConfig'; export { communicationsAccess, communicationsOfficeKey } from './config/communicationsAccess';",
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

test('office keys: only the four known offices map to a portal office', () => {
  assert.equal(nav.communicationsOfficeKey(BRICK), 'brick');
  assert.equal(nav.communicationsOfficeKey('00000000-0000-4000-8000-0000000000aa'), null);
  assert.equal(nav.communicationsOfficeKey(undefined), null);
});

const OFFICES = { [BRICK]: 'Brick', [BARNEGAT]: 'Barnegat', 'b0abcc46-55e8-4529-a28f-eedf41c1d72e': 'Staten Island', '220372a5-afae-49c9-8a0c-f4c0717ff352': 'Eatontown', '00000000-0000-4000-8000-0000000000aa': 'Unknown QA office' };
// Synthetic database: assignment rows per user, active office set, optional failures/delays.
const makeDb = ({ assignments = {}, inactive = [], fail = null, hold = null } = {}) => (q) => {
  if (fail === q.table) return { data: null, error: { message: 'synthetic failure' } };
  let result;
  if (q.table === 'user_office_assignments') {
    const user = q.filters.find(([, k]) => k === 'user_id')[2];
    result = { data: assignments[user] ?? [], error: null };
  } else if (q.table === 'offices') {
    const only = q.filters.find(([op]) => op === 'in')?.[2];
    const ids = Object.keys(OFFICES).filter((id) => !inactive.includes(id) && (!only || only.includes(id)));
    result = { data: ids.map((id) => ({ id, name: OFFICES[id] })).sort((a, b) => a.name.localeCompare(b.name)), error: null };
  } else throw new Error('unexpected table ' + q.table);
  return hold ? hold(q).then(() => result) : result;
};

async function mount(view, { profile, user = profile && { id: profile.id }, search = '', db = makeDb() }) {
  globalThis.__comm = { calls: [], profile, user, db, office: { selectedOfficeId: 'ignored', offices: [], officesLoading: true }, location: { pathname: '/' + view, search, hash: '' } };
  const { React, createRoot, act } = page;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  const settle = async () => { for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  await act(async () => { root.render(React.createElement(page.default, { communications: view })); });
  await settle();
  const read = () => {
    const frame = c.querySelector('iframe');
    return { frame: frame ? new URL(frame.getAttribute('src')) : null, sandbox: frame?.getAttribute('sandbox') ?? null,
      chooser: [...c.querySelectorAll('#communications-office option')].map((o) => o.value),
      denied: c.querySelector('#denied')?.textContent ?? null, text: c.textContent, calls: [...globalThis.__comm.calls] };
  };
  return { read, settle, act, c,
    rerender: async (next) => { Object.assign(globalThis.__comm, next); await act(async () => { root.render(React.createElement(page.default, { communications: view })); }); await settle(); },
    choose: async (key) => { const sel = c.querySelector('#communications-office'); const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set; set.call(sel, key); await act(async () => { sel.dispatchEvent(new window.Event('change', { bubbles: true })); }); await settle(); },
    unmount: async () => { await act(async () => root.unmount()); c.remove(); } };
}
async function render(view, opts) { const m = await mount(view, opts); const r = m.read(); await m.unmount(); return r; }

const TWO = { assignments: { 'u-om': [{ office_id: BARNEGAT, all_offices: false }] } };

for (const view of ['office-texts', 'internal-campaigns']) {
  test(`${view}: one assigned office (profile office) - read-only frame for that office, no chooser, link cannot widen it`, async () => {
    for (const name of ['front', 'back', 'general', 'manager']) {
      const r = await render(view, { profile: P[name], search: '?office=barnegat' });
      assert.ok(r.frame, name);
      assert.equal(r.frame.searchParams.get('office'), 'brick', name);
      assert.equal(r.frame.searchParams.get('access'), 'assigned-read', name);
      assert.equal(r.frame.searchParams.get('view'), view);
      assert.deepEqual(r.chooser, [], name);
      const reads = r.calls.filter((q) => q.table);
      assert.deepEqual(reads.map((q) => q.table), ['user_office_assignments', 'offices'], name);
      assert.deepEqual(reads[0].filters, [['eq', 'user_id', P[name].id]], 'only the user\'s own assignment rows');
    }
  });

  test(`${view}: two assigned offices (profile + assignment) - chooser lists exactly those two and switching moves the frame`, async () => {
    const m = await mount(view, { profile: P.manager, db: makeDb(TWO), search: '?office=eatontown' });
    let r = m.read();
    assert.deepEqual(r.chooser.sort(), ['barnegat', 'brick']);
    assert.equal(r.frame.searchParams.get('office'), 'barnegat', 'first by name');
    await m.choose('brick');
    assert.equal(m.read().frame.searchParams.get('office'), 'brick');
    await m.choose('eatontown'); // not offered; a forged value is ignored
    r = m.read();
    assert.ok(['barnegat', 'brick'].includes(r.frame.searchParams.get('office')));
    await m.unmount();
  });

  test(`${view}: assignment-only user (no profile office) and wildcard grants use only explicit assignments`, async () => {
    const assignmentOnly = { ...P.general, office_id: null };
    let r = await render(view, { profile: assignmentOnly, db: makeDb({ assignments: { 'u-gen': [{ office_id: BARNEGAT, all_offices: false }] } }) });
    assert.equal(r.frame.searchParams.get('office'), 'barnegat'); assert.deepEqual(r.chooser, []);
    // Wildcard (all_offices) rows grant nothing to these roles; only explicit offices count.
    const noPrimary = { ...P.general, office_id: null };
    r = await render(view, { profile: noPrimary, db: makeDb({ assignments: { 'u-gen': [{ office_id: null, all_offices: true }] } }) });
    assert.equal(r.frame, null, 'wildcard alone: no frame'); assert.match(r.denied || '', /assigned office/);
    assert.ok(!r.calls.some((q) => q.table === 'offices'), 'no office read for a wildcard-only grant');
    r = await render(view, { profile: noPrimary, db: makeDb({ assignments: { 'u-gen': [{ office_id: null, all_offices: true }, { office_id: BRICK, all_offices: false }] } }) });
    assert.equal(r.frame.searchParams.get('office'), 'brick', 'wildcard + explicit Brick: Brick only'); assert.deepEqual(r.chooser, []);
    r = await render(view, { profile: P.general, db: makeDb({ assignments: { 'u-gen': [{ office_id: BARNEGAT, all_offices: true }] }, inactive: [BARNEGAT] }) });
    assert.equal(r.frame.searchParams.get('office'), 'brick', 'inactive explicit office excluded; wildcard flag adds nothing'); assert.deepEqual(r.chooser, []);
  });

  test(`${view}: office managers choose only primary + explicit (all_offices false) offices; wildcard/indeterminate rows add nothing`, async () => {
    const EATONTOWN = '220372a5-afae-49c9-8a0c-f4c0717ff352';
    const om = (rows, profile = P.manager) => render(view, { profile, db: makeDb({ assignments: { 'u-om': rows } }) });
    // Positive: primary plus one explicit row.
    let r = await om([{ office_id: BARNEGAT, all_offices: false }]);
    assert.deepEqual(r.chooser.sort(), ['barnegat', 'brick']);
    // Positive: no primary, two explicit rows.
    r = await om([{ office_id: BARNEGAT, all_offices: false }, { office_id: EATONTOWN, all_offices: false }], { ...P.manager, office_id: null });
    assert.deepEqual(r.chooser.sort(), ['barnegat', 'eatontown']);
    assert.equal(r.frame.searchParams.get('access'), 'assigned-read');
    // Negative: a wildcard row's office_id is not an assignment for a manager.
    r = await om([{ office_id: BARNEGAT, all_offices: true }]);
    assert.equal(r.frame.searchParams.get('office'), 'brick'); assert.deepEqual(r.chooser, []);
    // Negative: indeterminate all_offices (null, missing, non-boolean) is ignored.
    for (const row of [{ office_id: BARNEGAT, all_offices: null }, { office_id: BARNEGAT }, { office_id: BARNEGAT, all_offices: 'false' }, { office_id: BARNEGAT, all_offices: 0 }]) {
      r = await om([row]);
      assert.equal(r.frame.searchParams.get('office'), 'brick', JSON.stringify(row)); assert.deepEqual(r.chooser, [], JSON.stringify(row));
    }
    // Negative: no primary and only wildcard/indeterminate rows - denied, no office read.
    r = await om([{ office_id: BARNEGAT, all_offices: true }, { office_id: EATONTOWN, all_offices: null }], { ...P.manager, office_id: null });
    assert.equal(r.frame, null); assert.match(r.denied || '', /assigned office/);
    assert.ok(!r.calls.some((q) => q.table === 'offices'), 'nothing explicit to look up');
    // Mixed: only the explicit row joins the primary.
    r = await om([{ office_id: BARNEGAT, all_offices: true }, { office_id: EATONTOWN, all_offices: false }]);
    assert.deepEqual(r.chooser.sort(), ['brick', 'eatontown']);
    // Other roles unchanged: staff keep their existing row handling.
    r = await render(view, { profile: P.general, db: makeDb({ assignments: { 'u-gen': [{ office_id: BARNEGAT, all_offices: true }] } }) });
    assert.deepEqual(r.chooser.sort(), ['barnegat', 'brick'], 'staff behaviour preserved');
  });

  test(`${view}: no assigned office, only inactive/unknown offices, or a failed read - denied with no frame`, async () => {
    const none = { ...P.front, office_id: null };
    let r = await render(view, { profile: none });
    assert.equal(r.frame, null); assert.match(r.denied || '', /assigned office/);
    assert.ok(!r.calls.some((q) => q.table === 'offices'), 'no office read without an assignment');
    r = await render(view, { profile: P.front, db: makeDb({ inactive: [BRICK] }) });
    assert.equal(r.frame, null); assert.match(r.denied || '', /assigned office/);
    r = await render(view, { profile: { ...P.front, office_id: '00000000-0000-4000-8000-0000000000aa' } });
    assert.equal(r.frame, null);
    for (const table of ['user_office_assignments', 'offices']) {
      r = await render(view, { profile: P.front, db: makeDb({ fail: table }) });
      assert.equal(r.frame, null, table); assert.match(r.denied || '', /could not be verified/, table);
    }
  });

  test(`${view}: switching accounts never shows the previous account's offices or choice`, async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const db = makeDb({ ...TWO, hold: (q) => (q.table === 'user_office_assignments' && q.filters[0][2] === 'u-front' ? gate : Promise.resolve()) });
    const m = await mount(view, { profile: P.manager, db });
    await m.choose('brick');
    assert.equal(m.read().frame.searchParams.get('office'), 'brick');
    // Next account (assigned Barnegat only via profile), whose assignment read is still pending.
    const front = { ...P.front, office_id: BARNEGAT };
    await m.rerender({ profile: front, user: { id: front.id } });
    let r = m.read();
    assert.equal(r.frame, null, 'no frame while the new account\'s offices load'); assert.match(r.text, /Loading/);
    // Profile not yet switched (auth user changed first): held, not the old frame.
    await m.rerender({ profile: P.manager, user: { id: front.id } });
    assert.equal(m.read().frame, null);
    await m.rerender({ profile: front, user: { id: front.id } });
    release(); await m.settle();
    r = m.read();
    assert.equal(r.frame.searchParams.get('office'), 'barnegat');
    assert.deepEqual(r.chooser, []);
    await m.unmount();
  });

  test(`${view}: owner and Ny keep the existing frame exactly and read no assignments`, async () => {
    for (const name of ['owner', 'ny']) {
      const r = await render(view, { profile: P[name], search: '?office=barnegat' });
      assert.equal(r.frame.searchParams.get('office'), 'barnegat', name);
      assert.equal(r.frame.searchParams.get('access'), null, name);
      assert.equal(r.sandbox, 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms');
      assert.deepEqual(r.chooser, []);
      assert.ok(!r.calls.some((q) => q.table), name);
      const all = await render(view, { profile: P[name] });
      assert.equal(all.frame.searchParams.get('office'), 'all', name);
    }
  });

  test(`${view}: everyone else is denied; no frame, no session hand-off, no assignment read`, async () => {
    for (const name of ['nyWrongId', 'inactive', 'unapproved', 'unknownActive', 'admin', 'regional', 'rcm', 'verifier', 'marketing']) {
      const r = await render(view, { profile: P[name] });
      assert.equal(r.frame, null, name);
      assert.ok(r.denied, name);
      assert.ok(!r.calls.some((q) => q.table), name);
    }
  });

  test(`${view}: no frame while the profile loads or belongs to another account`, async () => {
    const stale = await render(view, { profile: P.front, user: { id: 'u-someone-else' } });
    assert.equal(stale.frame, null); assert.equal(stale.denied, null);
    const noProfile = await render(view, { profile: null, user: { id: 'u-front' } });
    assert.equal(noProfile.frame, null);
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
