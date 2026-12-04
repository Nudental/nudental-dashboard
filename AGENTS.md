# Codex and repository-agent instructions

Before making changes, pull/fetch the latest applicable changes using a safe fast-forward workflow, then read the canonical shared context:

- [.agent-shared/PROJECT_STATE.md](.agent-shared/PROJECT_STATE.md)
- [.agent-shared/RECOVERY_MANIFEST.md](.agent-shared/RECOVERY_MANIFEST.md)
- [.agent-shared/COLLABORATION_PROTOCOL.md](.agent-shared/COLLABORATION_PROTOCOL.md)
- [.agent-shared/SECURITY_AND_COMPLIANCE.md](.agent-shared/SECURITY_AND_COMPLIANCE.md)

These files are the single source of truth for shared agent state. Follow their verification labels, branch ownership, PR-only workflow, telemetry separation, and task/schema changelog requirements. They do not confer production deployment, provider-write, PHI, or credential-sharing authority.

Preserve the existing rules in [README.md](README.md), [recovered-backend/README.md](recovered-backend/README.md), and the applicable Phase 5, Phase 6 and production-release instructions. The canonical frontend is `recovered-frontend/`; keep its pinned toolchain and production/QA separation. Preserve accounting evidence and existing role/office/workflow boundaries. Do not edit synced project `sources/` references or another agent's worktree. User-specific provider-native email scheduling and sender/signature rules remain applicable to separately authorized email tasks.

Record completed tasks and schema changes in [.agent-shared/CHANGELOG_AGENTS.md](.agent-shared/CHANGELOG_AGENTS.md). Run `node tools/audit-agent-shared.cjs` before push. Never push directly to main.
