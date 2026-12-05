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

async function mount(pathname, element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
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
test('change-password: normal update sends PUT and profile PATCH with the opening session only', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', React.createElement(ChangePassword));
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
  assert.ok(h.otpChecks > otpBefore, 'gate re-runs OTP check after clearing the flag');
  assert.match(text(v.container), /Password Updated|successfully|Redirecting/i);
  await v.unmount();
});

test('change-password: shared client switched to another account before submit sends nothing', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', React.createElement(ChangePassword));
  await fillChangePassword(v.container);
  h.setSession(session(USER_B, 'sess-b1'), null); // another tab replaced storage; no event processed yet
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.match(text(v.container), /sign-in changed before this was sent/);
  assert.equal(h.profiles.get(USER_A).must_change_password, true);
  await v.unmount();
});

test('change-password: switch while PUT is in flight keeps PUT on A and discards the result', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', React.createElement(ChangePassword));
  await fillChangePassword(v.container);
  const put = h.hold('PUT /auth/v1/user');
  let done;
  await act(async () => {
    v.container.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    done = put.arrived;
  });
  const sent = await done;
  assert.equal(sent.sub, USER_A);
  await act(async () => { h.setSession(session(USER_B, 'sess-b1'), 'SIGNED_IN'); });
  await settle(act);
  put.release();
  await settle(act);
  const w = writes();
  assert.deepEqual(w.map((r) => [r.method, r.sub]), [['PUT', USER_A]], 'no profile write after the switch');
  assert.ok(!w.some((r) => r.sub === USER_B), 'nothing written with the new account');
  assert.equal(h.profiles.get(USER_A).must_change_password, true);
  assert.equal(h.profiles.get(USER_B).must_change_password, false);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  assert.match(text(v.container), /sign-in changed while this was saving/);
  await v.unmount();
});

test('change-password: switch immediately after verification cannot redirect the PUT or the PATCH', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', React.createElement(ChangePassword));
  await fillChangePassword(v.container);
  const bSession = session(USER_B, 'sess-b1');
  // Every session read returns A and then another tab silently installs B,
  // so anything that reads the shared session again before sending (or lets
  // the client attach it) would send B. The harness puts A back once a request
  // has been sent, so each step of the flow is exercised under the same race.
  h.restoreOnRequest = h.session;
  h.onGetSession = () => { h.session = bSession; };
  await submitForm(v.container);
  h.onGetSession = null; h.restoreOnRequest = null;
  const w = writes();
  assert.deepEqual(w.map((r) => [r.method, r.sub]), [['PUT', USER_A], ['PATCH', USER_A]]);
  assert.ok(!h.requests.some((r) => r.sub === USER_B && r.method !== 'GET'));
  await v.unmount();
});

test('change-password: refreshed token of the same sign-in session is accepted and used', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1', 0);
  const v = await mount('/change-password', React.createElement(ChangePassword));
  await fillChangePassword(v.container);
  const refreshed = session(USER_A, 'sess-a1', 1);
  await act(async () => { h.setSession(refreshed, 'TOKEN_REFRESHED'); });
  await settle(act);
  await submitForm(v.container);
  const w = writes();
  assert.equal(w.length, 2);
  assert.ok(w.every((r) => r.token === refreshed.access_token));
  await v.unmount();
});

test('change-password: same user in a different sign-in session is refused', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/change-password', React.createElement(ChangePassword));
  await fillChangePassword(v.container);
  h.setSession(session(USER_A, 'sess-a2'), null);
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.match(text(v.container), /sign-in changed before this was sent/);
  await v.unmount();
});

// ── Account Settings ─────────────────────────────────────────────────────
test('account-settings: normal update uses the opening session', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false; h.session = session(USER_A, 'sess-a1');
  const v = await mount('/account-settings', React.createElement(AccountSettings));
  await fillAccountSettings(v.container);
  await clickUpdate(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.path, r.sub, r.sessionId]), [['PUT', '/auth/v1/user', USER_A, 'sess-a1']]);
  assert.match(text(v.container), /updated|success/i);
  await v.unmount();
});

