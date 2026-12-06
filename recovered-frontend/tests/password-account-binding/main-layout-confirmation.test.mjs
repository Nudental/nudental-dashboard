// Forced Change Password under the real MainLayout gate and providers.
// Inert in-process transport, synthetic users and password, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, loadApp, settle, setValue, session, profile, USER_A, USER_B } from './harness.mjs';

const PASSWORD = 'Inert-Test-Pass-1234!'; // synthetic test value, never sent anywhere real

let h;
const fresh = () => {
  h = createHarness();
  globalThis.__pwHarness = h;
  h.profiles.set(USER_A, profile(USER_A, true));
  h.profiles.set(USER_B, profile(USER_B, true));
  return h;
};
fresh();
const loaded = await loadApp(h);
const h0 = h;
test.after(() => { h0.closePorts(); loaded.dom.window.close(); });
const app = loaded.mod;
const { React, createRoot, act, AuthProvider, MemoryRouter, Routes, Route, ChangePassword, MainLayout,
  OfficeProvider, ToastProvider, ThemeProvider, HelpProvider, YearComparisonProvider } = app;
const e = React.createElement;

// The app's route tree for this flow: /change-password and / under MainLayout,
// with the OTP challenge and login pages outside it (as in Routes.jsx).
async function mountApp() {
  const c = document.createElement('div');
  document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => {
    root.render(e(AuthProvider, null, e(ThemeProvider, null, e(OfficeProvider, null, e(HelpProvider, null, e(ToastProvider, null, e(YearComparisonProvider, null,
      e(MemoryRouter, { initialEntries: ['/change-password'] },
        e(Routes, null,
          e(Route, { element: e(MainLayout) },
            e(Route, { path: '/change-password', element: e(ChangePassword) }),
            e(Route, { path: '/', element: e('div', { id: 'home' }, 'HOME') })),
          e(Route, { path: '/otp-challenge', element: e('div', { id: 'otp' }, 'OTP') }),
          e(Route, { path: '/login', element: e('div', { id: 'login' }, 'LOGIN') }))))))))));
  });
  await settle(act, 12);
  // Records every distinct state of the page: which form node is shown, or what else.
  const form0 = c.querySelector('form');
  const seen = [];
  const note = () => {
    const f = c.querySelector('form');
    const k = f ? (f === form0 ? 'form' : 'NEW form')
      : /Password Updated/.test(c.textContent) ? 'confirmation'
        : c.querySelector('#home') ? 'home' : c.querySelector('#otp') ? 'otp' : c.querySelector('#login') ? 'login' : 'other';
    if (seen[seen.length - 1] !== k) seen.push(k);
  };
  note();
  const mo = new window.MutationObserver(note);
  mo.observe(c, { childList: true, subtree: true, characterData: true });
  return { c, form0, seen, unmount: async () => { mo.disconnect(); await act(async () => root.unmount()); c.remove(); } };
}

