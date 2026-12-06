# Password forms bound to the initiating account and sign-in session

**Status:** a source change, offline tests, a hash-pinned adapter for the frozen Pages artifact and a compiled acceptance harness. It is based on `codex/release-5685575a` at `8d197fbb32728084101250d653647d7524ee921a` (frozen entry `5685575a`). Nothing has been deployed. No real credential, password, account or server was used. Production stays on hold.

## Problem

In the pinned `@supabase/auth-js` 2.110.2, `supabase.auth.updateUser()` sends `PUT /auth/v1/user` with whichever session the shared client holds at dispatch (`_updateUser` → `_useSession`). `supabase.from(...)` writes take their bearer token the same way (`fetchWithAuth` → `auth.getSession()`). Another tab can replace the stored session at any time, so three in-app forms could change the password, or clear `must_change_password`, for whichever account was active when the request left:

- forced Change Password (`/change-password`);
- Account Settings → Update Password (`/settings`);
- in-app Reset Password (`/reset-password`, both a recovery link and `?force=1`).

A pre-check followed by a call through the shared session doesn't close this. The SDK control test proves that.

## Design

**One binding per form, frozen when the form opens.**

- **What a binding holds:** the provider principal object, the user id, the JWT `session_id` and the access token.
- **Change Password and Account Settings:** they take `authBinding` from the provider once, through `useState(() => authBinding)`. After that they never rebind.
  - A delivered `SIGNED_IN` for another user leaves the open form unable to submit.
  - So does a same-user sign-out and re-login: the provider creates a new principal object on every sign-in.
  - Every later attempt also fails. Only a clean, newly opened form works for the new sign-in.
- **Reset Password:** the page has its own slot. `beginResetBinding()` runs on mount. `captureResetBinding()` records a binding only from `PASSWORD_RECOVERY`, or for `?force=1` from the `INITIAL_SESSION` the page opened with. The first binding wins.
  - An ordinary sign-in that arrives while the page is still validating never creates a recovery binding.
  - Neither does an already signed-in session without `force`, or a later recovery event in another tab.

**What happens at dispatch:**

- **Who sends the request:** the PUT goes to `{authUrl}/user` through `fetch`, with the binding's own bearer token, never the shared client's.
- **Check before sending:** the shared session is re-read just before sending. Only the same principal, the same user and the same `session_id` pass.
  - A refreshed token for that session is used.
  - Anything else returns `account_changed`, and nothing is sent.
- **After the response:**
  - A response that names a different user id is rejected.
  - If the account changes while the request is in flight, the result is discarded (`account_changed_after_send`).
  - Server errors such as `reauthentication_needed` and `weak_password` pass through unchanged, and an optional `nonce` is forwarded.
- **Forced Change Password confirmation:** the user sees the confirmation, and only then is sent on.

- **The old problem:** on the base, after the PATCH succeeded, the provider immediately set the gate to `loading` and ran the OTP check. MainLayout's loading screen unmounted the page, which lost its "Password Updated" state. When the gate opened, a fresh empty form was mounted at `/change-password` and no redirect happened. Both writes had succeeded.
- **Who owns the confirmation:** the provider now holds it as `{account, phase}`, keyed to the principal object.
  - `clearMustChangePassword` sets it and leaves the gate where it is.
  - The page reads `[success, setSuccess]` from `passwordChangeState`, which is true only for the same principal and user. So the confirmation survives re-renders, and no other sign-in (including a same-user re-login) ever sees it.
  - A principal change clears it.
- **When the confirmation ends** (countdown or "Go to Dashboard Now"), `finishPasswordChange(navigate)` runs the same OTP/trusted-device check for the same account.
  - `ok`: the gate and the navigation to `/` are committed in one update, so the page never remounts as a fresh form. The existing patient follow-up redirect still applies.
  - `otp_required`: MainLayout moves to `/otp-challenge`.
  - Fail-open on an OTP error is unchanged.
- **Reset Password `?force=1`:** unchanged. It uses its own helper path.

**The `must_change_password` PATCH:** it carries the bound `Authorization` header. `PostgrestBuilder.setHeader` overrides `fetchWithAuth`. The principal is re-checked after each await.
- **Unchanged:**
  - the isolated email recovery page (`recover-account.html`, `email-code-recovery/recovery.js` and its own non-persistent client);
  - `lib/supabase.js`;
  - normal same-session token refresh;
  - the forced flow's gate behaviour.

