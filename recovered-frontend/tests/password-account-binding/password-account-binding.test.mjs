// Offline regression tests: password forms stay bound to the account and
// sign-in session that opened them, through actual dispatch.
// Run: PW_TEST_NODE_MODULES=<dir with node_modules> node --test tests/password-account-binding/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHarness, loadApp, settle, setValue, session, profile, USER_A, USER_B } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../src');
const PASSWORD = 'Inert-Test-Pass-1234!'; // synthetic test value, never sent anywhere real

let app;
let h;
const fresh = () => {
  h = createHarness();
  globalThis.__pwHarness = h;
  h.profiles.set(USER_A, profile(USER_A, true));
  h.profiles.set(USER_B, profile(USER_B, false));
  return h;
};
fresh();
const loaded = await loadApp(h);
loaded.harness0 = h;
app = loaded.mod;
test.after(() => { loaded.harness0.closePorts(); loaded.dom.window.close(); });
const { React, createRoot, act, AuthProvider, MemoryRouter, Routes, Route, ChangePassword, AccountSettings, ResetPassword } = app;

// In the app these pages sit under MainLayout, which renders them only once the
// auth gate has resolved. 'gated' mirrors that (unmounts while loading);
// 'latched' keeps a page mounted after first showing it, so a form can be
// tested against account changes while it stays open.
function Gate({ mode, children }) {
  const auth = app.useAuth();
  const seen = React.useRef(false);
  const ready = Boolean(auth.user) && auth.profileGateStatus !== 'loading' && auth.profileGateStatus != null;
  if (mode === 'latched') { if (ready) seen.current = true; return seen.current ? children : null; }
  if (mode === 'gated') return ready ? children : null;
  return children;
}

async function mount(pathname, element, mode = 'gated') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  element = React.createElement(Gate, { mode }, element);
  await act(async () => {
    root.render(React.createElement(AuthProvider, null,
      React.createElement(MemoryRouter, { initialEntries: [pathname] },
        React.createElement(Routes, null,
          React.createElement(Route, { path: pathname.split('?')[0], element }),
          React.createElement(Route, { path: '*', element: React.createElement('div', { id: 'elsewhere' }) })))));
  });
  await settle(act);
  return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

const writes = () => h.requests.filter((r) => r.method === 'PUT' || r.method === 'PATCH');
const text = (c) => c.textContent;

