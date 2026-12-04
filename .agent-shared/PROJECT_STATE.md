# Canonical project state — NuDental Dashboard

- **VERIFIED — scope:** This file, [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md), and [COLLABORATION_PROTOCOL.md](COLLABORATION_PROTOCOL.md) are the shared handoff for Codex, Claude Code, and Antigravity. Read all three before changes; also read [SECURITY_AND_COMPLIANCE.md](SECURITY_AND_COMPLIANCE.md). Git records shared state; private chats, credentials, browser sessions, and agent memory are not automatically shared.
- **VERIFIED — evidence date:** December 3, 2026, Eastern. Latest core live check: `2026-12-04T00:18:15Z` = December 3, 7:18 p.m. EST. Schema capture: `2026-12-04T00:13:06Z`. Timestamps are observations, not guarantees about future state.
- **VERIFIED — labels:** VERIFIED means checked against named code, a saved verification receipt, a current live configuration response, or the owner's explicit instruction, as identified. ASSUMED means unverified, incomplete, or an intended outcome that must not be treated as established. Prescriptive rules are identified as owner requirements.
- **VERIFIED — repository (post-merge checkpoint):** Public GitHub repository `https://github.com/Nudental/nudental-dashboard`; fetched `origin/main` = `e68cae834ca2dc82ca918afd9ef6a0c22c262635`. PRs #2, #4 and #3 merged, in that order, using regular merge commits. Tree `ae1d8b8297620f3033394c38746e610495d7bd07` is identical to the reviewed `79d07ae7c8a3405bae992abbdb0c01f98dcc8e8a`. Earlier `77a7d8a` and handoff-branch references below are dated provenance. See [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md).
- **VERIFIED — Claude Code acknowledgement:** Claude Code acknowledged context commit `eec7b0f3919be7ff2075423c3f38ee11f45f7aa9` on 2026-12-04T01:15Z and completed a read-only follow-up at 2026-12-04T03:20Z (findings in this section and [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md)). Its shell runs in a sandboxed cloud container whose egress cannot reach Dashboard hosts or SSH; live checks used the owner's desktop browser, Cloudflare/Supabase connectors, and an owner-approved read-only Remote Control session on the owner's PC.
- **VERIFIED — Antigravity acknowledgement:** Per Antigravity's report supplied by the owner (2026-12-04), Antigravity independently acknowledged context commit `eec7b0f3919be7ff2075423c3f38ee11f45f7aa9`; its shared audit, five focused tests, script-hash and catalog checks passed, and it independently checked Cloudflare metadata. That acknowledgement covers `eec7b0f`, not later revisions of this context.

