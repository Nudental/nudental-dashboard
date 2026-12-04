# Scoped-reader compatibility candidate — not deployed

Prepared December 4, 2026, by Codex on `codex/rotate-legacy-api-key-20261204`,
[draft PR #6](https://github.com/Nudental/nudental-dashboard/pull/6).
The owner authorized preparation and tests only. Do not rotate a key, deploy,
restart a service, alter a permission, or treat this result as release approval.

## Change and limits

The five existing reader identities currently encounter an additional legacy
application-key check after their scoped identity has been validated. The new
[api_reader_compatibility.py](api_reader_compatibility.py) recognizes only those
five names and the 28 exact GET grants observed in their existing registry.
It requires the middleware-verified `JobIdentity`, matching forwarding context,
one validly shaped bearer header, existing registry membership and existing
route policy. Disabled/expired credentials and disallowed routes are still
rejected by the unchanged authentication middleware. No registry grant changes.

[prepare-reader-compatibility.py](../tools/prepare-reader-compatibility.py) is a
pure, checksum-pinned source transformer for private copies of `main.py` and
`main_candidate.py`. It changes only the initial application-key condition in
`verify_api_key`; payroll identity checks, return values, route bodies and all
other bytes remain unchanged. Drifted or already-patched inputs are rejected.
The deployment candidate consists of these two private files plus the new
helper module. It is not installed in either live service.

Existing callers may continue sending their old application-key header while
their own valid scoped identity supplies authorization. No replacement secret
is sent to browsers or distributed to callers. Human/browser checks, the
separate MCP bearer, provider credentials, job expiry and all role/office
policies remain unchanged. In particular, do not overwrite the two newer live
policy modules with the older preservation copies.

The Collaboration caller still has its existing nonempty application-key
configuration precondition. This preparation does not remove that environment
entry, rewrite caller files, or change startup/scheduler behavior. It also does
not resolve browser, export, legacy-token or unidentified external consumers.
It is not a complete key-retirement implementation.

## Validation

At `2026-12-04T06:47:07Z`, **338 tests passed**, zero failures/errors/skips and
zero attempted blocked external side effects: 327 existing current-policy tests
plus 11 compatibility tests. Three historical pre-hardening reproductions were
explicitly excluded; three existing helper tests use the current helper rather
than reapplying an old migration. The test log stays private.

The new tests include:

- 224 successful combinations: all 28 configured reader paths, both API entry
  files, and current/old/invalid/missing application keys, with valid scoped
  identities and a synthetic replacement server key.
- The actual five request helpers, extracted without importing or starting their
  applications, performing six intercepted requests through the candidate ASGI
  middleware. This includes one bounded prewarmer iteration with sleep replaced.
- Prepatch failures for all five readers, missing/invalid/expired/disabled job
  credentials, duplicate authorization headers, off-scope routes, writes and
  attempted registry-only scope expansion.
- Unchanged human-session responses under synthetic administrator/office roles,
  preserved Plaid read behavior and the actual separate MCP verifier accepting
  its synthetic credential while rejecting application/job keys.
- Exact input hashes, no changes outside the dependency, and rejection of
  source drift. Synthetic route bodies replace business operations; production
  data, provider actions, OTP and messages are never invoked by the suite.

The isolated runner is [test-reader-compatibility-isolated.py](../tools/test-reader-compatibility-isolated.py).
Use the existing backend Python 3.14.6/FastAPI environment, reviewed private
snapshot copies, their `input-manifest.json` in the parent directory, and a NEW
private output directory outside the repository and inputs:

```sh
python3.14 tools/test-reader-compatibility-isolated.py --inputs PRIVATE_INPUTS --output NEW_PRIVATE_OUTPUT
```

Required inputs include the two entry files, current `api_*.py` policy modules,
the three validators, Collaboration's `daily_report.py`, `collab_main.py`,
`mcp_server.py`, `nudashboard_read_identity.py`, and the existing framework-suite
inputs `report_export.py`, `otp_auth.py`, `amazon_service.py`, `ascend_service.py`.
Do not materialize historical production source and run it. The runner only
executes extracted definitions with intercepted effects and pure policy modules.
Output includes private candidate files, hashes, a sanitized verification receipt
and private test log. It provides no deployment command.

## Connection and release gates

Current live source/frontend hashes and seven service PIDs remained unchanged.
Claude's observed runtime-file difference was cached feature metadata only;
MCP, account and project configuration matched its prior backup. Antigravity's
configuration was unchanged. A current existing payroll reader returned 200
after a Gusto credential-file update by an unestablished writer. A separate MCP
initialize handshake returned 200 using its existing credential; its temporary
test session was closed, and no tools or resource contents were requested.
These are current-system observations, not post-deployment proof.

Before any release, obtain independent Claude/Antigravity checks of this exact
commit and their actual approved data paths; reconcile remaining consumers and
browser/export compatibility; verify exact source/artifact parity and a private
rollback; and retain the owner's no-deployment/no-rotation boundary until those
gates are resolved. Port 8002 is production authentication, not staging.

Private evidence: the Nu Portal output directory
`outputs/2026-12-04/legacy-key-rotation/compatibility-verification.json` and the
host scratch directory
`/home/openclaw/.cache/nudashboard-key-rotation-20261204/compatibility/verified-candidate-01/`.
Candidate material contains private production source/configuration literals;
never put it in Git or shared prompts. Existing Synology/Spaces backups are
unchanged. A future approved release needs its own verified configuration
recovery refresh and retired-key restore restrictions.

## Independent reviewer prompt

```text
Review PR #6 in https://github.com/Nudental/nudental-dashboard without merging,
deploying, rotating credentials, restarting services or changing permissions.
Fetch codex/rotate-legacy-api-key-20261204 into your own isolated worktree and
report its exact SHA. Read AGENTS.md/CLAUDE.md/GEMINI.md as applicable, the shared
PROJECT_STATE.md, RECOVERY_MANIFEST.md, COLLABORATION_PROTOCOL.md,
SECURITY_AND_COMPLIANCE.md, LEGACY_KEY_READINESS.md, and
phase6-hardening/READER-COMPATIBILITY.md.

Review the narrow helper and checksum-pinned transformer. Confirm the five
readers remain bound to existing expiry, enabled state, exact GET scope and
role/office policy; human and separate MCP/provider authentication must remain
unchanged. Independently reproduce the isolated suite using authorized private
snapshots and a new private output directory if your environment permits it.
Never import/start the live application or run production jobs as tests.

Using only your existing authorized connection, perform a non-mutating health
or aggregate-data check and report access success/failure without data values,
PHI, tokens or connection secrets. Do not grant yourself new access or borrow
another agent's credentials. If your environment cannot perform a check, report
that exact limitation. Distinguish current access from candidate validation.

Return: agent name, reviewed SHA, test results, current access path category and
result, differences/blockers, and explicit acknowledgement of the no-deployment
and no-rotation instruction. No universal continuity or synchronization claim
until both agents independently acknowledge the same revision and remaining
browser/export/external-caller and rollback gates are resolved.
```