async function fillChangePassword(c) {
  await act(async () => { setValue(c.querySelector('#newPassword'), PASSWORD); setValue(c.querySelector('#confirmPassword'), PASSWORD); });
  await settle(act, 2);
}
async function submitForm(c) {
  await act(async () => { c.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
  await settle(act);
}
async function fillAccountSettings(c) {
  const [n, cf] = c.querySelectorAll('input[type=password]');
  await act(async () => { setValue(n, PASSWORD); setValue(cf, PASSWORD); });
  await settle(act, 2);
}
async function clickUpdate(c) {
  const btn = [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Update Password');
  await act(async () => { btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  await settle(act);
}

// ── Forced Change Password ────────────────────────────────────────────────
const CP = () => React.createElement(ChangePassword);
const AS = () => React.createElement(AccountSettings);
const RP = () => React.createElement(ResetPassword);
const event = async (next, name) => { await act(async () => { h.setSession(next, name); }); await settle(act); };

test('change-password: normal update sends PUT and profile PATCH with the opening session only', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP());
  await fillChangePassword(v.container);
  const otpBefore = h.otpChecks;
  await submitForm(v.container);
  const w = writes();
  assert.deepEqual(w.map((r) => [r.method, r.path, r.sub, r.sessionId]), [
    ['PUT', '/auth/v1/user', USER_A, 'sess-a1'],
    ['PATCH', '/rest/v1/user_profiles', USER_A, 'sess-a1'],
  ]);
  assert.deepEqual(w[0].body, { password: PASSWORD });
  assert.match(w[1].search, new RegExp(`id=eq\\.${USER_A}`));
  assert.equal(h.profiles.get(USER_A).must_change_password, false);
  assert.match(text(v.container), /Password Updated/);
  assert.equal(h.otpChecks, otpBefore, 'confirmation is shown before the OTP check');
  const go = [...v.container.querySelectorAll('button')].find((x) => /Go to Dashboard Now/.test(x.textContent));
  await act(async () => { go.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  await settle(act);
  assert.ok(h.otpChecks > otpBefore, 'OTP check runs when the confirmation ends');
  assert.ok(v.container.querySelector('#elsewhere'), 'then leaves for the dashboard');
  await v.unmount();
});

test('change-password: a confirmation shown for A disappears when B signs in, even if the page stays mounted', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP(), 'latched');
  await fillChangePassword(v.container);
  await submitForm(v.container);
  assert.match(text(v.container), /Password Updated/);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  assert.doesNotMatch(text(v.container), /Password Updated/, 'B never inherits A\'s confirmation');
  const otp = h.otpChecks;
  assert.equal([...v.container.querySelectorAll('button')].some((b) => /Go to Dashboard Now/.test(b.textContent)), false);
  assert.equal(h.otpChecks, otp);
  await v.unmount();
});

test('change-password: shared client silently switched to another account before submit sends nothing', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP());
  await fillChangePassword(v.container);
  h.setSession(session(USER_B, 'sess-b1'), null); // another tab replaced storage; no event processed yet
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.equal(h.profiles.get(USER_A).must_change_password, true);
  await v.unmount();
});

test('change-password: open form stays bound to A after a delivered sign-in event for B', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP(), 'latched');
  await fillChangePassword(v.container);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  assert.ok(v.container.querySelector('form'), 'form is still open');
  await submitForm(v.container);
  assert.equal(writes().length, 0, 'never binds the open form to B');
  await submitForm(v.container);
  assert.equal(writes().length, 0, 'still invalid on a second attempt');
  await v.unmount();
  const fresh2 = await mount('/change-password', CP(), 'latched');  // a clean new form for B works
  await fillChangePassword(fresh2.container);
  h.profiles.get(USER_B).must_change_password = true;
  await submitForm(fresh2.container);
  assert.deepEqual(writes().map((r) => [r.method, r.sub]), [['PUT', USER_B], ['PATCH', USER_B]]);
  await fresh2.unmount();
});

test('change-password: open form is invalidated by same-user sign-out and re-login', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP(), 'latched');
  await fillChangePassword(v.container);
  await event(null, 'SIGNED_OUT');
  await event(session(USER_A, 'sess-a1'), 'SIGNED_IN'); // same UUID, even the same session id
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  await v.unmount();
});

test('change-password: switch while PUT is in flight keeps PUT on A and discards the result', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP(), 'latched');
  await fillChangePassword(v.container);
  const put = h.hold('PUT /auth/v1/user');
  await act(async () => { v.container.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
  const sent = await put.arrived;
  assert.equal(sent.sub, USER_A);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  put.release();
  await settle(act);
  const w = writes();
  assert.deepEqual(w.map((r) => [r.method, r.sub]), [['PUT', USER_A]], 'no profile write after the switch');
  assert.equal(h.profiles.get(USER_A).must_change_password, true);
  assert.equal(h.profiles.get(USER_B).must_change_password, false);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  await v.unmount();
});

test('change-password: switch immediately after verification cannot redirect the PUT or the PATCH', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP());
  await fillChangePassword(v.container);
  // Every session read returns A and then another tab silently installs B, so
  // anything that reads the shared session again before sending (or lets the
  // client attach it) would send B. The harness puts A back once a request has
  // been sent, so each step of the flow is exercised under the same race.
  h.restoreOnRequest = h.session;
  h.onGetSession = () => { h.session = session(USER_B, 'sess-b1'); };
  await submitForm(v.container);
  h.onGetSession = null; h.restoreOnRequest = null;
  assert.deepEqual(writes().map((r) => [r.method, r.sub]), [['PUT', USER_A], ['PATCH', USER_A]]);
  await v.unmount();
});