## Source change (`password-account-binding.patch`, 6 files)

| File | before (8d197fb) | after |
| --- | --- | --- |
| src/contexts/AuthContext.jsx | 309f610ece189d10b963684b75f5d4bff9dec0976aa9140763ab0732280125e5 | 819e64e4a1115a5f16d663255dbde9a02cc16f9a35bd9d3f6743bd215e553c4f |
| src/lib/sessionBoundPassword.js | (new) | ef13a38470b1b71e2ccb3c44ff02dbce53bb36b025cf6ccfb08a2fb7778c27dd |
| src/pages/change-password/index.jsx | 76d9367432560c9c7068ef79a4c6efe68202595dc8310033e6f5b29bf6c52637 | 9bda903bb99b3541401f0dea3167defa3cbaab817e1d9d9fac1a7875d49e872b |
| src/pages/account-settings/index.jsx | c8657eccb28f76cf6b550a8359a629867dde4d80072628e2d00a0082d1484cd7 | 80ffb7f601a0268343540ed527b52bde5ae019c75bd3b57492e33c093365379f |
| src/pages/reset-password/index.jsx | 9a75f0953d2e1656cf4a8094c971cf4bc587e9e769139f5d80d6d1fc9311f515 | 298faf088909fcdb5b762f08e56d350036e729a435bd2a6a273abd10088e03b5 |
| src/pages/reset-password/components/ResetPasswordForm.jsx | cab419a5f9b3ab1cdbf4efb1f15b16824bd9d7d13416bcf609fdadfd723a280a | 6ed862490bf5d6f72d3e673a2bfad9ef096268a847698d66985ac809fe31e766 |

The page edits are deliberately small: a few lines each, so the same edit can be made in the compiled bundle (see below). The provider is compiled with the release's own `compile-provider.cjs` (sha `ecbdb821…d297`).

- With the base source, `compile-provider.cjs` still reproduces the frozen provider `e7bac744…058d`.
- With this source, it produces `0a9437bba1ccf5eef3abbab332706db723e452c0e93d7cfc5e287623d33bcff0`.

## Offline source tests

`recovered-frontend/tests/password-account-binding/` renders the real patched provider and pages in jsdom with the real pinned `@supabase/supabase-js` 2.110.2 client. All requests go to an inert in-process transport, using synthetic users and a synthetic password.

```
PW_TEST_NODE_MODULES=<dir with react 18.3.1, react-dom 18.3.1, react-router-dom 6.0.2, esbuild 0.19.12, @supabase/supabase-js 2.110.2, jsdom 24.1.3, acorn 8.16.0> \
  node --test --test-timeout=60000 tests/password-account-binding/password-account-binding.test.mjs \
    tests/password-account-binding/main-layout-confirmation.test.mjs
```

Result: **36/36 pass** (`test-results.txt`). The suite covers:

- delivered sign-in events while a form is open, including a second attempt and a clean new form;
- same-user sign-out and re-login;
- in-flight switches and switches immediately after verification;
- refresh, and a silent different session;
- error passthrough;
- recovery provenance: an ordinary sign-in during validation, a signed-in session without force, a second recovery event, the forced flow and the forced flow with a later B;
- the provider contract;
- byte-identity of the isolated recovery page;
- a source guard (no `auth.updateUser(` in the forms);
- the SDK control;
- under the real MainLayout gate and app providers (`main-layout-confirmation.test.mjs`):
  - a trusted device sees the confirmation, then the dashboard, with the form never remounted (DOM sequence form → confirmation → home), by button and by countdown;
  - an untrusted device sees the confirmation, then the OTP challenge, and never the dashboard;
  - a new account (forced or not) and a same-user re-login never see the confirmation;
- a confirmation for A disappears for B even if the page stays mounted.

**Mutation checks** (`mutate.py`, `mutation-results.txt`): **14/14 killed.** The mutations are:

- follow the live binding instead of the frozen one (on both pages);
- skip the dispatch-time session check;
- keep a late result;
- drop the bound header (provider and helper);
- capture without recovery provenance;
- let a later event replace the binding;
- accept another session of the same user;
- never reset the slot on mount;
- re-run the gate at once after the PATCH (the pre-fix behaviour);
- a confirmation not tied to the account;
- skip the OTP check when finishing;
- a page-local success flag.

