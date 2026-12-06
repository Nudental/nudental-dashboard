// Offline harness: jsdom + the real pinned supabase-js client on an inert
// in-process transport. Sessions are synthetic unsigned JWTs. Nothing leaves
// the process; there is no real credential, account or server.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const toolchain = process.env.PW_TEST_NODE_MODULES; // directory holding node_modules
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
export const jwt = (sub, sessionId, n = 0) =>
  `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub, session_id: sessionId, role: 'authenticated', exp: 4102444800, iat: 1700000000 + n })}.inert`;
const claims = (token) => {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()); } catch { return null; }
};
export const session = (sub, sessionId, n = 0) => ({
  access_token: jwt(sub, sessionId, n),
  refresh_token: `inert-refresh-${sub}-${sessionId}-${n}`,
  token_type: 'bearer',
  expires_at: 4102444800,
  user: { id: sub, email: `${sub}@inert.invalid` },
});

export const USER_A = '00000000-0000-4000-8000-00000000000a';
export const USER_B = '00000000-0000-4000-8000-00000000000b';

function deferred() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

export function createHarness() {
  const h = {
    session: null,
    listeners: new Set(),
    requests: [],
    otpChecks: 0,
    onGetSession: null,
    restoreOnRequest: null,
    holds: new Map(),
    arrived: new Map(),
    putResponse: null,
    profiles: new Map(),
    setSession(next, event = 'SIGNED_IN') {
      h.session = next;
      if (event) for (const cb of [...h.listeners]) cb(event, next);
    },
    hold(key) { const d = deferred(); h.holds.set(key, d); const a = deferred(); h.arrived.set(key, a); return { release: d.resolve, arrived: a.promise }; },
    async fetch(input, init = {}) {
      const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
      const headers = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined));
      const token = (headers.get('Authorization') || '').replace(/^Bearer /, '');
      const method = (init.method || 'GET').toUpperCase();
      const body = init.body ? JSON.parse(init.body) : null;
      const rec = { method, path: url.pathname, search: decodeURIComponent(url.search), token, sub: claims(token)?.sub ?? null, sessionId: claims(token)?.session_id ?? null, body, accept: headers.get('Accept') };
      h.requests.push(rec);
      if (h.restoreOnRequest) h.session = h.restoreOnRequest;
      const key = `${method} ${url.pathname}`;
      h.arrived.get(key)?.resolve(rec);
      const held = h.holds.get(key);
      if (held) { h.holds.delete(key); await held.promise; }
      const json = (status, payload) => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
      if (!rec.sub) return json(401, { code: 'bad_jwt', msg: 'invalid JWT' });
      if (key === 'PUT /auth/v1/user') {
        if (h.putResponse) return json(h.putResponse.status, h.putResponse.body);
        return json(200, { id: rec.sub, email: `${rec.sub}@inert.invalid`, aud: 'authenticated' }); // server acts for the bearer only
      }
      if (url.pathname === '/rest/v1/user_profiles') {
        const id = /id=eq\.([^&]+)/.exec(rec.search)?.[1];
        const profile = h.profiles.get(id);
        const one = rec.accept === 'application/vnd.pgrst.object+json';
        if (!profile || (method === 'PATCH' && id !== rec.sub)) {
          return one ? json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows', hint: null }) : json(200, []);
        }
        if (method === 'PATCH') Object.assign(profile, body);
        return json(200, one ? { ...profile } : [{ ...profile }]);
      }
      return json(404, { message: 'inert transport: no route' });
    },
  };
  return h;
}

export function profile(id, mustChange = false) {
  return { id, email: `${id}@inert.invalid`, full_name: `Inert ${id.slice(-1).toUpperCase()}`, role: 'staff', status: 'Active', is_active: true, is_approved: true, must_change_password: mustChange };
}

const stub = (name) => path.join(here, 'stubs', name);
const stubPlugin = {
  name: 'pw-stubs',
  setup(build) {
    const map = [
      [/(lib\/|^\.\/)supabase(\.js)?$/, 'supabase.js'],
      [/services\/otpAuthService$/, 'otpAuthService.js'],
      [/config\/ownerRegister$/, 'ownerRegister.js'],
      [/(^|\/)AppIcon$/, 'AppIcon.jsx'],
      [/^idb-keyval$/, 'idb-keyval.js'],
      [/^lucide-react$/, 'lucide-react.js'],
      [/layout\/Breadcrumb$/, 'Breadcrumb.jsx'],
      [/ui\/Button$/, 'Button.jsx'],
      [/ui\/Input$/, 'Input.jsx'],
      [/components\/NotificationPreferences$/, 'Empty.jsx'],
      [/components\/DangerZone$/, 'Empty.jsx'],
      [/hooks\/useHomeNavigation$/, 'useHomeNavigation.js'],
    ];
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.importer.includes(`${path.sep}stubs${path.sep}`) && !args.path.startsWith('@supabase')) return undefined;
      for (const [re, file] of map) if (re.test(args.path)) return { path: stub(file) };
      return undefined;
    });
  },
};

export async function loadApp(harness, {entry = path.join(here, 'app-entry.jsx'), plugins = []} = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://inert.invalid/' });
  const g = globalThis;
  for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Event', 'MouseEvent', 'localStorage', 'sessionStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    Object.defineProperty(g, k, { value: k in dom.window ? dom.window[k] : undefined, configurable: true, writable: true });
  }
  g.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
  g.IS_REACT_ACT_ENVIRONMENT = true;
  // auth-js opens a BroadcastChannel in browser-like globals; Node keeps it
  // alive, so the test process would never exit. Cross-tab events are driven
  // explicitly by the harness instead.
  delete g.BroadcastChannel;
  // React's act() and scheduler post through MessageChannel. Node keeps those
  // ports alive, so the harness records them and closes them after the tests.
  const NativeMessageChannel = g.MessageChannel;
  const ports = [];
  g.MessageChannel = class extends NativeMessageChannel {
    constructor() { super(); ports.push(this.port1, this.port2); }
  };
  harness.closePorts = () => { for (const port of ports.splice(0)) port.close(); };


  g.__pwHarness = harness;
  g.fetch = (...args) => globalThis.__pwHarness.fetch(...args); // the provider's bound PUT uses the global fetch
  const out = await esbuild.build({
    entryPoints: [entry],
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2020',
    jsx: 'automatic', loader: { '.js': 'jsx' }, nodePaths: [path.join(toolchain, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    plugins: [...plugins, stubPlugin], logLevel: 'silent',
  });
  const code = out.outputFiles[0].text;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pw-binding-')), 'app.mjs');
  fs.writeFileSync(file, code);
  const mod = await import(pathToFileURL(file).href);
  return { dom, mod };
}

export async function settle(act, rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

export function setValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

export const pathToFile = pathToFileURL;