test('change-password: refreshed token of the same sign-in session is accepted and used', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1', 0);
  const v = await mount('/change-password', CP(), 'latched');
  await fillChangePassword(v.container);
  const refreshed = session(USER_A, 'sess-a1', 1);
  await event(refreshed, 'TOKEN_REFRESHED');
  await submitForm(v.container);
  const w = writes();
  assert.equal(w.length, 2);
  assert.ok(w.every((r) => r.token === refreshed.access_token));
  await v.unmount();
});

test('change-password: same user in a different sign-in session (silent) is refused', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', CP());
  await fillChangePassword(v.container);
  h.setSession(session(USER_A, 'sess-a2'), null);
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  await v.unmount();
});

// ── Account Settings ─────────────────────────────────────────────────────
const asReady = () => { fresh(); h.profiles.get(USER_A).must_change_password = false; h.session = session(USER_A, 'sess-a1'); };

test('account-settings: normal update uses the opening session', async () => {
  asReady();
  const v = await mount('/account-settings', AS());
  await fillAccountSettings(v.container);
  await clickUpdate(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.sub, r.sessionId]), [['PUT', '/auth/v1/user', USER_A, 'sess-a1']]);
  assert.match(text(v.container), /updated|success/i);
  await v.unmount();
});

test('account-settings: silent switch before submit sends nothing', async () => {
  asReady();
  const v = await mount('/account-settings', AS());
  await fillAccountSettings(v.container);
  h.setSession(session(USER_B, 'sess-b1'), null);
  await clickUpdate(v.container);
  assert.equal(writes().length, 0);
  assert.match(text(v.container), /sign-in changed before this was sent/);
  await v.unmount();
});

test('account-settings: open form stays bound to A after a delivered sign-in for B and after same-user re-login', async () => {
  asReady();
  const v = await mount('/account-settings', AS(), 'latched');
  await fillAccountSettings(v.container);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  await clickUpdate(v.container);
  assert.equal(writes().length, 0);
  await v.unmount();

  asReady();
  const w2 = await mount('/account-settings', AS(), 'latched');
  await fillAccountSettings(w2.container);
  await event(null, 'SIGNED_OUT');
  await event(session(USER_A, 'sess-a1'), 'SIGNED_IN');
  await fillAccountSettings(w2.container);
  await clickUpdate(w2.container);
  assert.equal(writes().length, 0);
  await w2.unmount();
});

test('account-settings: refreshed token of the same session is accepted', async () => {
  asReady();
  const v = await mount('/account-settings', AS(), 'latched');
  await fillAccountSettings(v.container);
  const refreshed = session(USER_A, 'sess-a1', 1);
  await event(refreshed, 'TOKEN_REFRESHED');
  await clickUpdate(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.token === refreshed.access_token]), [['PUT', true]]);
  await v.unmount();
});

test('account-settings: server errors such as reauthentication_needed and weak_password pass through', async () => {
  for (const [status, body, re] of [
    [400, { code: 'reauthentication_needed', msg: 'Password update requires reauthentication' }, /requires reauthentication/],
    [422, { code: 'weak_password', msg: 'Password is known to be weak', weak_password: { reasons: ['pwned'] } }, /known to be weak/],
  ]) {
    asReady();
    h.putResponse = { status, body };
    const v = await mount('/account-settings', AS());
    await fillAccountSettings(v.container);
    await clickUpdate(v.container);
    assert.equal(writes().length, 1);
    assert.match(text(v.container), re);
    await v.unmount();
  }
});

// ── In-app Reset Password ─────────────────────────────────────────────────
async function fillReset(c) {
  await act(async () => { setValue(c.querySelector('#password'), PASSWORD); setValue(c.querySelector('#confirmPassword'), PASSWORD); });
  await settle(act, 2);
}

test('reset-password: recovery session updates its own account', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY');
  await fillReset(v.container);
  await submitForm(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.sub, r.sessionId]), [['PUT', USER_A, 'sess-rec-a']]);
  assert.match(text(v.container), /Password Updated/);
  await v.unmount();
});

test('reset-password: a later sign-in in another tab is never adopted; nothing is sent', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY');
  await fillReset(v.container);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  assert.match(text(v.container), /sign-in changed/);
  await v.unmount();
});