## Adapter for the frozen Pages artifact (`adapt-password-pages.mjs`)

```
NU_DASHBOARD_TOOLCHAIN=<abs path to the pinned toolchain package.json> \
  node adapt-password-pages.mjs --input <the 60-file 5685575a candidate> \
    --source <recovered-frontend at this PR head> --output <new, empty dir>
```

It refuses to run unless all of the following hold:

- `pages-graph.json` is `c689bf23…`, all 60 input files match it, and the entry is `5685575a…`;
- `compile-provider.cjs` is `ecbdb821…`;
- the source files match the pins above;
- the spliced old provider is `e7bac744…`;
- the three submit components match the workstation readback (`7cb6ee3d…`, `c1afebcc…`, `ab658900…`).

It then does the following:

1. Swaps in the newly compiled provider (`0a9437bb…`).
2. Makes 15 AST-located edits in the entry chunk. It reads both native and esbuild-lowered optional chains.
   - **change-password (7 edits):**
     - adds `authBinding`, `updatePasswordBound`, `passwordChangeState` and `finishPasswordChange` to the `useAuth()` pattern;
     - a frozen `useState(() => authBinding)`;
     - a bound PUT and a bound clear;
     - the success state (the `useState(false)` just before the unique `useState(5)` countdown) replaced by `passwordChangeState`;
     - both `navigate("/")` calls replaced by `finishPasswordChange(navigate)`.
   - **account-settings:** the binding edits only, without the clear or the confirmation.
   - **reset form:** a bound PUT through the helper.
   - **reset page:** `beginResetBinding()`, `captureResetBinding()` in the listener, and a bound clear.
3. Inlines the compiled helper (`3d485039…3a74`, an esbuild IIFE `__nuPwBind`).
4. Re-versions the 11 `-account-gate-41fe…` modules, `index.html` and `sw.js` to a new content-derived tag.
5. Proves that every rename reverses, parses every JS output, and resolves every relative import.
6. Writes `<output>.password-binding-receipt.json`.

It reads no credential, session or identity file, and makes no network call.

**Compiled acceptance harness** (`test-adapter-fixture.mjs`, `fixture-results.json`):

- **What it adapts:** a minified Vite build of this source tree, with the pages left unadapted and the build env set to `https://inert.invalid` and an inert key.
- **How it runs:** in headless Chromium, with every request answered in-process.
- **Results:** 15 edits applied. All 9 adapted scenarios pass:
  - change-password and account-settings, each normal and with a silent switch to B before submit;
  - change-password confirmation stays on screen (no fresh form) until it reaches `/` on a trusted device, or `/otp-challenge` on an untrusted one;
  - a reset recovery link;
  - a reset with an ordinary signed-in session (nothing sent);
  - a forced reset.
- **Controls:**
  - the unadapted build sends `PUT /auth/v1/user` as B in both switch scenarios;
  - a build of the unpatched base (`FIXTURE_BASE_BUILD`) never shows a lasting "Password Updated", reproducing the hosted observation.

To run it:

```
NU_DASHBOARD_TOOLCHAIN=<toolchain package.json> FIXTURE_BUILD=<inert vite build> \
  [FIXTURE_BASE_BUILD=<inert vite build of 8d197fb>] FIXTURE_SOURCE=<recovered-frontend> \
  NODE_PATH=<dir containing playwright> node test-adapter-fixture.mjs
```

## Remaining limits

- **Not run on the real artifact:** the adapter hasn't been run against the real 60-file `5685575a` artifact here, because that bundle doesn't leave the workstation.
  - The fixture proves the edit logic on a minified build.
  - On the workstation, the pins are the gate: any difference stops the adapter before it writes.
  - If the workstation hashes component slices differently from acorn's function-node slice, the component pin check fails closed and reports both values.
- **Fail-closed paths:**
  - If the shared client already holds another session when a forced reset finishes, the `must_change_password` clear is refused rather than redirected. The user then sees the gate again on next load.
  - An open form that was invalidated by an account change has to be reopened.
  - A browser reload during the forced confirmation re-evaluates the gate from the database (the flag is already cleared), so the user goes through the normal OTP check and does not see the confirmation again.
- **Not verified here:** hosted QA, the server-side delay and production are outside this change. No deploy, password change or key rotation was done.
