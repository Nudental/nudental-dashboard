# Claude Code entry point

Pull/fetch the latest applicable changes safely before work. Read these canonical shared files directly; do not substitute chat history or an older summary:

- [.agent-shared/PROJECT_STATE.md](.agent-shared/PROJECT_STATE.md)
- [.agent-shared/RECOVERY_MANIFEST.md](.agent-shared/RECOVERY_MANIFEST.md)
- [.agent-shared/COLLABORATION_PROTOCOL.md](.agent-shared/COLLABORATION_PROTOCOL.md)
- [.agent-shared/SECURITY_AND_COMPLIANCE.md](.agent-shared/SECURITY_AND_COMPLIANCE.md)

They are the single source of truth for Codex, Claude Code and Antigravity coordination. Also follow [AGENTS.md](AGENTS.md), existing [README.md](README.md), backend reconstruction rules, Phase 5/6 boundaries and production-release controls. Preserve the canonical `recovered-frontend/` entry, pinned toolchain, production/QA separation, accounting evidence and office/role protections.

Use your own branch/worktree and PR; never push directly to main or edit another agent's task branch. Keep the TNT 7:15 a.m. ET four-office read-only reporting feed separate from direct telemetry. Log completed tasks/schema changes in [.agent-shared/CHANGELOG_AGENTS.md](.agent-shared/CHANGELOG_AGENTS.md). No raw secrets, PHI, real patient examples, or private recovery archives in shared state. Run `node tools/audit-agent-shared.cjs` before push. Report synchronization against exact commits and label unverified access/wiring as ASSUMED.
