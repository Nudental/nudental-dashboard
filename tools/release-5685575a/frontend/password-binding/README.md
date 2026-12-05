# Password forms bound to the initiating account and sign-in session

**Status:** source change and offline tests only, on top of `codex/release-5685575a` at `8d197fbb32728084101250d653647d7524ee921a` (frozen entry `5685575a`). Not built into the frozen Pages artifact, not deployed, and no real credential, password, account or server was used. Production stays on hold.

## Problem

`supabase.auth.updateUser()` in the pinned `@supabase/auth-js` 2.110.2 reads the shared client's session at dispatch, after `initializePromise` and the lock (`GoTrueClient._updateUser` → `_useSession`), and sends `PUT /auth/v1/user` with that session's token. Writes through `supabase.from(...)` get their bearer token the same way (`fetchWithAuth` → `_getAccessToken` → `auth.getSession()`). Another tab can replace the stored session at any time. As a result, three in-app forms could change the password, or clear `must_change_password`, for whichever account was active when the request left:

- forced Change Password (`/change-password`)
- Account Settings → Update Password
- in-app Reset Password (`/reset-password`, link and `?force=1`)

A pre-check followed by a shared-session call doesn't close this. The control test (16) shows the SDK sending the replacement session.

## Change (5 source files, `password-account-binding.patch`)

Provider (`AuthContext.jsx`):

- **`captureAuthBinding()`** records the rendered account principal, user id, JWT `session_id` and access token. The form uses this binding from the moment it opens.
- **`updatePasswordBound(binding, password, {nonce})`** sends `PUT {authUrl}/user` with the binding's own bearer token, not the shared client's.
  - Before sending, it re-reads the shared session. It accepts only the same principal, the same user and the same `session_id`. A refreshed token for that session is used; anything else returns `account_changed` and nothing is sent.
  - The token used is the one just verified, so a later switch can't change who the request is for.
  - A response for a different user id is rejected. If the account changes while the request is in flight, the result is discarded (`account_changed_after_send`).
  - Server error codes and messages, such as `reauthentication_needed` and `weak_password`, pass through unchanged. An optional `nonce` is forwarded for secure password change.
- **`clearMustChangePassword(binding, {advanceGate})`** now requires the binding. Its PATCH carries the bound `Authorization` header (`setHeader`, which overrides `fetchWithAuth`), and it re-checks the principal after each await. `advanceGate:false` skips the OTP re-run for the forced reset page.

Pages:

- **Capture:** each form captures its binding on mount, or on the valid recovery event for Reset Password.
- **Submit:** each form refuses to submit without a binding for the current user, and shows the account-change message for `account_changed*` errors.
- **No rebinding on Reset Password:** it keeps the first captured binding and never adopts a later sign-in from another tab.
- **Shared client:** none of the three forms calls `supabase.auth.updateUser` any more. Account Settings no longer imports the shared client.

Unchanged (asserted by test 14):

- the isolated email recovery page (`recover-account.html`, `email-code-recovery/recovery.js`, own non-persistent client);
- `lib/supabase.js`.

| File | before (8d197fb) | after |
| --- | --- | --- |
| src/contexts/AuthContext.jsx | 309f610e…0b40a893 (=reviewed provider source) | b7a19f154a47dde21b5baeda51e553d47a1ca3770d7f674779f181d00091e4bf |
| src/pages/change-password/index.jsx | 76d93674…f6c52637 | 373bcd35b49a0b989f683335bae9bc054abebe85b5a92fb55c84d0f5cab2d7ef |
| src/pages/account-settings/index.jsx | c8657ecc…1484cd7 | 4d26f13d8a6fe84111095fbb118eec183f7f369ad47fe46defd73b83ceff2023 |
| src/pages/reset-password/index.jsx | 9a75f095…9311f515 | b77b2fae128bb4fd5a64131d62b7c3212b378329f8aec9fdef9204dd3ce13f7c |
| src/pages/reset-password/components/ResetPasswordForm.jsx | cab419a5…a280a | 13e0c85db9f5f7c479d68f7feaed6032edf20343b07dbf7306ef09bae7d62051 |

