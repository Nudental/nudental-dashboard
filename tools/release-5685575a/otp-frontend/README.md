# Reviewed OTP UI in the frozen release format

This offline adapter adds PR #11's authentication changes to the 71-file PR #8 candidate. The new entry is `assets/index-BKMw_G2J-account-gate-efa26e5dc37fde1c.js`, SHA-256 `77bdbf8701190b1bf3ed4765732e00727b295a1158747d40c896ed2886c904f9`. The 82-file output reproduced byte for byte in a second local build. The preserved recovery bundle and production systems were never modified.

A standalone Vite rebuild of either parent or revised sources produced 27 files and omitted 44 prior versioned JavaScript URLs. The adapter instead uses that compiler only for the reviewed component fragments. It keeps 69 original paths byte-identical, adds eleven newly versioned modules, and advances the current HTML and service-worker shell. Existing clients can still retrieve prior assets.

## How source correspondence was checked

The adapter reproduces the previous provider exactly from the parent source. The reviewed provider and reviewed check/send/verify transport share a separately bound bearer, with the active subject verified by the provider. The original three OTP functions have zero remaining callers in the new entry. The protected layout, OTP form, route-level notifications, toast provider and reporting-year provider are tied to their original runtime dependencies.

The component verifier compared parent and frozen syntax trees and resolved free variables through Vite source maps. It compared the existing logout callback separately because the frozen entry uses an explicit conditional while Vite emits a short-circuit expression. Both versions passed the same six success, error and superseded results. The candidate splices reverse to the original entry bytes. [Component bindings](splice-pins.json)

## Reproduce and test

Use the established Node and frontend dependency versions in PR #8's frozen build, including esbuild 0.19.12 and Acorn 8.16.0. From this directory run:

```
python -B prepare.py --repo <checkout> --node-modules <installed-frontend-node_modules> --frozen <private-pr8-71-file-directory> --input-receipt <private-pr8-password-binding-receipt.json> --output <new-private-output-directory>
```

The source build uses inert environment values. The only release inputs with configured contents are read from the protected frozen directory. The adapter validates the complete parent inventory, the seven revised sources or their compiled spans, the new graph and its expected entry. The output and its adjacent JSON receipt belong in protected storage.

To audit symbol derivation independently, build the parent `b48c187` and reviewed `fbd0c0b` source as the preparation script does, adding `--sourcemap hidden` to Vite. Give `node verify-bindings.cjs` the parent rebuilt entry, reviewed rebuilt entry, original frozen entry and local toolchain package.json as four arguments. The checker expects both adjacent source maps and verifies all five component port records.

For the browser/server rehearsal, set `PR8_OUT` to the rebuilt output directory, `PR8_CHROME` to Chrome, `PR8_PLAYWRIGHT` to the official local Playwright module entry, `NU_OTP_TEST_PYTHON` to the test Python executable, and `NU_OTP_TEST_WORKER` to the sibling `otp-policy/serve_fixture.py`. Run `node test-browser.mjs`. Chrome reads actual release bytes through interception. The test process fulfills every network request in memory, blocks DNS and closes WebSockets. The registered FastAPI candidate provides the OTP decisions.

All three full-Chrome OTP flows passed. A signed synthetic user opened Settings after exemption. An unavailable policy kept the UI closed until a real handler retry returned success. An enforced user requested and verified a synthetic code explicitly. Six existing password scenarios and 39 previous role/account-switch checks also passed. The role regression used the prior harness’s two synthetic identity-digest substitutions. Independent disk verification confirmed all 82 hashes, 68 parsed JS modules and 144 distinct relative import edges. [Acceptance evidence](acceptance.json)

## Activation and rollback

Production requires confirmation of the installed server artifact, joint deployment and rollback rehearsal, and owner approval. The backend companion is [PR #16](https://github.com/Nudental/nudental-dashboard/pull/16). The retained prior assets keep open tabs functional. An already-loaded client continues to execute its previous UI until it reloads. An anonymous loopback browser with an already installed worker retained its old in-memory entry after an explicit update check. The new worker removed the previous cache, and online and offline reloads both loaded the new entry. Exercise this with `node test-worker.mjs <private-pr8-directory> <new-candidate-directory>` and the same Chrome/Playwright variables. A signed-in open-tab upgrade and automatic activation timing remain to be checked. Protected API enforcement and client rollout need separate operational verification.

The original 71-file candidate and its hash inventory remain the frontend rollback point. Before any future rollback, confirm that the backend's restrictive access behavior continues to protect older clients.
