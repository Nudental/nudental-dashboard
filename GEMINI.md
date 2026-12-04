# Antigravity / Gemini entry point

Pull/fetch the latest applicable changes safely before work. Read the canonical shared state directly:

- [.agent-shared/PROJECT_STATE.md](.agent-shared/PROJECT_STATE.md)
- [.agent-shared/RECOVERY_MANIFEST.md](.agent-shared/RECOVERY_MANIFEST.md)
- [.agent-shared/COLLABORATION_PROTOCOL.md](.agent-shared/COLLABORATION_PROTOCOL.md)
- [.agent-shared/SECURITY_AND_COMPLIANCE.md](.agent-shared/SECURITY_AND_COMPLIANCE.md)

These are the single source of truth for Antigravity, Claude Code and Codex. Also follow [AGENTS.md](AGENTS.md), existing [README.md](README.md), backend reconstruction rules, Phase 5/6 instructions and production-release controls. Preserve the canonical `recovered-frontend/`, pinned toolchain, production/QA separation, accounting evidence and office/role boundaries.

Use one agent per branch/task and a separate worktree; all changes go through a PR, never a direct main push. Preserve the TNT 7:15 a.m. ET four-office reporting feed and its separation from direct telemetry. Record completed tasks/schema changes in [.agent-shared/CHANGELOG_AGENTS.md](.agent-shared/CHANGELOG_AGENTS.md). Do not commit credentials, PHI, real patient examples, or recovery archives. Run `node tools/audit-agent-shared.cjs` before push. Acknowledge exact repository/context SHAs and disclose unverified access or implementation assumptions.