test('account-settings: switch before submit sends nothing', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false; h.session = session(USER_A, 'sess-a1');
  const v = await mount('/account-settings', React.createElement(AccountSettings));
  await fillAccountSettings(v.container);
  h.setSession(session(USER_B, 'sess-b1'), null);
  await clickUpdate(v.container);
  assert.equal(writes().length, 0);
  assert.match(text(v.container), /sign-in changed before this was sent/);
  await v.unmount();
});

test('account-settings: server errors such as reauthentication_needed and weak_password pass through', async () => {
  for (const [status, body, re] of [
    [400, { code: 'reauthentication_needed', msg: 'Password update requires reauthentication' }, /requires reauthentication/],
    [422, { code: 'weak_password', msg: 'Password is known to be weak', weak_password: { reasons: ['pwned'] } }, /known to be weak/],
  ]) {
    fresh(); h.profiles.get(USER_A).must_change_password = false; h.session = session(USER_A, 'sess-a1');
    h.putResponse = { status, body };
    const v = await mount('/account-settings', React.createElement(AccountSettings));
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
  const v = await mount('/reset-password', React.createElement(ResetPassword));
  await act(async () => { h.setSession(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY'); });
  await settle(act);
  await fillReset(v.container);
  await submitForm(v.container);
  assert.deepEqual(writes().map((r) => [r.method, r.sub, r.sessionId]), [['PUT', USER_A, 'sess-rec-a']]);
  assert.match(text(v.container), /Password Updated/);
  await v.unmount();
});

test('reset-password: a later sign-in in another tab is never adopted; nothing is sent', async () => {
  fresh(); h.profiles.get(USER_A).must_change_password = false;
  const v = await mount('/reset-password', React.createElement(ResetPassword));
  await act(async () => { h.setSession(session(USER_A, 'sess-rec-a'), 'PASSWORD_RECOVERY'); });
  await settle(act);
  await fillReset(v.container);
  await act(async () => { h.setSession(session(USER_B, 'sess-b1'), 'SIGNED_IN'); });
  await settle(act);
  await submitForm(v.container);
  assert.equal(writes().length, 0);
  assert.doesNotMatch(text(v.container), /Password Updated/);
  assert.match(text(v.container), /changed/);
  await v.unmount();
});

test('reset-password forced: clears the flag with the same session and does not re-run the gate', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mount('/reset-password?force=1', React.createElement(ResetPassword));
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

// ── Provider-level contract ───────────────────────────────────────────────
test('provider: nonce passes through, old bindings are rejected after sign-out and same-user re-login', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1'); h.profiles.get(USER_A).must_change_password = false;
  let auth;
  const Probe = () => { auth = app.useAuth(); return null; };
  const v = await mount('/probe', React.createElement(Probe));
  let binding;
  await act(async () => { binding = await auth.captureAuthBinding(); });
  assert.equal(binding.userId, USER_A);
  assert.equal(binding.sessionId, 'sess-a1');
  let r;
  await act(async () => { r = await auth.updatePasswordBound(binding, PASSWORD, { nonce: '123456' }); });
  assert.equal(r.error, null);
  assert.deepEqual(writes()[0].body, { password: PASSWORD, nonce: '123456' });
  await act(async () => { h.setSession(null, 'SIGNED_OUT'); });
  await settle(act);
  await act(async () => { h.setSession(session(USER_A, 'sess-a1'), 'SIGNED_IN'); }); // same UUID and even same session id
  await settle(act);
  await act(async () => { r = await auth.updatePasswordBound(binding, PASSWORD); });
  assert.equal(r.error.code, 'account_changed');
  await act(async () => { r = await auth.clearMustChangePassword(binding); });
  assert.equal(r.error.code, 'account_changed');
  await act(async () => { r = await auth.clearMustChangePassword(undefined); });
  assert.equal(r.error.code, 'account_changed', 'no binding, no write');
  assert.equal(writes().length, 1);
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
  for (const f of ['pages/change-password/index.jsx', 'pages/account-settings/index.jsx', 'pages/reset-password/index.jsx', 'pages/reset-password/components/ResetPasswordForm.jsx']) {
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