- **VERIFIED — final baseline acknowledgement:** Codex directly verified merged `e68cae8`; Claude Code and Antigravity each fetched and explicitly acknowledged the same full SHA and tree in their existing desktop conversations on December 3, 2026. Both reported no discrepancies. Their acknowledgement covers `e68cae8`, not subsequent documentation revisions. The private `merge-and-three-agent-sync-receipt.json` is included with the backup.
- **VERIFIED — merged-source backup (2026-12-04T04:34:22.834Z):** Encrypted source/history/context package saved to Synology and private DigitalOcean Spaces. Full readbacks, decryption, all 1,675 source blobs, 46 shared-document files and isolated Git-bundle reconstruction passed; the reconstructed main SHA/tree match above. See [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md#merged-main-backup--december-3-2026). This adds source/context coverage only; no new database snapshot or deployment occurred.

## Architecture and bindings

| Status | Component | Verified location and responsibility | Evidence |
|---|---|---|---|
| VERIFIED | Frontend | `https://nudashboard.com`, `https://www.nudashboard.com`; Cloudflare Pages project `nudashboard`, default domain `nudashboard.pages.dev` | Current Pages API; private reference index |
| VERIFIED | Cloudflare account / zone | Account `bb68903c71e87ad09ab75f89ee66c2da`; zone `12fcf1f81ee48fd198f10690e05f345a`; root/www proxied CNAMEs to Pages | December 3 DNS/config inspection |
| VERIFIED | Public API | `https://api.nudashboard.com`; proxied tunnel CNAME to `98ecf63e-7746-4f10-b39c-23efba1190fe.cfargotunnel.com` | DNS and remote tunnel config |
| VERIFIED | Tunnel | `nudashboard-api`, ID `98ecf63e-7746-4f10-b39c-23efba1190fe`; Cloudflare-managed configuration, version 9 at inspection | Live tunnel API; local config cross-check |
| VERIFIED | Middleware host | DigitalOcean droplet `yadon-abem-01`, ID `556691843`, IP `137.184.165.120`, `tor1` Toronto; Ubuntu 24.04.4; host timezone America/New_York | Instance metadata and running host |
| VERIFIED | Runtime root | `/home/openclaw/.openclaw/workspace/ascend_api/middleware`; main `main:app` on 8001; auth/candidate `main_candidate:app` on 8002 | Effective systemd units and process arguments |
| VERIFIED | Supabase | `NU-Dental-Revenue-Portal`, project `siwtadgdqtvxoztnxzhx`, `us-east-2`; API `https://siwtadgdqtvxoztnxzhx.supabase.co`; PostgreSQL 17.6 | Current project API and catalog |
| VERIFIED | Source archive | Rocket exports, Git mirror, release and function source are retained in private encrypted archives | Recovery receipts; [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md) |
| VERIFIED | Backups | Synology HomeNAS Business share and private DigitalOcean Spaces bucket `yabezy-photos`, `nyc3` New York | Full readback/hash/ACL receipts |
| VERIFIED | Adjacent telemetry | Cloudflare Worker `nudental-social` / `social.nudashboard.com`; source on host at `/home/openclaw/social_worker`; distinct from the core Pages app | Worker settings and collector source inspection |

```mermaid
flowchart LR
    Browser --> Pages[Cloudflare Pages: nudashboard.com]
    Pages --> Supabase[Supabase: database, Auth, Storage, functions]
    Pages --> Tunnel[Cloudflare Tunnel: api.nudashboard.com]
    Tunnel --> Main[DigitalOcean API: 8001]
    Tunnel --> Auth[Production auth routes: 8002]
    Tunnel --> Shared[Shared services: 5111 and 5225]
    Main --> Providers[Dentrix, Gusto, Plaid, Amazon Business]
    Auth --> Gmail[Google OTP sender]
    TNT[TNT read-only reporting] --> Collector[tnt-dental-collector]
    Collector --> TNTKV[Separate TNT KV keys]
    Direct[sprint_telemetry.py] --> DirectKV[Separate direct telemetry KV key]
```

- **VERIFIED — diagram scope:** The diagram summarizes inspected connections; it does not certify all provider transactions, permissions, or adjacent-system recovery coverage.

| Status | Tunnel request | Origin / service |
|---|---|---|
| VERIFIED | `/gusto/cpa-authorize` and `/gusto/callback` on API hostname | `localhost:5111`, `collab-api.service`; collaboration API source `/home/openclaw/.openclaw/workspace/collab-platform/api` |
| VERIFIED | `/v2/auth/*` | `localhost:8002`, `nudashboard-middleware-candidate.service`; this is a production dependency despite its name |
| VERIFIED | `/social-growth` and descendants | `localhost:5225`, `nu-social-clinical.service`; `/mnt/nustorage/nu-dental-callrail-followup/release` |
| VERIFIED | Remaining API paths | `localhost:8001`, `nudashboard-middleware.service` |
| VERIFIED | Tunnel startup override | Base unit plus `cloudflared-nudashboard.service.d/70-cpa-oauth-log-redaction.conf`; wrapper and `launch.json` under `/home/openclaw/.config/collab-platform/tunnel-log-filter/` |
| VERIFIED | Shared tunnel boundary | Other Nu Holding/Nu Arch/collaboration hostnames also use the tunnel; never replace the entire ingress list with only Dashboard routes |
| ASSUMED | `plan.nudashboard.com` availability | An ingress entry exists to 8001; its DNS reachability was not verified |

## Tech stack and repository ownership

| Status | Area | Canonical source / constraint |
|---|---|---|
| VERIFIED | Current frontend | [../recovered-frontend/](../recovered-frontend/); React 18, Vite 5.0.0, Router 6.0.2, Tailwind 3.4.6, Supabase JS 2.110.2; actual locked versions in its lockfile |
| VERIFIED | Toolchain | Node 22.22.1 in [../.node-version](../.node-version); repository README specifies npm 10.9.4 |
| VERIFIED | Root commands | `npm run setup:frontend`, `npm run build`, `npm run preview` delegate to recovered frontend; build output `recovered-frontend/build/` |
| VERIFIED | Root legacy source | `src/`, root Vite configuration, and root dependency versions are historical material, not the canonical production build entry |
| VERIFIED | Backend preservation | [../recovered-backend/README.md](../recovered-backend/README.md): typed templates and private configuration slots; materializer does not execute the application |
| VERIFIED | Live backend | Python 3.14.6 virtual environments; FastAPI/Uvicorn middleware; three core SQLite stores; runtime dependencies recorded privately |
| VERIFIED | Required frontend names | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ASCEND_API_KEY`; values are private inputs. QA policy has additional names in source; never reuse production inputs/artifacts for QA |
| VERIFIED | Existing constraints | Preserve README, recovered-backend README, Phase 5 reconstruction/QA separation, Phase 6 office/role boundaries, accounting evidence freeze, and production-release migration controls |
| VERIFIED | Historical notes | Older phase documents contain old deployment IDs and snapshots. They remain provenance; this dated state identifies current observed deployment and open discrepancies |

## Deployment and current working status

- **VERIFIED — deployment pipeline:** Cloudflare Pages is direct-upload, with no Git source, no production Pages environment variables, and no Pages Functions in the current deployment. A Git push, PR, or merge does not automatically deploy. Build-time inputs are compiled into browser assets.
- **VERIFIED — current frontend:** Deployment `20fbd14a-dd37-4ffe-b620-927aa010d40d`, December 3 at 11:22 a.m. Eastern; entry `/assets/index-BKMw_G2J-rocket-exit-20261203.js`; SHA-256 `1d9a076d7b414cf82ec35d4d61d751ea2d6ac09c8aff0223c6acc6a3ce0dc399`. The publication used Wrangler 4.131.0 and a verified prebuilt package.
- **VERIFIED — rollback reference:** Previous Pages deployment `fb113de7-808d-40e1-8fdd-7437a7a6522b`; rollback reintroduces the old Rocket links. Function rollback is a separate deployment of preserved original files, not a Pages rollback.
- **VERIFIED — live checks:** Latest check returned website 200, API `/health` 200, Supabase `ACTIVE_HEALTHY`, and all three core middleware/auth/tunnel services active. These are health/configuration checks, not a fresh provider transaction test.
- **VERIFIED — 2026-12-04T03:07Z re-check (Claude Code):** `GET /health` returned `status: ok`, version `3.0.0`; the served entry asset `/assets/index-BKMw_G2J-rocket-exit-20261203.js` hashed to `1d9a076d…0dc399` (8,831,618 bytes), matching the recorded deployment; Supabase project reported `ACTIVE_HEALTHY`, PostgreSQL 17.6.1.063.
- **VERIFIED — prior live smoke evidence:** December 3 release records show 38 public files matched hashes, nine notification functions verified, nine browser checks passed, and 77 offline differential cases passed. No real notifications or business submissions were used in that smoke check.
- **VERIFIED — source/deployment divergence:** Release provenance used baseline `138d0ca9d5650c68e1ab5e1cae2b23bb388523a2`; fetched main is `77a7d8a...`. They have differing files. Neither the root legacy app nor an arbitrary checkout is a certified reproduction of the current live package. Reconcile source and artifact before promotion; never reset main to a release snapshot.
- **VERIFIED — handoff scope:** This PR changes shared context, guardrails, reviewed recovery-script snapshots, and legacy credential defaults. It does not deploy, merge itself, migrate production, change schedules, send messages, or rotate live keys.

## Database, storage, and KV schemas

- **VERIFIED — complete metadata catalog:** [schema/postgres-catalog.json](schema/postgres-catalog.json) contains 380 relations: 354 ordinary/partitioned tables and 26 views/materialized views, with 5,818 column definitions, structural constraints, FK targets, RLS flags, and policy counts. It contains no record values, SQL defaults, function bodies, or policy bodies.
- **VERIFIED — backup versus current schema:** The 11:54:25 a.m. Eastern backup covers 353 tables and 1,171,575 rows. The later catalog adds Realtime partition `realtime.messages_2026_12_07`; no backed-up table is absent. The backup remains an earlier snapshot. The catalog is not a new data backup.
- **VERIFIED — domains:** `public`, `auth`, `storage`, `clinical_scan`, `staff_scan_private`, `insurance_internal`, `purchasing_private`, `supply_routing`, `usage_review`, `private`, `vault`, `cron`, `net`, `realtime`, `supabase_migrations`, and `nurealty`. The project also holds shared Nu Realty data; do not treat a destructive full-project operation as Dental-only.
- **VERIFIED — six private buckets:** `bone-tissue-attachments`, `insurance-verifications`, `material-case-reviews`, `profile-photos`, `realty-receipts`, `staff-directory-photos`. The backup includes 126 file bodies separately from Storage SQL metadata.
- **VERIFIED — local data:** `ascend.db` and `stream_events.db` under the middleware directory; `/home/openclaw/.local/share/nudashboard/compensation-snapshots/calculations.sqlite3`. Online copies passed integrity checks. Their capture times are independent of the PostgreSQL snapshot.
- **VERIFIED — functions and schedules:** 26 active Edge Functions at the reference check; database has 11 pg_cron jobs. Database timezone UTC, cron GMT; host crontab America/New_York. Preserve reviewed DST guards and disable outbound schedules in isolated recovery.
- **VERIFIED — telemetry schema contract:** [schema/telemetry-kv-contract.json](schema/telemetry-kv-contract.json) records inspected Worker bindings, TNT aggregate/status structures, and separate direct telemetry key. KV uses application JSON contracts, not relational schema enforcement.
- **VERIFIED — adjacent Worker bindings:** `SOCIAL_MEDIA` = `5466d86693974c48b8d5e048ac3a1332`; `SOCIAL_AUTH` = `5cecb62accc140aa9f9b326446d131b4`; `SOCIAL_POSTS` = `c3fc0fc36bda4a43b09c2b5a517bad5c`; `DB` is D1 `1c8b6b7e-2ddf-4705-9220-65c2dafcf0a3`.
- **VERIFIED — adjacent D1 table list (2026-12-04T03:10Z):** The Cloudflare connector read D1 `nu-social-dashboard` metadata (the earlier token returned 403): 27 tables, 1,269,760 bytes, region ENAM, read replication disabled. Names only were read (`sqlite_master`); no rows. The database mixes Nu Coffee tables (`growth_coffee_*`, `growth_walmart_connect_*`), Nu Dental tables (`growth_dental_ad_traffic`, `growth_dental_ig_message_events`) and shared tables, and includes credential/auth-state tables (`growth_walmart_connect_credentials`, `social_passwords`, `oauth_states`).
- **ASSUMED — adjacent D1 column schema and recovery:** Column definitions and KV/D1 backup completeness are unverified. Any export is private encrypted material only; never export `SOCIAL_AUTH` values or D1 credential tables into Git.

## Required telemetry separation

- **VERIFIED — owner requirement:** Keep TNT Dental's read-only reporting API feed through `tnt-dental-collector` to Cloudflare KV at **7:15 a.m. ET**, for **Barnegat, Brick, Eatontown, and Staten Island**, separate from direct Meta, GA4, and GBP telemetry associated with `sprint_telemetry.py`.
- **VERIFIED — actual TNT configuration:** `/home/openclaw/.local/lib/tnt-dental-collector/tnt_dental_collector.py`; systemd timer `OnCalendar=*-*-* 07:15:00 America/New_York`, `Persistent=true`, `RandomizedDelaySec=120`. The configured start is 7:15 ET with up to two minutes delay; preserve all three settings.
- **VERIFIED — TNT provider access:** Collector source uses provider GET requests and Cloudflare KV PUTs. Required private names are `TNT_DENTAL_API_BASE_URL` and `TNT_DENTAL_API_KEY`. Provider access remains read-only even though publishing the resulting cache writes to KV.
- **VERIFIED — separate TNT keys:** `growth_tnt_dental_v1` and `growth_tnt_dental_status_v1`, in `SOCIAL_MEDIA`. Four scope keys: `barnegat`, `brick`, `eatontown`, `staten_island`, plus aggregate `all`. Source hash `b43dbf40bc70bb84b1d260f1b5e01414862d80351bbbb41a3bb7ae2fb802de13`.
- **VERIFIED — direct source:** `/home/openclaw/social_worker/sprint_telemetry.py`, SHA-256 `93b0610a874b570acdf7400fb4a0b48fc741709dca5dced98800ca72b6b86295`; writes `growth_sprint_telemetry_v1`, preserving the separate root brand branches. Inspected source contains Meta and Google Ads collection and no TNT collection. **VERIFIED 2026-12-04 (read-only server inspection, same hash):** Google Ads is queried only for the Nu Coffee branch (customer/login `951-524-9949`, Coffee ADC). The dental branch is Meta only (`act_2219859268572177`); its Google fields are zero-filled placeholders. None of the TNT-owned Dental Google Ads customer IDs appear in this script, `meta_cohorts.py`, the TNT collector, or the `google-ads-mcp` package. Timer `nu-sprint-telemetry.timer`: `*:0/30`, `Persistent=true`, `RandomizedDelaySec=25`.
- **VERIFIED — direct GA4/GBP writer (2026-12-04):** `gbp-ga4-snapshot.service` runs `/home/openclaw/.local/lib/gbp-ga4-snapshot/gbp_ga4_snapshot.py` (SHA-256 `70850ef5ceaed724a9102a110eb17025a91176115f36c2423b6ec3ab49607115`, identical to its `growth-backups/20261202-gbp-ga4-session` copy) and writes KV `growth_gbp_ga4_v1`. Timer `gbp-ga4-snapshot.timer`: `OnCalendar=hourly`, `Persistent=true`, `RandomizedDelaySec=180`; last run December 3, 10:02 p.m. Eastern, success. The live Worker serves it read-only at `/api/growth/gbp-ga4/*`, Nu Dental only, per office and period.
- **VERIFIED — direct Meta writers (2026-12-04):** `/home/openclaw/social_worker/meta_cohorts.py` (SHA-256 `d7603a50d45c44ac7b73619a70bda9d2ee62ec594516161ecf6638289c4df0da`) writes `growth_meta_cohorts_v1`; timer `nu-meta-cohorts.timer` `*:0/15`. `sprint_telemetry.py` also writes Meta into `growth_sprint_telemetry_v1` (`root.coffee`, `root.dental`).
- **DISCREPANCY — owner brief names:** The owner's local architecture brief (December 3) names `google_analytics.py` and `google_performance.py` as the GA4/GBP collectors. Neither file was found under `/home/openclaw` to depth 6. The verified writer of the dashboard's GA4/GBP key is `gbp_ga4_snapshot.py`. The Google Performance view also links to `api.nudashboard.com/social-growth/*` (port 5225, `/mnt/nustorage/...`), whose GA4/GBP source was not inspected. Update the brief; do not relabel TNT-delivered web metrics as direct GA4/GBP telemetry.
- **VERIFIED — `nu-dental-meta.timer` (Codex read-only inspection, 2026-12-04T03:28Z):** Runs `/home/openclaw/.local/lib/nu-dental-meta/dental_meta.py --apply` every 30 minutes (SHA-256 `68ff1b0c0406d9ab900623d4951e44968710ed954287ee9eb1b8ebd35e94e0be`). Meta transport uses GET requests. `--apply` writes reporting aggregates to D1 `nu-social-dashboard` tables `growth_dental_ad_traffic` and `growth_daily_delivery`, plus local reporting locks and health receipts. Its helper resolves through the service `PYTHONPATH` to `/home/openclaw/.local/lib/nu-social-daily-results/common.py` (SHA-256 `f9d332f9d1fe78962b73debb9feb9ef43f4d20ba176923cff5aa82d9fcbc8f63`), which targets D1 `1c8b6b7e-2ddf-4705-9220-65c2dafcf0a3`. No Meta ad, budget, targeting or status mutation was found in this inspected implementation. This finding is scoped to these hashes; the owner's ad-approval rule still applies to any change. The collector was not run.
- **VERIFIED — metric rules from collector:** Missing source/day coverage remains `null`, not zero. Do not sum incomparable lead/conversion sources, average daily ratios, or equate paid sessions with ad clicks. Retain coverage, source timestamps, and reconciliation flags; no patient-level records in telemetry handoffs.
- **VERIFIED — TNT status observation:** Latest inspected status reported success at December 3, 7:05 p.m. Eastern, through December 2, with no error flag. This was a status read, not a new collector execution or freshness guarantee.

## Owner marketing rules (from local workspace sources)

Source: owner's `nu-holding-marketing` AGENTS.md/CLAUDE.md/GEMINI.md and local Nu Dental handoff briefs (dated 2026-12-03 and 2026-12-04), read by Claude Code on the owner's PC. Campaign status lines are dated observations; re-check read-only before stating current delivery.

- **VERIFIED — owner rule, TNT sessions:** TNT sessions are trusted from 2025-01-01 (reconciled to GA4 within 0–2% per office). 2026-11-11 has no TNT web data; use GA4 for that day, for anything before 2025, and outside TNT's coverage.
- **VERIFIED — owner rule, Sprint 01:** Nu Dental Sprint 01 means Meta campaign `52708321444578` (UIOLI) only. Campaign `52708224993178` is excluded and was documented PAUSED on 2026-12-04.
- **VERIFIED — owner rule, new ads and spend:** Stage new ads PAUSED. Any spend, budget, bid, targeting or status change needs the owner's explicit approval with a preview first. Nu Realty paid ads remain PAUSED.
- **VERIFIED — owner rule, Google Ads scope:** Nu Dental Google Ads accounts are owned by the agency, TNT Dental. Never query them through `google-ads-mcp` or the Nu Coffee ADC/login customer `951-524-9949`. Dental Google Ads data arrives only through TNT.
- **VERIFIED — owner rule, restricted Meta:** Never query, reference, post to or change Meta profile `100036064031949` or ad account `625142901577577`.
- **VERIFIED — owner rule, brand separation:** Keep Nu Coffee and Nu Dental accounts, credentials, cohorts, metrics and assets separate. The shared Worker, KV namespace and D1 hold both brands, separated by brand branch or table; preserve that isolation.

## Credentials and compliance boundaries

- **VERIFIED — public repository boundary:** Only sanitized context, schema metadata, source templates, synthetic fixtures, hashes, and credential-free script snapshots belong here. Actual environments, raw tokens, private source values, dumps, archives, keyrings, patient records, and screenshots remain in private storage. See [SECURITY_AND_COMPLIANCE.md](SECURITY_AND_COMPLIANCE.md).
- **VERIFIED — required server/function names:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DENTRIX_API_BASE`, `DENTRIX_OAUTH_URL`, `DENTRIX_CLIENT_ID`, `DENTRIX_CLIENT_SECRET`, `DENTRIX_ORG_ID`, `DENTRIX_UPLOAD_ENABLED`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `HUDDLE_REMINDER_CRON_SECRET`, `NUDENTAL_FROM_EMAIL`, `PAYROLL_FROM_EMAIL`; exact required/optional source references are indexed privately. Document names only, never values.
- **VERIFIED — custom auth settings:** Middleware additionally uses `NUDASHBOARD_API_KEY`, `NUDASHBOARD_SUPER_ADMIN_KEY`, `JWT_SECRET`, `OTP_EMAIL_DRY_RUN`, `OTP_FORCE_DRY_RUN`, and `GOG_KEYRING_PASSWORD`. Recover through authorized private configuration and provider consent, not Git.
- **ASSUMED — compliance certification:** This handoff does not establish BAAs, HIPAA project enablement, organization-wide compliance, breach determination, or agent authorization to access PHI. Those require the responsible organization's evidence and access decisions.

## Known issues and recent changes

- **VERIFIED — item-2 connection assessment (December 4, 18:32–18:41 Eastern):** Existing signed-in dashboard reload, aggregate CSV/PDF downloads and eight permitted reader checks passed; Supabase reports healthy. [Connection continuity](CONNECTION_CONTINUITY.md) records 147 synthetic probes plus four actual export-helper forwarding probes. Five representative human reads still return 401 with an old key under simulated rotation, while the RCM dashboard route is already independent. Report export has a separate literal guard and dependent internal reads; legacy token issuance, streaming and 11 Amazon handlers also retain inline guards. The direct MCP handshake passes, but the Dashboard proxy session GET returns 406. **VERIFIED — 18:51 Eastern follow-up:** The previously signed-out www tab returned authenticated after the owner handoff; executive overview, aggregate KPIs and four offices remained after reload. No further owner sign-in is pending; credential/OTP entry was not observed. **ASSUMED:** Other real roles, post-change sessions, each agent's own current access, external caller disposition and broader compatibility remain open. No live change or rotation; item 2 is not a passed release gate.

- **VERIFIED — PR #6 item-1 follow-up (2026-12-04T23:04:53Z):** Missing-helper handling, Request-parameter assertion, three-file package verification, actual intercepted MCP proxy tests and DNS audit guards are prepared in [the review follow-up](../phase6-hardening/READER-COMPATIBILITY.md#review-follow-up-item-1). Final run: 348 tests passed, five DNS self-checks passed, zero failures/errors/skips/unexpected effects; all 33 input hashes matched. No live installation, rotation, restart, credential renewal or new access grant. **ASSUMED:** Both other agents must review this new revision; signed-in continuity, other consumers, expiry planning and release/rollback gates remain open.

- **VERIFIED — independent PR #6 reviews:** The owner supplied Claude Code and Antigravity acknowledgements of `4369018849b00cd6b66de7c98fb094cbc2442b1b`. Claude independently ran 338 isolated tests; Antigravity performed static review, shared audit and five legacy-configuration tests, but did not run the Python suite. Neither is release approval. **ASSUMED:** Their acknowledgements do not cover this later item-1 follow-up; actual signed-in agent/dashboard access and all remaining caller/release gates still require validation.

- **VERIFIED — prepared reader compatibility (December 4, 01:47 Eastern):** [Candidate and test instructions](../phase6-hardening/READER-COMPATIBILITY.md) preserve the five readers' existing 28 GET grants without requiring the redundant application key after verified job authorization. 338 isolated tests passed, including 224 route/key combinations and actual caller helpers. No rotation, deployment, restart or new grant. **ASSUMED:** Independent agent/session checks, remaining browser/export/external consumers and rollout/rollback gates remain unresolved; the owner explicitly prohibits deployment and rotation.

- **VERIFIED — December 4 key-rotation hold:** The owner requires service continuity, including Claude Code, Antigravity and provider connections. A direct replacement is incompatible with existing callers; no production credential or deployment changed. Expanded baseline: 164 operations cataloged, 224 live denial checks passed, 327 isolated current-policy tests passed, eight scoped identities passed representative reads, and an existing signed-in KPI session refreshed successfully. See [readiness assessment](LEGACY_KEY_READINESS.md) for methods and limits. **ASSUMED:** Complete caller closure, a tested compatibility transition, post-change session/agent/job access, artifact parity and rollback remain required. Current-system results do not establish rotation readiness.

| Status | Item | Next action / boundary |
|---|---|---|
| VERIFIED | December 3 Rocket-link fix deployed; earlier source and database backups independently verified | Preserve exact release/rollback packages; no automatic deployment from this PR |
| VERIFIED | Recovery guide, technical inventory, manifests, and encrypted infrastructure supplement delivered to NAS and Spaces | Use manifest locators and hashes; do not commit private originals |
| VERIFIED | Complete replacement-host/Supabase restore drill has not been run | Plan an isolated drill with outbound actions disabled and separately authorized access |
| VERIFIED | Twelve of 21 Edge secret values recovered; remaining provider/platform values require retrieval or regeneration | Private recovery guide lists coverage; no secret disclosure in issues or PRs |
| VERIFIED | Google OAuth portability and shared collaboration/social-growth recovery are not certified; telemetry KV/D1/TNT-local data is outside the earlier core backup coverage | Obtain separate recovery evidence; do not claim full-host or full-adjacent-system backup |
| VERIFIED | Historical repository documents describe prior releases and authorizations | Read timestamps and evidence; do not promote old claims to current status |
| VERIFIED | Public-tree audit found legacy hard-coded API credential and example-password defaults | Values removed from this branch; private rotation/revocation and history review remain unresolved. No production rotation or history rewrite is claimed |
| VERIFIED | `main` has no branch protection: `GET /repos/Nudental/nudental-dashboard/branches/main` returned `protected: false` (Claude Code 2026-12-04T03:06Z; Codex independently) | PR-only is enforced by agent discipline only. Changing protection is the owner's decision |
| VERIFIED | Codex, Claude Code and Antigravity each fetched/acknowledged merged main `e68cae8` and its matching tree | Acknowledgement is commit-specific; subsequent revisions need new cross-checks. See the post-merge checkpoint above |

- **VERIFIED — change log:** Record every completed task or schema change in [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md), including timestamp, agent, branch/PR, affected files/systems, verification, and unresolved limits. Update this state and recovery manifest in the same PR when their facts change.