## Offline tests

`recovered-frontend/tests/password-account-binding/` renders the real patched provider and pages in jsdom, using the real pinned `@supabase/supabase-js` 2.110.2 client.

- **Transport:** the client's transport is an in-process inert fetch. The server acts only for the bearer token's `sub`, and a PATCH for another id returns 0 rows.
- **Sessions:** unsigned synthetic JWTs. "Other tab" switches are either silent (storage replaced, no event yet) or delivered as auth events.
- **Stubs:** UI chrome, the OTP service and the owner-register hook only.

```bash
# toolchain (any scratch directory): react 18.3.1, react-dom 18.3.1, react-router-dom 6.0.2,
# esbuild 0.19.12, @supabase/supabase-js 2.110.2, jsdom 24.1.3
cd recovered-frontend
PW_TEST_NODE_MODULES=<that directory> node --test tests/password-account-binding/password-account-binding.test.mjs
```

Result: 16/16 pass (`test-results.txt`, status lines of the TAP run).

Mutation check (each edit reverted after its run; raw output in `mutation-results.txt`):

| Mutation | Fails |
| --- | --- |
| M1: PUT sent with the shared client's current session | test 4 |
| M2: profile PATCH without the bound header | test 4 |
| M3: late PUT result kept after account change | test 3 |
| M4: dispatch-time session check skipped | tests 5 and 6 |
| M5 + M6 together: Reset Password re-captures and adopts a later sign-in | suite fails, re-render loop |

M5 or M6 alone is caught by the other guard, so neither fails a test on its own.

## Build adaptation for the frozen artifact (not done here)

The frozen production bytes and the 38/49-file preimages are workstation-only, so the following must run locally with `build-pages.py` and its protected inputs.

1. **Provider:** the unchanged `compile-provider.cjs` (ecbdb821) compiles the new AuthContext with esbuild 0.19.12 to sha256 `92e27ec7f07e53ed6b1fc141131d1c913722a846584ee6d4d22444a9d8002675`.
   - Control: the same tool and toolchain on the 8d197fb AuthContext reproduces the recorded `e7bac744…058d`.
   - The provider adds no new module bindings. It uses the mapped client `Q` (`Q.authUrl`, `Q.supabaseKey`, and `Q.from(...).setHeader`) plus the browser globals `fetch` and `atob`.
   - **Check before building:** the frozen client chunk must expose `authUrl`, `supabaseKey` and `PostgrestBuilder.setHeader`. 2.110.2 does. If `setHeader` were missing, the forced flag-clear would fail closed with a network error and send nothing.
2. **Page callers:** four compiled call sites must change in their original chunks, with a reversal proof added to `build-pages.py` as is done for the six OTP/logout sites:
   - Change Password submit: bound PUT, then `clearMustChangePassword(binding)`; mount-time capture; `account_changed*` message.
   - Account Settings `handleChangePassword`: bound PUT; mount-time capture.
   - Reset Password page: one-time capture after the token is valid; forced flag-clear via `clearMustChangePassword(binding,{advanceGate:false})`.
   - ResetPasswordForm submit: bound PUT; requires the binding.

   If recompiling those page modules is preferred, map their imports the same way compile-provider does. In either case, assert that no `auth.updateUser(` call remains reachable from these three routes; the separately served recovery page keeps its own.
3. **New names and cache:** new versioned chunk names and a new service-worker cache namespace, as in the 41fe1c0a build.
4. **Compiled tests:** rerun 39/20/18 plus a compiled-route version of tests 1–13 against the new entry.

## Remaining limits

- The client can't recall a request after it has been sent. A switch while a request is in flight leaves that request on the initiating account; the server enforces this by token, and the UI discards the result.
- Server-side controls are unchanged:
  - Supabase "secure password change" / reauthentication policy;
  - whether a password change signs out other sessions;
  - `user_profiles` RLS for `must_change_password`.
- `updateProfile` (non-password profile edits, deactivation) still uses the shared client at dispatch. It has principal pre- and post-checks but is outside this change.
