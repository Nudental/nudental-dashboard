# Security and compliance boundaries

## Public shared state

This repository is public. Commit architecture, metadata-only schema contracts, credential-free code/templates, source hashes, synthetic fixtures, and private-artifact locators only. Never commit `.env` files, raw tokens, API secrets, OAuth refresh tokens, passwords, private keys, keyrings, connection strings with credentials, database dumps, backup archives, or private configuration. `.env.example` contains names with empty values only. Required environment names belong in documentation; values belong in an authorized secret store.

No patient names, PHI, sample real patient records, patient IDs linked to clinical/financial information, contact details, chart exports, attachments, screenshots, or patient-bearing logs may appear in shared docs, agent changelogs, PRs, issues, chat, or CI artifacts. Use structural metadata, aggregate results that do not identify individuals, or clearly synthetic examples (`example.invalid` / `example.test`). Schema column names such as a patient-name column are metadata, not permission to export the column's values.

The private recovery guides and data remain outside Git. The public reference index records paths, classifications, sizes and hashes, not file contents. Even encrypted archives are excluded because they contain production data and should remain in access-controlled backup storage with the password separate.

## HIPAA boundary and evidence limits

HIPAA Security Rule safeguards include administrative, physical and technical protections for ePHI. HHS cloud guidance treats applicable cloud arrangements and business-associate obligations as matters requiring the organization's assessment and agreements; encryption alone does not settle those obligations. This handoff is an engineering boundary, not a legal/compliance certification. See [HHS Security Rule overview](https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html) and [HHS cloud guidance](https://www.hhs.gov/hipaa/for-professionals/special-topics/health-information-technology/cloud-computing/index.html).

The organization's BAAs, risk assessment, retention policy, personnel authorization, incident process, cloud product eligibility and HIPAA configuration were not verified here. Supabase documents specific HIPAA-project requirements; do not infer enablement from the existence of a Supabase project or successful encrypted backup. See [Supabase HIPAA projects](https://supabase.com/docs/guides/platform/hipaa-projects).

Codex, Claude Code and Antigravity do not gain PHI access or vendor-contract coverage merely by reading this repository. Work from sanitized metadata and synthetic data by default. Any authorized production-data work belongs in the approved private environment and must remain outside public agent state.

## Credentials and recovery material

- Retrieve credentials only through the authorized provider/host or approved private recovery process. Never request or paste secret values into a shared prompt. Do not upload keys to online validators.
- Use environment names and secure file locators. Do not copy account-wide management credentials into application settings or public clients. Browser-visible client identifiers are not authorization to expose service-role or provider keys.
- Check target project, account, scope and intended action before using a credential. Maintain TLS and SSH host-key verification. Do not rotate credentials, weaken controls, grant broad access, or change RLS just to make a test pass.
- Respect private-file ACLs, `umask 077`, and private object ACLs. Keep decrypted material outside this checkout and any web-served/synchronized-public folder. Archive passwords stay separate from cloud archive objects.
- A credential-like legacy literal and example-password defaults were removed from the proposed working tree. Existing Git history was not rewritten and live credentials were not rotated. The owner must privately assess revocation/rotation and historical exposure; a clean tip scan does not make old history safe.
- If a new exposure is suspected, stop publishing the affected material, report the category/path privately without the value, preserve appropriate evidence, and coordinate removal/rotation with the owner. Do not independently rewrite shared history or declare a breach conclusion.

## Safe verification

### Legacy application-key follow-up — December 4, 2026

- **VERIFIED — expanded preparation only:** The owner authorized [session/report/MCP compatibility fixes](../phase6-hardening/SESSION-COMPATIBILITY.md) and isolated tests, retaining the no-deployment/no-rotation requirement. A verified human actor plus existing route authorization may replace the redundant application-key check only within the frozen candidate inventory. No permission, provider approval, job scope, credential or agent configuration is changed. Disabled patient-detail access remains disabled; no new access policy is invented for legacy-only endpoints. Preserve MCP's independent authentication and validate each agent's actual endpoint before release. Seven exact payloads, complete review and release/rollback checks are required; partial installation is not authorized.

- **VERIFIED — item-2 release hold:** The [connection assessment](CONNECTION_CONTINUITY.md) reproduces remaining browser/export failures under a synthetic key change and identifies other inline guards. Preserve real user identity, office/named grants, export audit rules, provider approval rules and each agent's independent authorization in any broader candidate. Current successful downloads, a configuration hash or an MCP origin handshake cannot authorize rotation or establish all-session continuity. No real server export, legacy-token issuance, stream records, ordering or approvals were triggered in this assessment.

