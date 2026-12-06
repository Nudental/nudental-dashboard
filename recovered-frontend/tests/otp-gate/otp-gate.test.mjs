import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createHarness,
  loadApp,
  settle,
  setValue,
  session,
  profile,
  USER_A,
  USER_B,
} from '../password-account-binding/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const realService = path.resolve(here, '../../src/services/otpAuthService.js');
const noop = 'export default function Empty(){return null}';
const stubs = new Map([
  ['dashboardEnvironment', "export const DASHBOARD_API_ORIGIN='https://gateway.inert.invalid'"],
  ['OfficeContext', 'export function useOffice(){return {offices:[]}}'],
  [
    'supplyNotificationService',
    'export function subscribeSupplyNotifications(){globalThis.__pwHarness.subscriptions++} export function unsubscribeSupplyNotifications(){}',
  ],
  [
    'pushNotificationService',
    'export function subscribeOrderNotifications(){globalThis.__pwHarness.subscriptions++} export const subscribeHuddleNotifications=subscribeOrderNotifications; export function unsubscribeOrderNotifications(){} export const unsubscribeHuddleNotifications=unsubscribeOrderNotifications;',
  ],
  ['useBirthdayCheck', 'export default function(){return {staffBirthdays:[]}}'],
  ...[
    'AppIcon',
    'Header',
    'Sidebar',
    'OfflineBanner',
    'MobileQuickActionMenu',
    'CommandPalette',
    'BirthdayModal',
    'BirthdayBanner',
  ].map((n) => [n, noop]),
]);
const plugin = {
  name: 'gate-components',
  setup(build) {
    build.onResolve({ filter: /otpAuthService$/ }, () => ({ path: realService }));
    build.onResolve({ filter: /.*/ }, (a) => {
      const n = a.path.split('/').pop();
      return stubs.has(n) ? { path: n, namespace: 'gate-stubs' } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'gate-stubs' }, (a) => ({
      contents: stubs.get(a.path),
      loader: 'js',
    }));
  },
};
let h;
const base = createHarness();
const { mod, dom } = await loadApp(base, {
  entry: path.join(here, 'entry.jsx'),
  plugins: [plugin],
});
const {
  React,
  createRoot,
  act,
  MemoryRouter,
  Routes,
  Route,
  useLocation,
  MainLayout,
  OtpChallenge,
  ChangePassword,
  AuthProvider,
  ToastProvider,
  useToast,
  YearComparisonProvider,
} = mod;
const el = React.createElement;
function fresh() {
  h = createHarness();
  globalThis.__pwHarness = h;
  h.subscriptions = 0;
  h.otpTraffic = [];
  h.profiles.set(USER_A, profile(USER_A));
  h.profiles.set(USER_B, profile(USER_B));
  const raw = h.fetch;
  h.check = async () => ({ trusted: true });
  h.send = async () => ({ sent: false, reason: 'delivery_failed' });
  h.verify = async () => ({ verified: false, reason: 'wrong_code' });
  h.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname !== 'gateway.inert.invalid') return raw(input, init);
    const op = {
      '/v2/auth/check-trusted-device': 'check',
      '/v2/auth/send-login-otp': 'send',
      '/v2/auth/verify-login-otp': 'verify',
    }[url.pathname];
    assert(op);
    const claims = JSON.parse(
      Buffer.from(new Headers(init.headers).get('Authorization').split('.')[1], 'base64url'),
    );
    h.otpTraffic.push({ op, sub: claims.sub, sid: claims.session_id });
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'include');
    const data = await h[op]();
    return data instanceof Response ? data : Response.json(data);
  };
  return h;
}
function Notifier() {
  const { info, toasts } = useToast();
  return el(
    React.Fragment,
    null,
    el(
      'button',
      { onClick: () => info('Scoped test notice', '', { duration: 0 }) },
      'Test notification',
    ),
    el(
      'span',
      null,
      toasts.map((t) => t.title),
    ),
  );
}
function Location() {
  return el('output', { 'aria-label': 'pathname' }, useLocation().pathname);
}
async function mount() {
  const box = document.createElement('div');
  document.body.appendChild(box);
  const root = createRoot(box);
  await act(async () =>
    root.render(
      el(
        AuthProvider,
        null,
        el(
          ToastProvider,
          null,
          el(Notifier),
          el(
            YearComparisonProvider,
            null,
            el(
              MemoryRouter,
              { initialEntries: ['/'] },
              el(Location),
              el(
                Routes,
                null,
                el(
                  Route,
                  { element: el(MainLayout) },
                  el(Route, { path: '/', element: el('p', null, 'Private report') }),
                  el(Route, { path: '/otp-challenge', element: el(OtpChallenge) }),
                  el(Route, { path: '/change-password', element: el(ChangePassword) }),
                ),
                el(Route, { path: '/login', element: el('p', null, 'Sign-in page') }),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await settle(act);
  return { box, root };
}
async function close({ box, root }) {
  await act(async () => root.unmount());
  box.remove();
}
async function click(box, label) {
  const b = [...box.querySelectorAll('button')].find((x) => x.textContent.trim() === label);
  assert(b, 'missing button ' + label);
  await act(async () => b.click());
  await settle(act);
}
const logged = (id = USER_A, sid = 'session-A') => h.setSession(session(id, sid));
const queries = () =>
  h.requests.filter((r) => r.path === '/rest/v1/monthly_executive_analytics').length;
const denied = (box) => {
  assert.doesNotMatch(box.textContent, /Private report/);
  assert.equal(queries(), 0);
  assert.equal(h.subscriptions, 0);
};
test('only a typed HTTP 200 decision opens the protected layout', async () => {
  for (const data of [
    { trusted: true },
    { trusted: true, reason: 'role_exempt' },
    { trusted: true, reason: 'otp_disabled' },
  ]) {
    fresh();
    h.check = () => data;
    logged();
    const page = await mount();
    assert.match(page.box.textContent, /Private report/);
    assert.equal(queries(), 1);
    await close(page);
  }
});
test('unavailable gateway, missing policy and malformed decisions display a retry without opening the app', async () => {
  for (const answer of [
    () => {
      throw Error('offline');
    },
    () => new Response('', { status: 401 }),
    () => Response.json({ trusted: false, reason: 'otp_policy_unavailable' }, { status: 503 }),
    () => new Response('broken JSON'),
    () => Response.json({ trusted: true }, { status: 201 }),
    () => ({ trusted: 'true' }),
    () => ({ trusted: true, reason: 'api_error' }),
    () => ({ trusted: true, _failOpen: true }),
    () => ({ trusted: false }),
    () => ({ trusted: true, challenge_required: true }),
  ]) {
    fresh();
    h.check = answer;
    logged();
    const page = await mount();
    assert.match(page.box.textContent, /Verification unavailable/);
    denied(page.box);
    assert.deepEqual(
      h.otpTraffic.map((r) => r.op),
      ['check'],
    );
    await close(page);
  }
});
test('retry observes a fresh decision and sign out clears the unavailable screen', async () => {
  fresh();
  h.check = () => null;
  logged();
  const page = await mount();
  denied(page.box);
  h.check = () => ({ trusted: true });
  await click(page.box, 'Retry verification');
  assert.match(page.box.textContent, /Private report/);
  await close(page);
  fresh();
  h.check = () => null;
  logged();
  const second = await mount();
  await click(second.box, 'Sign out');
  assert.match(second.box.textContent, /Sign-in page/);
  assert.doesNotMatch(second.box.textContent, /Private report/);
  await close(second);
});
test('enforced challenge renders in place, sends only on request and never accepts send failures as trust', async () => {
  fresh();
  h.check = () => ({ trusted: false, challenge_required: true });
  logged();
  const page = await mount();
  assert.match(page.box.textContent, /Verify Your Identity/);
  assert.equal(page.box.querySelector('output').textContent, '/otp-challenge');
  denied(page.box);
  assert.deepEqual(
    h.otpTraffic.map((r) => r.op),
    ['check'],
  );
  for (const value of [
    () => {
      throw Error('offline');
    },
    () => ({ sent: false, reason: 'otp_disabled' }),
    () => ({ sent: false, _failOpen: true }),
    () => ({ sent: true, dry_run: true }),
    () => Response.json({ sent: true }, { status: 503 }),
  ]) {
    h.send = value;
    await click(page.box, 'Send Code');
    assert.match(page.box.textContent, /Verify Your Identity/);
    denied(page.box);
  }
  h.send = () => ({ sent: true });
  await click(page.box, 'Send Code');
  assert.match(page.box.textContent, /Enter the code sent to/);
  denied(page.box);
  const digits = page.box.querySelectorAll('input[type=tel]');
  for (const d of digits) {
    await act(async () => setValue(d, '1'));
  }
  await settle(act);
  h.verify = () => ({ verified: true, error: 'wrong_code' });
  await click(page.box, 'Verify Code');
  denied(page.box);
  for (const d of digits) {
    await act(async () => setValue(d, '2'));
  }
  await settle(act);
  h.verify = () => ({ verified: true, device_trusted: false });
  await click(page.box, 'Verify Code');
  assert.match(page.box.textContent, /Private report/);
  await close(page);
});
test('the normal verify response accepts the trusted-cookie duration emitted by the server', async () => {
  fresh();
  h.check = () => ({ trusted: false, challenge_required: true });
  h.verify = () => ({ verified: true, device_trusted: true, trust_days: 90 });
  logged();
  const page = await mount();
  for (const digit of page.box.querySelectorAll('input[type=tel]')) {
    await act(async () => setValue(digit, '2'));
  }
  await click(page.box, 'Verify Code');
  assert.match(page.box.textContent, /Private report/);
  await close(page);
});
test('a late decision belongs only to the original identity and sign-in session', async () => {
  for (const nextId of [USER_B, USER_A]) {
    fresh();
    let release;
    let started = false;
    h.check = () => {
      if (!started) {
        started = true;
        return new Promise((resolve) => {
          release = resolve;
        });
      }
      return null;
    };
    logged();
    const page = await mount();
    assert(started);
    await act(async () => logged(nextId, 'session-B'));
    await settle(act);
    assert.match(page.box.textContent, /Verification unavailable/);
    await act(async () => release({ trusted: true }));
    await settle(act);
    assert.match(page.box.textContent, /Verification unavailable/);
    denied(page.box);
    assert.deepEqual(
      h.otpTraffic.map((v) => v.sid),
      ['session-A', 'session-B'],
    );
    await close(page);
  }
});
test('a silent session replacement cannot apply the old trusted decision', async () => {
  fresh();
  let release;
  h.check = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  logged();
  const page = await mount();
  h.setSession(session(USER_B, 'new-session'), null);
  await act(async () => release({ trusted: true }));
  await settle(act);
  assert.match(page.box.textContent, /Verification unavailable/);
  denied(page.box);
  await close(page);
});
test('late verification after a switch cannot unlock the new session', async () => {
  fresh();
  h.check = () => ({ trusted: false, challenge_required: true });
  logged();
  const page = await mount();
  const digits = page.box.querySelectorAll('input[type=tel]');
  for (const d of digits) {
    await act(async () => setValue(d, '2'));
  }
  let release;
  h.verify = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const button = [...page.box.querySelectorAll('button')].find(
    (x) => x.textContent.trim() === 'Verify Code',
  );
  await act(async () => button.click());
  await settle(act);
  assert(release);
  h.check = () => null;
  await act(async () => logged(USER_B, 'session-B'));
  await settle(act);
  await act(async () => release({ verified: true }));
  await settle(act);
  assert.match(page.box.textContent, /Verification unavailable/);
  denied(page.box);
  await close(page);
});
test('forced password confirmation leads to retry or the challenge without exposing reports', async () => {
  for (const retryAnswer of [{ trusted: true }, { trusted: false, challenge_required: true }]) {
    fresh();
    h.profiles.set(USER_A, profile(USER_A, true));
    h.check = () => null;
    logged();
    const page = await mount();
    const [password, confirmation] = page.box.querySelectorAll('input[type=password]');
    await act(async () => {
      setValue(password, 'Synthetic-Test-Pass-8842!');
      setValue(confirmation, 'Synthetic-Test-Pass-8842!');
    });
    await act(async () =>
      page.box
        .querySelector('form')
        .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })),
    );
    await settle(act);
    assert.match(page.box.textContent, /Password Updated/);
    denied(page.box);
    const go = [...page.box.querySelectorAll('button')].find((x) =>
      /dashboard/i.test(x.textContent),
    );
    assert(go);
    await act(async () => go.click());
    await settle(act);
    assert.match(page.box.textContent, /Verification unavailable/);
    denied(page.box);
    h.check = () => retryAnswer;
    await click(page.box, 'Retry verification');
    if (retryAnswer.trusted) {
      assert.match(page.box.textContent, /Private report/);
      assert.equal(page.box.querySelector('output').textContent, '/');
    } else {
      assert.match(page.box.textContent, /Verify Your Identity/);
      assert.equal(page.box.querySelector('output').textContent, '/otp-challenge');
      denied(page.box);
    }
    await close(page);
  }
});
test('pending and new notifications stay out of an unverified session', async () => {
  fresh();
  logged();
  const page = await mount();
  await click(page.box, 'Test notification');
  assert.match(page.box.textContent, /Scoped test notice/);
  h.check = () => null;
  await act(async () => logged(USER_B, 'session-B'));
  await settle(act);
  await click(page.box, 'Test notification');
  assert.match(page.box.textContent, /Verification unavailable/);
  assert.doesNotMatch(page.box.textContent, /Scoped test notice/);
  h.check = () => ({ trusted: true });
  await click(page.box, 'Retry verification');
  assert.doesNotMatch(page.box.textContent, /Scoped test notice/);
  await close(page);
});
test.after(() => {
  base.closePorts();
  dom.window.close();
});
