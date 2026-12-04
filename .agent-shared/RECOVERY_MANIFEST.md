# Recovery manifest — canonical shared index

## What is in Git versus private storage

**VERIFIED:** The authoritative private December 3 recovery guide and its offline HTML, schema/table/function inventories, raw verification receipts and encrypted archives were delivered to Synology and private DigitalOcean Spaces. This public repository contains a sanitized architecture, metadata-only schema catalog, hashes, private-artifact locators, and credential-free historical script snapshots. It contains no data backup or usable secret values.

- [recovery/reference-index.json](recovery/reference-index.json): complete top-level file index for the six recovery/validation work directories, with original absolute paths, byte sizes, SHA-256, classification, and tracked script-snapshot path where applicable. Nested source/release/database contents are indexed by the original package manifests, not duplicated in Git.
- [recovery/backup-packages.json](recovery/backup-packages.json): exact five encrypted package names, sizes, SHA-256 and NAS/Spaces locations.
- [recovery/scripts/README.md](recovery/scripts/README.md): original scripts preserved as inert `.txt` files, effect classification and private-input requirements. Do not execute them from this checkout.
- [recovery/verified-context.json](recovery/verified-context.json): sanitized observation timestamps and recovery boundaries.
- [schema/postgres-catalog.json](schema/postgres-catalog.json): live structural metadata only; this is not a backup.
- [schema/telemetry-kv-contract.json](schema/telemetry-kv-contract.json): adjacent Worker/KV bindings and contracts; no KV values or authentication state.
- [FILE_INDEX.md](FILE_INDEX.md): exact repository paths for this handoff.

## Original reference locations

**VERIFIED — local reference root:**

`C:/Users/admas/.codex/.chatgpt-projects/g-p-6999ced95aa08191b290097cf9c1351e/outputs/2026-12-03/`

| Status | Directory | Contents / restore purpose |
|---|---|---|
| VERIFIED | `dashboard-recovery-reference/` | `NU-Dental-Dashboard-Recovery-Reference-2026-12-03.md` and `.html`, `TECHNICAL-INVENTORY.md`, CSV inventories, evidence/receipts, encrypted infrastructure supplement |
| VERIFIED | `rocket-database-backup/` | `BACKUP-STATUS.md`, `RESTORE.md`, `BACKUP-DELIVERY-VERIFIED.json`, `PACKAGE-CONTENTS-VERIFIED.json`, database archive and export/verification tooling |
| VERIFIED | `rocket-backup-delivery/` | Source, validation and deployed-release archives; package manifests, `BACKUP-VERIFIED.json`, receipts and restoration tooling |
| VERIFIED | `rocket-deployment/` | `DEPLOYED.md`, `frontend.tar.gz`, release manifest, live HTTP/UI verification, original deployment tooling |
| VERIFIED | `rocket-link-validation/` | Validation review, original/candidate function source, offline notification tests and release preparation evidence |
| VERIFIED | `rocket-live-smoke/` | Predeployment live-smoke evidence and public read-only check helper |

**VERIFIED:** The index records local locators as recovery evidence; their existence on a different agent's computer is not implied. **ASSUMED:** Each new agent's NAS, Spaces, SSH and provider access must be established separately. Do not copy credentials between agents to bypass access controls.

## Durable destinations

| Status | Package group | Synology UNC directory | Spaces prefix in `yabezy-photos` / `nyc3` |
|---|---|---|---|
| VERIFIED | Original source, review and deployed release | `\\HomeNAS.local\Business\NU-Dental\Backups\Rocket\2026-12-03` | `backups/nu-dental/rocket/2026-12-03/` |
| VERIFIED | PostgreSQL/Storage/core middleware | `\\HomeNAS.local\Business\NU-Dental\Backups\Database\2026-12-03` | `backups/nu-dental/database/2026-12-03/` |
| VERIFIED | Full private reference and infrastructure supplement | `\\HomeNAS.local\Business\NU-Dental\Backups\Recovery-Reference\2026-12-03` | `backups/nu-dental/recovery-reference/2026-12-03/` |

The Business share was mapped as `B:` and Personal share as `P:` on the preparing PC. The archive password is stored separately in the owner's private recovery registry; the private guide identifies its NAS Personal-share and local Backup Recovery locators. It was not uploaded to DigitalOcean and must not enter this repository, PRs or shared prompts. A new administrator must obtain authorized access to that registry.

## Coverage and verification

| Status | Material | Observed verification |
|---|---|---|
| VERIFIED | Original source archive | 1,690 files checked after independent NAS/Spaces extraction; Git mirror `fsck --full` passed |
| VERIFIED | Current release | 38 public release files matched hashes; nine updated functions verified; nine browser smoke checks and 77 offline differential cases passed in the recorded December 3 release task |
| VERIFIED | Main database | Snapshot December 3 11:54:25 a.m. Eastern; 353 tables / 1,171,575 rows accounted for by full PostgreSQL archive decode and snapshot counts |
| VERIFIED | Storage objects | All 126 bodies across six private buckets exported and hashed; metadata alone is insufficient for file recovery |
| VERIFIED | Core SQLite stores | Three online copies; 1,986,641 rows combined; every copy passed SQLite integrity checks |
| VERIFIED | Database recovery package | 427 files / 5,597,114,984 uncompressed bytes independently decoded and hashed; encrypted NAS/Spaces copies fully read back and matched |
| VERIFIED | Functions/configuration | 26 live functions / 33 source files, project configuration, available project/provider values, root encryption key, live middleware source and dependency inventories |
| VERIFIED | Infrastructure supplement | 20 files; includes effective tunnel wrapper/drop-in and remote routing/DNS snapshot, deployment/Spaces credentials and selected scheduler references; stored only encrypted outside Git |
| VERIFIED | Access | Recorded Spaces checks were owner-only ACL with anonymous HTTP 403; password remains separate |
| ASSUMED | Full restore success | Replacement Supabase/project/server end-to-end restore has not been performed; decode/hash checks do not establish it |

