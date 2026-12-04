# Canonical project state — NuDental Dashboard

- **VERIFIED — scope:** This file, [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md), and [COLLABORATION_PROTOCOL.md](COLLABORATION_PROTOCOL.md) are the shared handoff for Codex, Claude Code, and Antigravity. Read all three before changes; also read [SECURITY_AND_COMPLIANCE.md](SECURITY_AND_COMPLIANCE.md). Git records shared state; private chats, credentials, browser sessions, and agent memory are not automatically shared.
- **VERIFIED — evidence date:** December 3, 2026, Eastern. Latest core live check: `2026-12-04T00:18:15Z` = December 3, 7:18 p.m. EST. Schema capture: `2026-12-04T00:13:06Z`. Timestamps are observations, not guarantees about future state.
- **VERIFIED — labels:** VERIFIED means checked against named code, a saved verification receipt, a current live configuration response, or the owner's explicit instruction, as identified. ASSUMED means unverified, incomplete, or an intended outcome that must not be treated as established. Prescriptive rules are identified as owner requirements.
- **VERIFIED — repository:** Public GitHub repository `https://github.com/Nudental/nudental-dashboard`; fetched base `origin/main` = `77a7d8a72d4c1cf813a62e0581f23d5eb821fc7e`. This handoff branch is `docs/shared-agent-recovery-handoff-20261203`. See [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md) for its PR and subsequent handoffs.
- **VERIFIED — three-agent acknowledgement of `eec7b0f`:** Codex prepared and verified revision `eec7b0f3919be7ff2075423c3f38ee11f45f7aa9` (PR #2). Claude Code independently acknowledged `eec7b0f`, passed the shared audit and all five focused tests, and confirmed schema/reference counts (owner-supplied acknowledgement record). Antigravity independently acknowledged `eec7b0f`, passed the shared audit, all five focused tests, 25/25 script-hash and catalog checks, and read-only Cloudflare metadata/status checks. See [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md) for per-agent attribution.
- **ASSUMED — verification breadth and subsequent revisions:** Three-agent acknowledgement of `eec7b0f` does not mean all live systems, credentials, or recovery procedures have been independently verified by every agent. Any newer shared-context revision requires independent acknowledgement of that new revision. Use [ONBOARDING_PROMPT.md](ONBOARDING_PROMPT.md) for onboarding and re-synchronization.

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
- **VERIFIED — adjacent D1 top-level metadata:** On `2026-12-03T21:56:31-05:00` (`2026-12-04T02:56:31Z`), Antigravity's read-only Cloudflare API `GET /accounts/bb68903c71e87ad09ab75f89ee66c2da/d1/database/1c8b6b7e-2ddf-4705-9220-65c2dafcf0a3` returned database name `nu-social-dashboard`, `num_tables: 27`, `file_size: 1269760` bytes, and `version: "production"`.
- **ASSUMED — adjacent D1 table schema and recovery:** Codex's earlier D1 schema-query operation returned HTTP 403. A successful top-level metadata GET does not establish that a schema-query operation would succeed, and the two observations are not contradictory. No permission expansion or D1 SQL query was attempted. D1 table schemas, row contents, and KV/D1 backup/restore coverage remain unverified; do not invent them or export `SOCIAL_AUTH` values into Git.

## Required telemetry separation

- **VERIFIED — owner requirement:** Keep TNT Dental's read-only reporting API feed through `tnt-dental-collector` to Cloudflare KV at **7:15 a.m. ET**, for **Barnegat, Brick, Eatontown, and Staten Island**, separate from direct Meta, GA4, and GBP telemetry associated with `sprint_telemetry.py`.
- **VERIFIED — actual TNT configuration:** `/home/openclaw/.local/lib/tnt-dental-collector/tnt_dental_collector.py`; systemd timer `OnCalendar=*-*-* 07:15:00 America/New_York`, `Persistent=true`, `RandomizedDelaySec=120`. The configured start is 7:15 ET with up to two minutes delay; preserve all three settings.
- **VERIFIED — TNT provider access:** Collector source uses provider GET requests and Cloudflare KV PUTs. Required private names are `TNT_DENTAL_API_BASE_URL` and `TNT_DENTAL_API_KEY`. Provider access remains read-only even though publishing the resulting cache writes to KV.
- **VERIFIED — separate TNT keys:** `growth_tnt_dental_v1` and `growth_tnt_dental_status_v1`, in `SOCIAL_MEDIA`. Four scope keys: `barnegat`, `brick`, `eatontown`, `staten_island`, plus aggregate `all`. Source hash `b43dbf40bc70bb84b1d260f1b5e01414862d80351bbbb41a3bb7ae2fb802de13`.
- **VERIFIED — direct source:** `/home/openclaw/social_worker/sprint_telemetry.py`, SHA-256 `93b0610a874b570acdf7400fb4a0b48fc741709dca5dced98800ca72b6b86295`; writes `growth_sprint_telemetry_v1`, preserving the separate root brand branches. Inspected source contains Meta and Google Ads collection and no TNT collection.
- **ASSUMED — direct GA4/GBP entry points:** No GA4/GBP calls were found in the inspected `sprint_telemetry.py`. However, the local marketing architecture brief (`C:/Users/admas/Documents/Claude handoff/Nu Dental/nu-dental-architecture-brief.md`, inspected locally by Antigravity on 2026-12-03) documents separate direct collectors: GA4 (`google_analytics.py`), GBP (`google_performance.py`), and Meta (`meta_cohorts.py` and `sprint_telemetry.py`). Absence of GA4/GBP calls inside `sprint_telemetry.py` therefore does not establish that direct GA4/GBP collection is absent. Direct on-host source/runtime verification of those separate scripts and timers remains unverified; preserve the owner's separation requirement and resolve read-only on-host before changing collectors. Do not relabel TNT-delivered web metrics as verified direct GA4/GBP telemetry.
- **VERIFIED — metric rules from collector:** Missing source/day coverage remains `null`, not zero. Do not sum incomparable lead/conversion sources, average daily ratios, or equate paid sessions with ad clicks. Retain coverage, source timestamps, and reconciliation flags; no patient-level records in telemetry handoffs.
- **VERIFIED — TNT status observation:** Latest inspected status reported success at December 3, 7:05 p.m. Eastern, through December 2, with no error flag. This was a status read, not a new collector execution or freshness guarantee.

## Credentials and compliance boundaries

- **VERIFIED — public repository boundary:** Only sanitized context, schema metadata, source templates, synthetic fixtures, hashes, and credential-free script snapshots belong here. Actual environments, raw tokens, private source values, dumps, archives, keyrings, patient records, and screenshots remain in private storage. See [SECURITY_AND_COMPLIANCE.md](SECURITY_AND_COMPLIANCE.md).
- **VERIFIED — required server/function names:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DENTRIX_API_BASE`, `DENTRIX_OAUTH_URL`, `DENTRIX_CLIENT_ID`, `DENTRIX_CLIENT_SECRET`, `DENTRIX_ORG_ID`, `DENTRIX_UPLOAD_ENABLED`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `HUDDLE_REMINDER_CRON_SECRET`, `NUDENTAL_FROM_EMAIL`, `PAYROLL_FROM_EMAIL`; exact required/optional source references are indexed privately. Document names only, never values.
- **VERIFIED — custom auth settings:** Middleware additionally uses `NUDASHBOARD_API_KEY`, `NUDASHBOARD_SUPER_ADMIN_KEY`, `JWT_SECRET`, `OTP_EMAIL_DRY_RUN`, `OTP_FORCE_DRY_RUN`, and `GOG_KEYRING_PASSWORD`. Recover through authorized private configuration and provider consent, not Git.
- **ASSUMED — compliance certification:** This handoff does not establish BAAs, HIPAA project enablement, organization-wide compliance, breach determination, or agent authorization to access PHI. Those require the responsible organization's evidence and access decisions.

## Known issues and recent changes

| Status | Item | Next action / boundary |
|---|---|---|
| VERIFIED | December 3 Rocket-link fix deployed; earlier source and database backups independently verified | Preserve exact release/rollback packages; no automatic deployment from this PR |
| VERIFIED | Recovery guide, technical inventory, manifests, and encrypted infrastructure supplement delivered to NAS and Spaces | Use manifest locators and hashes; do not commit private originals |
| VERIFIED | Complete replacement-host/Supabase restore drill has not been run | Plan an isolated drill with outbound actions disabled and separately authorized access |
| VERIFIED | Twelve of 21 Edge secret values recovered; remaining provider/platform values require retrieval or regeneration | Private recovery guide lists coverage; no secret disclosure in issues or PRs |
| VERIFIED | Google OAuth portability and shared collaboration/social-growth recovery are not certified; telemetry KV/D1/TNT-local data is outside the earlier core backup coverage | Obtain separate recovery evidence; do not claim full-host or full-adjacent-system backup |
| VERIFIED | Historical repository documents describe prior releases and authorizations | Read timestamps and evidence; do not promote old claims to current status |
| VERIFIED | Public-tree audit found legacy hard-coded API credential and example-password defaults | Values removed from this branch; private rotation/revocation and history review remain unresolved. No production rotation or history rewrite is claimed |
| VERIFIED | `main` branch protection is currently disabled (`protected: false`, observed `2026-12-03T20:17:01-05:00` via GitHub API `list_branches`) | Server-side protection does not currently enforce PR-only merges; the written PR-only protocol remains binding on all agents (never push directly to `main`) |
| VERIFIED | Three-agent acknowledgement completed for handoff commit `eec7b0f3919be7ff2075423c3f38ee11f45f7aa9` (Codex, Claude Code, Antigravity) | Does not certify independent per-agent verification of live systems/credentials/restore drills; any new shared-context revision requires fresh acknowledgements |

- **VERIFIED — change log:** Record every completed task or schema change in [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md), including timestamp, agent, branch/PR, affected files/systems, verification, and unresolved limits. Update this state and recovery manifest in the same PR when their facts change.