test('reset-password: an ordinary sign-in during validation never creates a recovery binding', async () => {
  fresh(); h.profiles.get(USER_B).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN'); // no PASSWORD_RECOVERY provenance
  await fillReset(v.container); // the page marks itself valid on SIGNED_IN, as before
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  await v.unmount();
});

test('reset-password: an already signed-in session without force is not a recovery binding', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-a1'), 'SIGNED_IN');
  await fillReset(v.container);
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  await v.unmount();
});

test('reset-password forced: binds the opening session, clears the flag with it, and does not re-run the gate', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/reset-password?force=1', RP(), 'none');
  await fillReset(v.container);
  const otpBefore = h.otpChecks;
  await submitForm(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.sub, r.sessionId]), [
    ['PUT', '/auth/v1/user', USER_A, 'sess-a1'],
    ['PATCH', '/rest/v1/user_profiles', USER_A, 'sess-a1'],
  ]);
  assert.equal(h.profiles.get(USER_A).must_change_password, false);
  assert.equal(h.otpChecks, otpBefore);
  assert.match(text(v.container), /Password Updated/);
  await v.unmount();
});

test('reset-password forced: a later sign-in for B is not adopted', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/reset-password?force=1', RP(), 'none');
  await fillReset(v.container);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.equal(h.profiles.get(USER_A).must_change_password, true);
  await v.unmount();
});

test('reset-password: same recovery session with a refreshed token is accepted', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-rec-a', 0), 'PASSWORD_RECOVERY');
  await fillReset(v.container);
  const refreshed = session(USER_A, 'sess-rec-a', 1);
  await event(refreshed, 'TOKEN_REFRESHED');
  await submitForm(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.token === refreshed.access_token]), [['PUT', true]]);
  await v.unmount();
});

test('reset-password: a second recovery event for B in another tab never replaces the first binding', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY');
  await fillReset(v.container);
  await event(session(USER_B, 'sess-rec-b'), 'PASSWORD_RECOVERY');
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  await v.unmount();
});

test('reset-password: same user in a different sign-in session (silent) is refused', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', RP(), 'none');
  await event(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY');
  await fillReset(v.container);
  h.setSession(session(USER_A, 'sess-a2'), null);
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  await v.unmount();
});

test('reset-password forced: switch immediately after verification cannot redirect the PUT or the PATCH', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/reset-password?force=1', RP(), 'none');
  await fillReset(v.container);
  h.restoreOnRequest = h.session;
  h.onGetSession = () => { h.session = session(USER_B, 'sess-b1'); };
  await submitForm(v.container);
  h.onGetSession = null; h.restoreOnRequest = null;
  const w = writes();
  assert.deepEqual(w[0] && [w[0].method, w[0].sub], ['PUT', USER_A]);
  // B is installed when the flag is cleared, so the helper refuses (fails closed);
  // nothing is ever written with B's session.
  assert.ok(w.every((r) => r.sub === USER_A), 'every write carries A');
  assert.equal(h.profiles.get(USER_B).must_change_password, false);
  await v.unmount();
});

test('reset helper: a session swap right after verification cannot redirect the profile PATCH', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const binding = app.pwHelper.sessionBinding(h.session);
  let first = true;
  h.onGetSession = () => { if (first) { first = false; h.session = session(USER_B, 'sess-b1'); } };
  const r = await app.pwHelper.clearMustChangePasswordWithBinding(app.supabase, binding);
  h.onGetSession = null;
  assert.equal(r.error, null);
  assert.deepEqual(writes().map((x) => [x.method, x.sub]), [['PATCH', USER_A]]);
  assert.equal(h.profiles.get(USER_A).must_change_password, false);
});