## Restoration sequence

1. Identify the affected layer and recover authorized cloud-account, backup and password-store access. Preserve incident evidence privately. A website outage, provider failure, database error and expired consent have different recovery paths.
2. Read the private `RESTORE.md`, this manifest, package inventory and original receipt before selecting artifacts. Verify the exact encrypted archive with `node tools/verify-recovery-manifest.cjs --file <PRIVATE_ARCHIVE> --sha256 <EXPECTED_SHA256>`. This helper only reads/hashes the named file.
3. Decrypt/extract in an approved private directory outside the repository. Compare package contents against their embedded manifests. Keep schedules and all outbound provider actions disabled in a recovery test.
4. Restore to a compatible isolated PostgreSQL 17/Supabase target. Reconcile managed Auth/Storage/Realtime objects, roles, policies, grants, constraints and sequences using a reviewed archive TOC. Do not blindly use `--clean` on production. Reset custom-role passwords as required.
5. Preserve/reconcile the pgsodium root-key requirement before relying on encrypted Vault data. Restore all private Storage file bodies using the bucket/key manifest, not only SQL metadata. Account for shared Nu Realty schemas and files.
6. Restore all 26 function sources/settings and reviewed target-specific credentials. Twelve of 21 listed Edge secret values were recovered; retrieve/reissue missing provider values and regenerate target-platform values. Do not print them. Validate SMTP, SMS, OAuth and Google/gog authorization privately before enabling sends.
7. Restore the actual Python 3.14.6 environments, source/configuration, three SQLite copies while destination services are stopped, systemd units and effective overrides. Reconnect shared collaboration/social-growth dependencies separately; their complete applications/data are not certified by the core kit.
8. Restore or explicitly redeploy the exact frontend package, or rebuild with reviewed target URLs/client inputs if the backend changes. Cloudflare Pages direct-upload is separate from Git. Rebind DNS/tunnel routing while preserving other shared hostnames and production auth port 8002.
9. Test fresh sign-in/office scope/private files/representative reads in an isolated approved environment. No email, OTP, provider write or business submission merely to inspect a backup. Any controlled live-message test requires its own task authorization and test recipient.
10. After approved cutover, selectively resume schedules, monitor error/data timestamps, make a fresh backup, and update shared state/changelog in a PR. A frontend rollback does not undo database writes or restore Edge Functions.

Current official instructions: [Supabase restoration](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), [PostgreSQL pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html), [Cloudflare Pages rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/). Verify platform/version changes before execution.

## Open recovery boundaries

- **VERIFIED (2026-12-04, Claude Code):** The private guide and technical inventory were read on the owner's PC. The five archive SHA-256 values in `TECHNICAL-INVENTORY.md` match [recovery/backup-packages.json](recovery/backup-packages.json). `REFERENCE-NAS-VERIFIED.json` records 16 files with full readback hash match at 2026-12-03T22:43:52Z. The guide's gap list (untested full restore, 9 of 21 Edge secrets unrecovered, Google OAuth portability, SSH key portability, account/MFA recovery, shared services) matches this manifest. Reading the guide does not establish restoration.

- **VERIFIED:** This is a one-time dated backup set, not continuous replication or a full machine image. The later live schema contains an additional Realtime partition; the earlier backup is not silently updated by this handoff.
- **VERIFIED:** Adjacent telemetry KV/D1 and `/home/openclaw/.local/share/tnt-dental-collector/tnt_dental.sqlite3` are outside the earlier core backup's demonstrated coverage. Worker bindings are documented, but no authentication KV values or telemetry database were exported by this task.
- **VERIFIED (2026-12-04):** D1 `nu-social-dashboard` table names are now known (27 tables, via the Cloudflare connector; see PROJECT_STATE). It holds mixed Nu Coffee/Nu Dental data and credential/auth-state tables, so any export must stay in private encrypted storage. Direct GA4/GBP writer is `gbp_ga4_snapshot.py` → `growth_gbp_ga4_v1`; its source and the `gbp-ga4-snapshot` and other adjacent collectors are not in the core backup.
- **ASSUMED:** D1 column schema and data restore coverage, and KV backup coverage, need separate evidence. Do not expand permissions or rerun collectors merely to remove an ASSUMED label.
- **VERIFIED:** Some provider secrets, custom-role passwords, portable Google OAuth restore, complete shared-service/volume contents, SSH-key portability and account/MFA recovery remain outside certified coverage. The private guide details the exact gaps.
- **VERIFIED:** Legacy credential values were removed from current proposed source/examples only. Rotation/revocation and historical Git exposure require a private follow-up. Existing history and live settings were not changed.
- **ASSUMED:** RTO/RPO, restoration readiness and HIPAA compliance cannot be inferred from this manifest; no recovery-time guarantee is established.
