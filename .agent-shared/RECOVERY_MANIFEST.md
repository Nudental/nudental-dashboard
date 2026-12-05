# Recovery manifest — canonical shared index

## Legacy-key audit and restore boundary — December 4, 2026

- **VERIFIED — item-2 candidate package:** The [session compatibility follow-up](../phase6-hardening/SESSION-COMPATIBILITY.md) prepares exactly seven private payloads: the two entries, report module, two identity-compatibility helpers, frozen route JSON and MCP proxy helper. Its separate offline verifier rejects missing/altered/extra/symlinked files. Original input snapshots and earlier candidates remain intact. Final passing receipts are under the private `compatibility/session-tested-final/` workspace: 382 tests passed at `2026-12-05T00:25:36Z`, no unexpected effects, and all seven payload hashes matched before/after. This is not an installation, tested rollback, new backup or authorization to restore over production.

- **VERIFIED — earlier item-2 assessment:** [Connection continuity](CONNECTION_CONTINUITY.md) indexes the private current-access, source inventory and isolated diagnostic receipts. That assessment changed documentation only, against implementation `9dbbad8`; the later proposed package is described above. The five inspected live source hashes match the reviewed snapshots, while two service PIDs have changed since the morning observation outside this task. No recovery archive, deployment, credential or service was changed by the assessment. Do not mistake these receipts for a full compatibility release or refreshed backup.

- **VERIFIED — item-1 package check:** The [review follow-up](../phase6-hardening/READER-COMPATIBILITY.md#review-follow-up-item-1) requires the two transformed entry files and `api_reader_compatibility.py` to match the reviewed inputs/helper exactly; missing, changed, unpatched or symlinked payloads fail the offline check. The runner checks before/after tests without importing the application and records `release_approved: false`. Recheck the exact installation payload and live-source drift before a separately authorized release. This is not an installation or rollback procedure and does not refresh the existing backups.

- **VERIFIED — prepared source only:** The [reader compatibility candidate](../phase6-hardening/READER-COMPATIBILITY.md) and isolated test receipt are new private working artifacts, not a deployed release or a Synology/Spaces backup refresh. Its two private entry files retain production literals and must remain outside Git. Recoverable original inputs and candidate hashes are indexed in private test evidence; validate a release-specific rollback before any later authorized installation.

- **VERIFIED:** The [legacy-key readiness assessment](LEGACY_KEY_READINESS.md) records the expanded current-system audit and indexes its private evidence. Rotation remains held; no provider, agent, job, SSH or Supabase credential was changed and no new recovery package was produced.
- **VERIFIED:** Existing dated backups remain valid only for their recorded scope and revision. The audit's copied source/configuration metadata and function bundles are private working evidence, not a verified replacement for those backups.
- **ASSUMED:** Before a future rotation, capture the exact compatible source/configuration and validate rollback. After a validated rotation, refresh encrypted configuration backups on Synology and Spaces and verify both readbacks. Record retired-key restore restrictions so an old archive cannot silently reactivate the exposed credential. Do not overwrite historical archives or publish credential values.

## What is in Git versus private storage

**VERIFIED:** The authoritative private December 3 recovery guide and its offline HTML, schema/table/function inventories, raw verification receipts and encrypted archives were delivered to Synology and private DigitalOcean Spaces. This public repository contains a sanitized architecture, metadata-only schema catalog, hashes, private-artifact locators, and credential-free historical script snapshots. It contains no data backup or usable secret values.

- [recovery/reference-index.json](recovery/reference-index.json): complete top-level file index for the six recovery/validation work directories, with original absolute paths, byte sizes, SHA-256, classification, and tracked script-snapshot path where applicable. Nested source/release/database contents are indexed by the original package manifests, not duplicated in Git.
- [recovery/backup-packages.json](recovery/backup-packages.json): exact six encrypted package names, sizes, SHA-256 and NAS/Spaces locations.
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

## Merged-main backup — December 3, 2026

- **VERIFIED — revision:** Main `e68cae834ca2dc82ca918afd9ef6a0c22c262635`, tree `ae1d8b8297620f3033394c38746e610495d7bd07`, following regular merges #2 → #4 → #3. All three agents acknowledged this exact baseline; the package includes their synchronization receipt. Later documentation changes are outside this snapshot.
- **VERIFIED — package:** `NU-Dashboard-merged-main-e68cae8-2026-12-03.7z`, 11,388,993 bytes; SHA-256 `3fa5f6979f053569f01c432dbe0dbc78a5efb1fa47a955b7d4a96ef429c28429`. Its metadata is in [recovery/backup-packages.json](recovery/backup-packages.json).
- **VERIFIED — Synology:** `\\HomeNAS.local\Business\NU-Dental\Backups\Recovery-Reference\2026-12-03\merged-main-e68cae8-final`.
- **VERIFIED — Spaces:** `s3://yabezy-photos/backups/nu-dental/recovery-reference/2026-12-03/merged-main-e68cae8-final/`, region nyc3. Objects are owner-only; anonymous GETs returned 403.
- **VERIFIED — contents:** Exact tracked source (1,675 files), a self-contained Git bundle of main and all reachable history, sanitized shared documentation (46 files), a per-file hash/blob manifest, restore instructions and the merge/synchronization receipt. The shared-doc ZIP is also available independently beside the encrypted archive. The existing recovery password remains separate in the authorized registry and was not uploaded.
- **VERIFIED — checks (2026-12-04T04:33:19.127Z):** Both destinations were fully read/downloaded and SHA-256 matched. Each encrypted copy was independently decrypted, every payload and source blob matched, and its Git bundle reconstructed in a separate empty repository with `git fsck --full --strict` passing and the expected main SHA/tree. This is a source/history restoration test, not a full service/database restore.
- **VERIFIED — receipts:** `BACKUP-DELIVERY-VERIFIED.json` is saved at both destinations; SHA-256 `cd28078e864c8d4a4334f44f2e21ddf526aa4482d1501bd13631f7ee78433bb4`. It combines `SYNOLOGY-VERIFIED.json` and `SPACES-VERIFIED.json`; the final receipt itself was read back and hashed at both destinations. `DELIVERY-MANIFEST.json` lists the delivered artifacts.
- **VERIFIED — restore:** Verify the encrypted archive, extract privately using 7-Zip, compare payload hashes with `BACKUP-MANIFEST.json`, then follow `RESTORE-MERGED-MAIN.md`. For Git reconstruction, initialize a NEW empty repository with git init --initial-branch=recovery-staging and fetch the bundle's `refs/remotes/origin/main` into `refs/heads/main`; check out main and verify the full SHA/tree above. Do not deploy or execute recovered code merely to inspect it.
- **VERIFIED — preliminary-copy boundary:** The sibling NAS directory `merged-main-e68cae8` is explicitly marked `INCOMPLETE-DO-NOT-RESTORE.txt`; its initial shallow-history bundle failed restoration. Use only `merged-main-e68cae8-final` and the verified receipt. The corrected bundle was created after fetching complete history.
- **VERIFIED — limits:** No new database export, cloud configuration backup, migration or deployment. Existing data/service packages, shared-service exclusions, credential gaps and untested full-application recovery remain unchanged. Unrelated branches/tags and GitHub discussions/settings are not included in the main-reachable bundle.