// ── Provider-level contract ───────────────────────────────────────────────
test('provider: nonce passes through, old bindings are rejected after sign-out and same-user re-login', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1'); h.profiles.get(USER_A).must_change_password = false;
  let auth;
  const Probe = () => { auth = app.useAuth(); return null; };
  const v = await mount('/probe', React.createElement(Probe));
  const binding = auth.authBinding;
  assert.equal(binding.userId, USER_A);
  assert.equal(binding.sessionId, 'sess-a1');
  let r;
  await act(async () => { r = await auth.updatePasswordBound(binding, PASSWORD, { nonce: '123456' }); });
  assert.equal(r.error, null);
  assert.deepEqual(writes()[0].body, { password: PASSWORD, nonce: '123456' });
  await event(null, 'SIGNED_OUT');
  await event(session(USER_A, 'sess-a1'), 'SIGNED_IN');
  await act(async () => { r = await auth.updatePasswordBound(binding, PASSWORD); });
  assert.equal(r.error.code, 'account_changed');
  await act(async () => { r = await auth.clearMustChangePassword(binding); });
  assert.equal(r.error.code, 'account_changed');
  await act(async () => { r = await auth.clearMustChangePassword(undefined); });
  assert.equal(r.error.code, 'account_changed', 'no binding, no write');
  await act(async () => { r = await auth.updatePasswordBound(null, PASSWORD); });
  assert.equal(r.error.code, 'account_changed', 'no binding, no request');
  assert.equal(writes().length, 1);
  assert.notEqual(auth.authBinding, binding, 'the new sign-in has its own binding');
  await v.unmount();
});

test('provider: a result that returns after the account changed is discarded', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1'); h.profiles.get(USER_A).must_change_password = false;
  let auth;
  const Probe = () => { auth = app.useAuth(); return null; };
  const v = await mount('/probe', React.createElement(Probe), 'latched');
  const binding = auth.authBinding;
  const put = h.hold('PUT /auth/v1/user');
  let pending;
  await act(async () => { pending = auth.updatePasswordBound(binding, PASSWORD); });
  const sent = await put.arrived;
  assert.equal(sent.sub, USER_A);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  put.release();
  let r;
  await act(async () => { r = await pending; });
  assert.equal(r.error?.code, 'account_changed_after_send');
  assert.equal(r.data?.user ?? null, null);
  await v.unmount();
});

// ── Unchanged surfaces and source guards ──────────────────────────────────
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
test('isolated email recovery page and shared client module are byte-identical to the 5685575a baseline', () => {
  assert.equal(sha(path.join(src, 'pages/email-code-recovery/recovery.js')), '0836e9ef15aab717feac7123957f7511dfa55ace7150d2692d74de0856be1eab');
  assert.equal(sha(path.join(src, '../recover-account.html')), '9b307d53b37001a9d8b7eae57ba0b8bffee0d62e43ebe6afcbf55f0924469298');
  assert.equal(sha(path.join(src, 'lib/supabase.js')), '16975553ed1c8ef2ac659167b80c4b94b0c2aee4495f740f497c503f86b30c82');
});

test('no in-app password form calls the shared auth.updateUser', () => {
  for (const f of ['pages/change-password/index.jsx', 'pages/account-settings/index.jsx', 'pages/reset-password/index.jsx', 'pages/reset-password/components/ResetPasswordForm.jsx', 'lib/sessionBoundPassword.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(src, f), 'utf8'), /auth\??\.updateUser\(/, f);
  }
  assert.match(fs.readFileSync(path.join(src, 'pages/email-code-recovery/recovery.js'), 'utf8'), /storageKey: 'nu-password-recovery'/);
});

// ── Control: the pinned SDK behaviour this change avoids ──────────────────
test('control: pinned auth-js updateUser sends whichever session the shared client holds at dispatch', async () => {
  fresh();
  const req = createRequire(path.join(process.env.PW_TEST_NODE_MODULES, 'package.json'));
  const { createClient } = req('@supabase/supabase-js');
  assert.equal(req('@supabase/supabase-js/package.json').version, '2.110.2');
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: (k) => { store.delete(k); } };
  const client = createClient('https://inert.invalid', 'inert-anon-key', { auth: { storage, storageKey: 'ctl', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (...a) => h.fetch(...a) } });
  store.set('ctl', JSON.stringify(session(USER_A, 'sess-a1')));
  await client.auth.getSession();
  store.set('ctl', JSON.stringify(session(USER_B, 'sess-b1'))); // other tab
  await client.auth.updateUser({ password: PASSWORD });
  const put = h.requests.find((r) => r.method === 'PUT');
  assert.equal(put.sub, USER_B, 'the shared client sends the session present at dispatch');
});