async function submitNewPassword(c) {
  await act(async () => { setValue(c.querySelector('#newPassword'), PASSWORD); setValue(c.querySelector('#confirmPassword'), PASSWORD); });
  await settle(act, 2);
  await act(async () => { c.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
  await settle(act, 10);
}
const clickGo = async (c) => {
  const b = [...c.querySelectorAll('button')].find((x) => /Go to Dashboard Now/.test(x.textContent));
  assert.ok(b, 'confirmation has its button');
  await act(async () => { b.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  await settle(act, 10);
};
const event = async (next, name) => { await act(async () => { h.setSession(next, name); }); await settle(act, 10); };
const writes = () => h.requests.filter((r) => r.method === 'PUT' || r.method === 'PATCH').map((r) => [r.method, r.path, r.sub]);

test('MainLayout: trusted device sees a durable confirmation, then the dashboard; the form never remounts', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mountApp();
  assert.ok(v.form0, 'forced form shown under the must_change_password gate');
  const otp0 = h.otpChecks;
  await submitNewPassword(v.c);
  assert.deepEqual(writes(), [['PUT', '/auth/v1/user', USER_A], ['PATCH', '/rest/v1/user_profiles', USER_A]]);
  assert.equal(h.profiles.get(USER_A).must_change_password, false);
  assert.match(v.c.textContent, /Password Updated/);
  assert.equal(h.otpChecks, otp0, 'OTP check waits until the confirmation ends');
  await settle(act, 10);
  assert.match(v.c.textContent, /Password Updated/, 'confirmation is still shown');
  await clickGo(v.c);
  assert.equal(h.otpChecks, otp0 + 1, 'OTP/trusted-device check runs once');
  assert.ok(v.c.querySelector('#home'), 'lands on the dashboard');
  assert.ok(!v.seen.includes('NEW form'), `no fresh form: ${JSON.stringify(v.seen)}`);
  assert.deepEqual(v.seen, ['form', 'confirmation', 'home']);
  await v.unmount();
});

test('MainLayout: the countdown alone finishes the change and reaches the dashboard', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mountApp();
  await submitNewPassword(v.c);
  assert.match(v.c.textContent, /Redirecting to dashboard in/);
  // One tick per act round, so each countdown update commits before the next.
  for (let i = 0; i < 7 && !v.c.querySelector('#home'); i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 1050)); });
    await settle(act, 4);
  }
  assert.ok(v.c.querySelector('#home'));
  assert.deepEqual(v.seen, ['form', 'confirmation', 'home']);
  await v.unmount();
});

test('MainLayout: when OTP is required the confirmation is followed by the OTP challenge, not the dashboard', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mountApp();
  await submitNewPassword(v.c);
  assert.match(v.c.textContent, /Password Updated/);
  h.otpResult = { trusted: false, challenge_required: true, delivery_hint: 'i***@inert.invalid' };
  await clickGo(v.c);
  assert.ok(v.c.querySelector('#otp'), 'sent to /otp-challenge');
  assert.ok(!v.c.querySelector('#home'), 'never reaches the dashboard');
  assert.ok(!v.seen.includes('home') && !v.seen.includes('NEW form'), JSON.stringify(v.seen));
  await v.unmount();
});

test('MainLayout: a new account never inherits the confirmation', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mountApp();
  await submitNewPassword(v.c);
  assert.match(v.c.textContent, /Password Updated/);
  const otp0 = h.otpChecks;
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN'); // B is also forced to change
  assert.doesNotMatch(v.c.textContent, /Password Updated/, 'B never sees A\'s confirmation');
  const f = v.c.querySelector('form');
  assert.ok(f && f !== v.form0, 'B gets its own fresh forced form');
  assert.equal(f.querySelector('#newPassword').value, '');
  assert.equal(h.otpChecks, otp0, 'no OTP check is run for A\'s finished change');
  assert.ok(!v.c.querySelector('#home'));
  assert.equal(h.profiles.get(USER_B).must_change_password, true);
  await v.unmount();
});

test('MainLayout: a new account that is not forced never sees the confirmation either', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1'); h.profiles.get(USER_B).must_change_password = false;
  const v = await mountApp();
  await submitNewPassword(v.c);
  await event(session(USER_B, 'sess-b1'), 'SIGNED_IN');
  assert.doesNotMatch(v.c.textContent, /Password Updated/);
  assert.ok(v.c.querySelector('form'), 'B sees the ordinary change-password form');
  await v.unmount();
});

test('MainLayout: same-user sign-out and re-login drops the confirmation', async () => {
  fresh(); h.session = session(USER_A, 'sess-a1');
  const v = await mountApp();
  await submitNewPassword(v.c);
  assert.match(v.c.textContent, /Password Updated/);
  await event(null, 'SIGNED_OUT');
  await event(session(USER_A, 'sess-a2'), 'SIGNED_IN');
  assert.doesNotMatch(v.c.textContent, /Password Updated/);
  await v.unmount();
});
