# Agent task and schema changelog

Append one entry per completed task or schema change. Use ISO timestamps with timezone, agent, branch/PR, concrete scope, checks and remaining limits. Never include secrets, patient names, PHI, real sample records or private output bodies. Record proposed versus deployed changes explicitly.

## 2026-12-03T19:32:28-05:00 — Codex — initial shared recovery handoff

- Branch: `docs/shared-agent-recovery-handoff-20261203`; PR: [#2 — shared recovery handoff](https://github.com/Nudental/nudental-dashboard/pull/2).
- Base: fetched `origin/main` at `77a7d8a72d4c1cf813a62e0581f23d5eb821fc7e`; isolated worktree; existing task branches preserved.
- Scope: canonical shared state, recovery manifest/index/script snapshots, collaboration and security rules, root Codex/Claude/Antigravity entry points, structural schema/KV contracts, and pre-push verification tools.
- Findings incorporated: direct-upload Pages; production auth route on the candidate service; separate TNT/direct telemetry; actual TNT timer delay; unverified direct GA4/GBP wiring; adjacent D1 metadata denied; one additional Realtime partition since the backup.
- Repository hygiene: excluded private recovery/data/credential artifacts; removed a legacy embedded credential and example-password defaults without publishing values in new documentation. Private rotation/history remediation remains unresolved.
- Validation: see [AUDIT_REPORT.md](AUDIT_REPORT.md); final results recorded before push. No migration, deployment, live credential rotation, collector run, provider transaction, or outbound message performed.
- Shared-state status: Codex prepared the handoff. Claude Code/Antigravity have not yet supplied commit-specific synchronization acknowledgements. A full replacement-infrastructure restore drill remains untested.

## 2026-12-03T19:36:00-05:00 — Codex — published handoff and PR cross-reference

- Branch/PR: `docs/shared-agent-recovery-handoff-20261203`; [PR #2](https://github.com/Nudental/nudental-dashboard/pull/2), open against `main` and not merged.
- Published handoff commit: `3cd2036b614b0435fd17afce2560734bccee1e26`; GitHub independently reports the same PR head. The worktree was clean after that push. This follow-up adds the exact PR reference to shared onboarding/audit records; the PR head identifies the latest complete context revision.
- Verification: shared-tree audit passed, all 25 archived script hashes matched their staged bytes, five offline legacy-configuration tests passed, and the encrypted supplement matched its recorded hash. See [AUDIT_REPORT.md](AUDIT_REPORT.md) for scope and limits.
- No production deployment, migration, collector run, credential rotation or history rewrite. Claude Code and Antigravity must acknowledge the final fetched context commit independently before synchronization is considered complete.

## 2026-12-03T22:30:00-05:00 — Claude Code — read-only sync acknowledgement and telemetry provenance corrections

- Branch/PR: `claude/project-thread-ehj672`, branched from PR #2 head `eec7b0f3919be7ff2075423c3f38ee11f45f7aa9`; depends on [PR #2](https://github.com/Nudental/nudental-dashboard/pull/2). Docs/metadata only. Codex's branch and worktree were not modified.
- Acknowledgement: context commit `eec7b0f` (2026-12-04T01:15Z). `node tools/audit-agent-shared.cjs` passed with 0 failures; `node --test tools/test-legacy-api-config.cjs` 5/5 passed (Node 22.23.5, not the pinned 22.22.1 build).
- Read-only evidence added: `main` unprotected (`protected: false`, 03:06Z); live `/health` ok and served entry asset hash matches deployment `20fbd14a` (03:07Z); Supabase `ACTIVE_HEALTHY`; D1 `nu-social-dashboard` table names (27) via Cloudflare connector; Worker KV read keys by name; server collector paths, hashes, KV write keys and timers via owner-approved read-only SSH (no collector run, no KV values read). TNT timer re-confirmed: `07:15:00 America/New_York`, `Persistent=true`, `RandomizedDelaySec=120`, last run December 3 7:16 a.m. Eastern.
- Corrections: direct GA4/GBP writer is `gbp_ga4_snapshot.py` → `growth_gbp_ga4_v1` (hourly); Meta via `meta_cohorts.py` and `sprint_telemetry.py`; `sprint_telemetry.py` queries Google Ads for Nu Coffee only and no TNT-owned Dental customer IDs anywhere in the inspected collectors. Owner marketing rules added from the owner's local workspace sources.
- Private recovery guide and technical inventory read on the owner's PC: archive hashes match `backup-packages.json`; gap list unchanged. No restore, decrypt, deploy, migration, credential rotation, setting change or provider write.
- Open: owner brief names `google_analytics.py`/`google_performance.py`, which were not found; D1 column schema and KV/D1 backup coverage; all recovery gaps in RECOVERY_MANIFEST. Antigravity acknowledgement pending at that time (resolved below).

## 2026-12-03T22:40:00-05:00 — Claude Code — PR #3 revision: Antigravity acknowledgement and `--apply` finding

- Branch/PR: `claude/project-thread-ehj672`, [PR #3](https://github.com/Nudental/nudental-dashboard/pull/3), still dependent on PR #2. Docs/metadata only.
- Antigravity acknowledgement recorded from its report as supplied by the owner: context `eec7b0f`; shared audit, five focused tests, script hashes and catalog checks passed; Cloudflare metadata checked independently. Covers `eec7b0f` only, not this revision.
- `dental_meta.py --apply` finding recorded from Codex's read-only inspection (2026-12-04T03:28Z; private receipt `agent-review/dental-meta-apply-readonly-review.json` in the owner's Codex outputs): Meta GET only; writes D1 `growth_dental_ad_traffic` and `growth_daily_delivery` plus local locks/receipts; no ad mutation found. Ad-approval rule unchanged.
- Validation: `node tools/audit-agent-shared.cjs` 0 failures; `git diff --check` clean. No collector run, deploy, merge or setting change. README untouched (Antigravity's README-link audit scope).
- Still open: owner brief's `google_analytics.py`/`google_performance.py` names not found; D1 column schema and KV/D1 backup coverage; all RECOVERY_MANIFEST gaps.

## 2026-12-03T22:36:19-05:00 — Codex — reconcile Antigravity audit addition with Claude's latest context

- Owner/scope: Codex coordination task, branch `codex/reconcile-agent-audit-20261203`, based on Claude PR #3 head `5b0921a40c7bca1110ea5f8c816a7aa694315878`. [PR #4](https://github.com/Nudental/nudental-dashboard/pull/4) targets `claude/project-thread-ehj672`. Only this changelog and `tools/audit-agent-shared.cjs` change.
- Source attribution: preserved Antigravity's root `README.md` Markdown-link audit addition from commit `fc918ac101d52d12ae923a2df1771e0490c44df1`. Its older architecture/recovery/telemetry edits were not carried forward because Claude's current documents contain newer server evidence and the supplied Antigravity acknowledgement. The original Antigravity branch remains intact as provenance; its old PR confirmation form should not be submitted for this integration.
- Codex cross-check of `5b0921a`: shared audit passed with zero failures; five focused offline legacy-configuration tests passed; whitespace check passed. Claude's scoped `--apply` documentation matches Codex's static server inspection. Codex acknowledges this inspected context revision; Antigravity's prior acknowledgement still covers `eec7b0f`, and acknowledgement of newer revisions remains outstanding.
- Integration validation passed: the shared audit reports zero failures with root README coverage; a temporary synthetic broken README link was detected; README was restored byte-for-byte and is unchanged in the diff; whitespace checks passed. PR #4 records these checks and preserves Antigravity attribution.
- No changes to README contents, canonical architecture/recovery documents, another agent's branch/worktree, main, production, schedules, providers or credentials. Full restore and credential-recovery gaps remain as documented. No merge or deployment is authorized by this reconciliation.

## 2026-12-04T04:34:22.834Z — Codex — back up merged main and shared recovery context

- Branch/PR: `codex/record-merged-main-backup-20261203`, documentation PR against main. The owner explicitly requested backup to Synology and DigitalOcean Spaces and verification of both copies.
- Backed-up revision: `e68cae834ca2dc82ca918afd9ef6a0c22c262635`, tree `ae1d8b8297620f3033394c38746e610495d7bd07`; merges #2, #4, #3 were previously completed as authorized, and all three agents acknowledged that baseline. This record does not advance main or imply acknowledgement of this later documentation revision.
- Saved encrypted source, complete main-reachable history, 46 shared-document files, restore/hash manifests and synchronization receipt under `Recovery-Reference/2026-12-03/merged-main-e68cae8-final` on Synology and the matching private Spaces prefix. Exact package paths/hash are in [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md#merged-main-backup--december-3-2026) and [recovery/backup-packages.json](recovery/backup-packages.json).
- Verification: all 1,675 source blobs matched Git; both encrypted destination copies were fully read, decrypted, payload-checked and independently reconstructed with Git fsck passing. Shared audit and whitespace checks run before this documentation push. Spaces ACLs were owner-only with anonymous HTTP 403; password remained separate.
- Corrections during preparation: disabled Windows archive line-ending conversion; fetched full history after the shallow bundle failed an isolated restore. The preliminary NAS directory is clearly marked incomplete; the corrected verified directory is authoritative. Existing backups were preserved.
- Effects/limits: new backup files and this documentation only. No production deployment, data export, collector execution, schema change, credential rotation or service restart. Existing recovery gaps remain open.

- 2026-12-05 | Codex | codex/release-5685575a | Reconstructed the source and offline build/test handoff for Claude. The hosted QA route gates have their own branch. Production is on hold.
- 2026-12-06 | Claude Code | claude/project-thread-tdbpge (PR #8 to codex/release-5685575a) | Password account-switch fix, revised for the compiled artifact and spot-check findings. Change Password and Account Settings freeze their binding (user + JWT session_id) when the form opens and never rebind, so a delivered sign-in or same-user re-login invalidates an open form. In-app Reset Password binds only on PASSWORD_RECOVERY or the forced page's INITIAL_SESSION (first wins), so an ordinary sign-in during validation never creates a recovery binding. PUT /auth/v1/user and the must_change_password PATCH carry the bound bearer through dispatch; late results are discarded. The isolated email recovery page is unchanged. Offline jsdom tests 29/29; mutation checks 10/10 killed. Added hash-pinned adapt-password-pages.mjs (60-file graph c689bf23, entry 5685575a, provider e7bac744 -> 327c6a14, 3 workstation component pins) and a compiled Chromium fixture harness (7/7 adapted pass; unadapted controls send as B). Not run on the real bundle, not deployed; production stays on hold. Details: tools/release-5685575a/frontend/password-binding/README.md. | Follow-up (Dr.G-approved): forced Change Password now keeps a durable, account-keyed confirmation in the provider and runs the OTP/trusted-device check only when it ends, then commits the gate and navigation together (trusted -> /, untrusted -> /otp-challenge); no other sign-in inherits it. Real MainLayout regression tests added; 36/36 tests, 14/14 mutations; adapter now 15 edits (provider 0a9437bb), compiled fixture 9/9 with a base-build control reproducing the lost confirmation.

## 2026-12-05T20:45:45-05:00 — Codex — keep the dashboard closed when verification is unavailable

Branch `codex/pr8-otp-service-fail-closed` follows Claude's PR #8 at `b48c187ba90547ef6d5f5c0517dc752d11b8abb2`. The maintenance frontend now accepts explicit trusted-device decisions from the signed session, offers retry and sign-out when verification is unavailable, and keeps OTP delivery separate from verification. The routed tests cover account changes, delayed responses, gated report and notification access, and the existing forced-password confirmation. The changes require separate review and adaptation of the frozen release assets before production.
## 2026-12-06 — Codex — codex/pr11-release-otp-policy

Prepared a separate offline OTP decision candidate for draft PR #11. Eleven in-process test groups passed, and the pinned historical server template and private capture produced equivalent candidate bytes. Canonical recovery artifacts remain preserved. Hosted and production validation are pending for this server candidate.

## 2026-12-06T02:27Z — Codex — codex/pr11-frozen-otp-adapter

Prepared an offline release-format adapter for PR #11 with the server candidate from PR #16. The 82-file candidate reproduced from the frozen 71-file parent. The browser passed three joint OTP scenarios, six password regressions, and 39 role/account-switch checks. No production activation or key changes occurred.
