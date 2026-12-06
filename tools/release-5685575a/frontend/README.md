# Production frontend account-switch candidate

**Status:** Prepared and verified offline on December 5, 2026. The private deployable directory is `%LOCALAPPDATA%\NuDashboard-switch-candidate\pages-account-gate-41fe1c0ae19c5682`. The workstation grants access to the local account, Administrators and SYSTEM. This directory inherits legacy configuration embedded in the original JavaScript. Keep it in protected storage. The handoff contains only source changes, tools, hashes and synthetic test receipts.

| Input or output | Identity |
| --- | --- |
| Frozen production Pages release | `20fbd14a-dd37-4ffe-b620-927aa010d40d`, 38 files, entry `1d9a076d7b414cf82ec35d4d61d751ea2d6ac09c8aff0223c6acc6a3ce0dc399` |
| Previous owner-register candidate | 49 files, entry `cd2e72be9c5ba740b44cbd525ee140256b1d968f9964eb93b2e6085f5fed5357` |
| Maintenance source | `138d0ca9d5650c68e1ab5e1cae2b23bb388523a2`, plus the previous owner-register source patch |
| Final entry | `assets/index-BKMw_G2J-account-gate-41fe1c0ae19c5682.js`, SHA-256 `5685575a26fdbb20e5fc7b133d29e3e439fe944ef36d79bd5dd2414fef460dfa` |
| Final inventory | 60 files in `pages-graph.json`, SHA-256 `c689bf23636e39f09e4f6e409bdb07eded1906010260ba78732c9fb4b6c3efd2` |

## What changed

The two reviewed QA patches apply to the actual production maintenance sources. The build pins all five files and the normalized reviewed AuthContext. A separately recorded follow-up binds callbacks to the session in which the UI rendered them. The first compiled build permitted two synthetic calls through stale profile and password callbacks. The final build rejects both before contacting the profile adapter. An older sign-out completion cannot erase a replacement account's blocked notice. An account change during password completion returns an error to the original page. The provider and all six navigation sites are covered in the compiled entry.

The asset transform recompiles the reviewed provider with esbuild 0.19.12 and keeps the frozen production React, credential client, OTP service, profile predicate and owner-display hook. The three OTP and three logout navigation callers are changed in their original compiled locations. Reversing those edits and the chunk names reproduces the previous entry byte for byte. Forty-seven previous files retain their exact contents, including old module URLs required by open tabs. The other two previous paths are the current index and service worker. The new main index loads the new entry and its versioned preload. The worker changes only its shell-cache namespace. The independently served account-recovery HTML and original recovery assets are preserved. The main module reaches ten versioned modules. One supplementary recovery copy is retained for parity with the predecessor graph.

| Test artifact | Verified |
| --- | --- |
| `browser-full-app.json` | 39 normal browser checks using the full candidate. Chrome used loopback, synthetic sessions and reports, production-host request interception, and substituted test-only owner/Ny subject digests. Checked raw registers, aggregate cards, transaction audit, expiry, sign-out, real Supabase SDK switching in one browser and propagation to a second open tab. |
| `compiled-gate-tests.json` | 20 checks using the hash-verified production-format provider in React. Checked out-of-order profile, OTP, password and sign-out completions, invalid profiles, notices, repeat refreshes and successive sessions for the same subject. External auth and data transports were synthetic. |
| `compiled-caller-tests.json` | 18 checks executing exact compiled navigation handlers from the entry. Checked success, error and superseded logout, OTP verification, resend and existing OTP-only fallback. |
| `disk-readback.json` | All 60 hashes matched. All 46 JavaScript files parsed and all 96 literal relative module imports resolved. Both HTML entrypoints and the service-worker namespace matched. |
| `reproduction.json` | A fresh private build from a relocated copy produced the identical 60 files, production source patch and two source/graph receipts. Both Python entrypoints rejected optimized mode before writing. |
| `preliminary/late-callback-observation.json` | Superseded intermediate build and pre-fix counts. Use the top-level files for final verification. |

A user whose profile fails verification stays blocked. For already approved profiles, the existing trusted-device transport failure policy and the existing OTP send fallback remain. A failed OTP verification stays on the challenge. A failed local logout reports an error and can leave the still-authenticated session active. No provider payment, real password, live profile or production report was exercised. Offline tests cover browser behavior and fixture API responses. Production authorization is enforced separately by the server. This build alone does not verify a production rollout or real-user performance.

## Reproduce locally

Use a private workstation with the verified source repository and release archives, Python 3.12, Git, Node, the existing frontend package with esbuild 0.19.12 and acorn 8.16.0, Playwright Core with WebSocket routing, and Chrome. The build never needs to retrieve dependencies. Run commands from the extracted frontend handoff directory.

| Environment variable | Local input |
| --- | --- |
| `NU_DASHBOARD_GIT` | Path to the Git repository containing the pinned source commit |
| `NU_PRIOR_APPLICATION` | Directory with the frozen prior `pages-graph.json` and `production-source.patch` |
| `NU_REVIEW_PATCHES` | Directory containing the included `subject-gate.patch` and `peer-gate.patch`. Defaults to this directory. |
| `NU_OWNER_ARCHIVE` | Protected exact 38-file archived Pages root |
| `NU_OWNER_PREIMAGES` | Protected parent directory containing `pages-owner-241d942c6ce8bcf5` |
| `NU_PRIVATE_OUTPUT` | Protected local output parent for production bytes. Defaults to LocalAppData as above. |
| `NU_DASHBOARD_TOOLCHAIN` | Absolute path to the package.json for the installed frontend toolchain |
| `NU_OWNER_PLAYWRIGHT` and `NU_OWNER_CHROME` | Absolute paths to Playwright Core's index.mjs and Chrome executable |

```powershell
python -B build-pages.py
node verify-disk.mjs
node test-full-app.mjs
node test-compiled-gate.mjs
node test-compiled-callers.mjs
python -B test-reproduction.py
```

The scripts check the pinned release inputs before transformation. Use the included `production-account-switch.patch` for the five maintenance-source files on top of the owner-register patch. Keep the full previous rollback inventory in the protected release store. Any later release operator must independently recheck the actual hosted preimages and coordinate the frontend with the matching server-side authorization before switching traffic.