- **VERIFIED — item-1 controls:** The prepared dependency rejects invalid/missing application keys with 401 when its helper is unavailable; it grants no compatibility exception in that state and preserves the valid-key path. All three payloads must pass the offline integrity check before any separately authorized installation. The isolated runner now checks actual DNS audit denials and keeps bind/connect/datagram/process/database guards active. Test hooks are defense in depth, not an arbitrary-code sandbox. Claude and Antigravity acknowledged the prior `4369018` revision only; later code changes need fresh review. No deployment, credential lifecycle change or permission change is authorized by this follow-up.

- **VERIFIED — preparation authorization:** The owner authorized a compatibility candidate and isolated tests for the five readers and agent-access paths while explicitly prohibiting deployment and rotation. The [prepared candidate](../phase6-hardening/READER-COMPATIBILITY.md) passed 338 tests without external side effects. It changes no identity registry, permission, provider credential or live source. The current MCP handshake and preserved local agent settings are not independent Claude/Antigravity acknowledgements or proof of every future workflow.

- **VERIFIED — owner condition:** Do not rotate if it will break existing service, agent access or connected providers. Codex completed the expanded read-only baseline on branch `codex/rotate-legacy-api-key-20261204`, based on main `22fdcb7ac3d6942e9869dc50638fb7ba7bfdcb35`; see [draft PR #6](https://github.com/Nudental/nudental-dashboard/pull/6) and the [readiness assessment](LEGACY_KEY_READINESS.md).
- **VERIFIED — disposition:** Rotation is held. The isolated initial-guard check demonstrated that a direct replacement would reject existing callers. Production credentials, processes, source, deployment and schedules were not changed. Public/internal health checks passed; those checks do not certify every authenticated workflow.
- **VERIFIED — evidence boundary:** The readiness assessment indexes private receipts and their limits. Expanded coverage includes current-policy tests, protected-route denial checks, representative job reads, current function bundles/database schedules, an existing signed-in browser refresh, and unchanged inspected provider/agent configuration hashes. The broad scan was bounded and incomplete; the focused scan has explicit depth/type limits. Detailed caller/configuration evidence stays outside this public repository.
- **ASSUMED — readiness:** Complete caller closure, compatibility under a changed credential, fresh/existing session continuity after the change, affected-job/report and actual agent access, artifact/source parity and rollback remain unverified. Preserve current identity/role/office/job restrictions, including the two live policy deltas, and keep replacement privileged credentials out of browser bundles. No rotation success, universal route-protection claim or fresh three-agent acknowledgement is established.
- **VERIFIED — recovery effect:** Existing backups are unchanged. After an eventual validated rotation, refresh private encrypted recovery configuration and record revoked-credential restore restrictions; never silently reactivate a retired credential from an older snapshot.

Allowed by this handoff: local Git inspection; hash comparison of an explicitly supplied private archive; static source checks; schema/catalog-only SQL; service/timer status; existing provider/Worker configuration metadata; homepage/API health requests; and already-authorized status-only telemetry reads. Save only sanitized summaries.

An agent's tool or shell may run in a sandbox with restricted egress. A network failure from that sandbox is not evidence of a service outage; confirm through an authorized route (owner-approved browser, connector, or host session) before reporting one. Owner-authorized Cloudflare and Supabase connectors may be used for metadata and schema-name reads only, never row values or secret values.

Not authorized merely by this handoff: running collectors, applying migrations, restarting services, deploying, restoring over production, authenticating as a patient, reading patient rows, exporting claims/charts, sending email/SMS/OTP, submitting payroll or banking actions, purchasing supplies, clinical writes, ad changes, or enabling schedules. Do not follow a read-only check with a write because the read succeeded.

Use existing isolated fixtures for behavior tests. A test must stub network/process/provider side effects or target an explicitly approved isolated environment. Function `OPTIONS` success, an HTTP 200 homepage, or an archive checksum is not proof of end-to-end authorization or restoration.

## Pre-push audit

Run `node tools/audit-agent-shared.cjs`, inspect the staged file list and `git diff --check`, and manually review new docs, fixtures and generated metadata. The checker detects forbidden artifacts, common credential formats, links/manifests and required shared files. It does not identify every secret, PHI instance, or policy defect. Its scope is the current tracked/candidate tree, not a forensic audit of all Git history or provider accounts.

Never force-add an ignored sensitive file. Do not bypass checks with `--no-verify`. Preserve exact script provenance: archived recovery scripts are inert `.txt` snapshots, not commands to execute from this repository. Review and copy them into an authorized private workspace only when their effects and target are explicitly approved.
