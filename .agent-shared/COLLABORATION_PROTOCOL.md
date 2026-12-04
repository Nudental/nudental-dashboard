# Collaboration protocol — Codex, Claude Code, Antigravity

These are the owner's required coordination rules. They apply equally to each agent. [PROJECT_STATE.md](PROJECT_STATE.md), [RECOVERY_MANIFEST.md](RECOVERY_MANIFEST.md), and this protocol are the canonical shared context. [SECURITY_AND_COMPLIANCE.md](SECURITY_AND_COMPLIANCE.md) is mandatory.

## Start every task with synchronization

1. Inspect `git status --short --branch`, remotes, worktrees, current branch and HEAD. Preserve other worktrees and uncommitted changes. Never reset, clean, stash, force-push, or switch another agent's checkout to obtain a clean tree.
2. Fetch the latest remote refs. On a clean local main, use `git pull --ff-only origin main`. If main belongs to another task/worktree, fetch `main` explicitly and create your own worktree from the fetched `origin/main`; do not modify that checkout. On an existing task branch, pull its upstream with `--ff-only`, then deliberately merge the fetched main if needed. Resolve conflicts in your own branch and rerun affected checks. Never silently rebase a branch another agent uses.
3. Pull the latest changes and read `.agent-shared/PROJECT_STATE.md` and `.agent-shared/RECOVERY_MANIFEST.md` before making changes. Also read this protocol, security rules, [CHANGELOG_AGENTS.md](CHANGELOG_AGENTS.md), and applicable root/nested instructions. Re-read after any relevant update.
4. List open PRs and inspect overlaps. The pending handoff PR must be read before it merges; a main-only checkout does not contain its context yet. During onboarding, fetch the handoff branch and read it in an isolated worktree. Before implementation, use the agreed merged base or a clearly documented dependent PR base.
5. Report an acknowledgement containing agent name, repository, branch, HEAD, fetched main SHA, handoff/context commit, task scope, read files, available verification access, discrepancies, and blockers. Never report synchronization from memory alone. Missing private credentials are an access boundary, not permission to copy another agent's tokens.

## Ownership and concurrent work

- One agent per branch or task. Use distinct branches, e.g. `codex/<task>`, `claude/<task>`, `antigravity/<task>`, and distinct worktrees when sharing a machine. Name the owner and file/system scope in the draft PR before overlapping implementation. A second agent reviews without editing that branch.
- Never push directly to `main`. Push your own branch and open a pull request. Do not merge your own handoff or another agent's PR merely because tools permit it; follow the user's authorization and repository review process.
- Before touching a shared hotspot, reconcile with open PR owners/user instructions. Do not overwrite pending changes. Use a dedicated coordination task if two branches need the same schema or deployment resource.
- Keep PR diffs scoped. A merge, schema change, credential rotation, deployment, collector run, and provider transaction are distinct actions with distinct effects. A documentation/recovery task does not authorize those production actions.
- Do not share live PHI, secrets, raw logs, account sessions, or private recovery archives through Git, chat, PR comments, shared-agent files, or model memory. Shared state is the versioned sanitized context and evidence locators.

## Mandatory telemetry invariants

- Preserve TNT Dental's **read-only reporting API** feed through `tnt-dental-collector` to Cloudflare KV at **7:15 a.m. America/New_York**, across **Barnegat, Brick, Eatontown, Staten Island**.
- Preserve the observed timer's `Persistent=true` and `RandomizedDelaySec=120`; do not replace local-time scheduling with a fixed UTC cron that drifts with DST.
- Keep TNT keys `growth_tnt_dental_v1` and `growth_tnt_dental_status_v1` separate from `growth_sprint_telemetry_v1` and the direct Meta/GA4/GBP telemetry family associated with `sprint_telemetry.py`. Never merge the feeds, rename their provenance, double-count metrics, or change coverage without an explicit scoped review.
- Direct telemetry is several collectors, not one: `sprint_telemetry.py` (Meta; Google Ads for Nu Coffee only) → `growth_sprint_telemetry_v1`; `meta_cohorts.py` → `growth_meta_cohorts_v1`; `gbp_ga4_snapshot.py` → `growth_gbp_ga4_v1`. Keep each separate from the TNT keys. Do not invent wiring or silently add/replace collectors.
- Never use `google-ads-mcp` or the Nu Coffee Google Ads ADC/login customer against TNT-owned Dental accounts. Never query or modify Meta profile `100036064031949` or ad account `625142901577577`. Keep Nu Coffee and Nu Dental data, credentials and cohorts separate inside shared Worker/KV/D1 resources.
- Preserve four-office identifiers, source timestamps, unknown/null coverage, distinct conversion/lead definitions, and root brand isolation. Do not write back to TNT or mutate ads, GBP listings, GA4 configuration, publishing schedules, or budgets during telemetry verification.
- Do not run either collector as a smoke test: collection can update local databases/KV and consume provider requests. Prefer metadata, timer status, source inspection, or status-only reads approved for the task.

## Change recording and completion

- Log every completed task or schema change in `.agent-shared/CHANGELOG_AGENTS.md`: ISO timestamp with timezone, agent, branch and PR, scope, concrete summary, verification results, deployment/schema effect, and unresolved risks. Use aggregate or synthetic information only.
- Update PROJECT_STATE and RECOVERY_MANIFEST in the same PR when architecture, route, environment-name requirements, schema, backup coverage, or restore procedure changes. Each state claim must remain VERIFIED with source/time or ASSUMED with a next verification step.
- Schema PRs must identify migration filename/version, target schema, dependent callers, RLS/grant/office boundaries, idempotence, transaction/rollback plan, data-preservation checks, and whether they are proposed or actually applied. Do not claim an unapplied migration is live.
- Run `node tools/audit-agent-shared.cjs` and relevant focused tests before staging/push. Inspect `git diff --check`, staged file list, and staged diff without exposing values. Any secret/PHI suspicion requires private remediation; never paste the candidate value into the log.
- At handoff, record pushed commit/PR, checks, known blockers, whether production changed, and which agent owns the next task. Read-only reviewers confirm against a specific SHA. “Synced” is not an indefinite claim after new commits arrive.

## Existing workspace rules remain in force

- Canonical frontend is `recovered-frontend/`; root `src/` is legacy. Preserve Node/toolchain pins, reviewed lockfiles, source/materializer provenance, and the README's install/test commands.
- Production and QA use separate credentials, databases, roles, artifacts, and execution guards. Never serve a preserved production build as QA or execute materialized live backend code as a test.
- Preserve existing role/office scope, workflow protections, accounting evidence/correction freezes, notification policies, and the migration/deployment gates in `phase5-reconciliation/`, `phase6-hardening/`, and `production-release/`. Dated historical evidence is not current authorization.
- Synced ChatGPT project `sources/` files, if present in a workspace, remain read-only reference material.
- Follow user-authorized provider-native email scheduling and configured sender/signature rules for any separate email task. This handoff authorizes no outbound email or message.
