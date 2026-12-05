# Item 2 — prepared session, export and MCP compatibility

**VERIFIED — authority:** The owner authorized preparing and testing these fixes
on December 4, 2026, while prohibiting deployment and key rotation. Codex owns
`codex/rotate-legacy-api-key-20261204` / [draft PR #6](https://github.com/Nudental/nudental-dashboard/pull/6).
Nothing here installs code, changes credentials, renews jobs or grants access.

## Candidate behavior

**VERIFIED — protected human requests:**
[api_session_compatibility.py](api_session_compatibility.py) accepts only an
existing `UserIdentity` established by the current authorization boundary, with
the matching bearer forwarding context and one frozen method/path from
[session-compatibility-routes.json](session-compatibility-routes.json).
There are 110 main-entry operations plus the separate report-export operation.
This is a bound on a redundant-key exception, not a new permission registry.
An application key or a bearer string alone cannot establish the identity.

**VERIFIED — payroll:** Its existing resolver/permission check runs before the
redundant-key decision. It sets the verified actor directly rather than a
forwarding context; only that explicit payroll path uses this exception.
Existing all-office/page restrictions remain. The original five-reader helper
still limits jobs to their existing 28 GET grants; no new job routes or writes.

**VERIFIED — source preparation:**
[prepare-session-compatibility.py](../tools/prepare-session-compatibility.py)
requires exact hashes of the reviewed private main, candidate and report files.
It layers on the original reader fix, changes only named functions, and verifies
unchanged AST outside those functions. Both entries retain their middleware
registration and current identity/office/policy implementations. The 12 inline
guard functions cover streaming and the 11 Amazon handlers; existing order
approval, stored-office, original-requester and self-review restrictions remain.
No order, sync, stream record, report send or provider action is executed by tests.

**VERIFIED — reports:** The export dependency requires the already-authorized
human and no longer compares a separate literal key. The export header becomes
optional. Internal `_api_get` forwards the existing human bearer without an
application header. Existing report-type access checks, supported formats,
calculations and audit attribution remain. Tests use synthetic fetches and an
in-memory audit; no production report-export POST was sent.

**VERIFIED — MCP:** [api_mcp_proxy.py](api_mcp_proxy.py) preserves the separate
MCP bearer and loopback destination. `/mcp` and `/mcp/mcp` reach the existing
upstream `/mcp`; other existing child paths retain their forwarding. Accept,
session, protocol-version, resume and Origin headers are forwarded, and the
session/authentication response headers are returned. DELETE supports session
cleanup. Responses stream without buffering the whole SSE connection; resources
close on completion, error or client cancellation. No application key, cookie or
super-admin header is forwarded. Redirects and environment proxy inheritance are
disabled. Invalid origins, duplicate identity/session headers and path traversal
are rejected. Supported browser origins are the root and www Dashboard origins;
clients without an Origin header retain their existing separate bearer flow.

This follows the [MCP transport requirements](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports),
[HTTPX manual-stream cleanup](https://www.python-httpx.org/async/), and
[AnyIO cancellation cleanup](https://anyio.readthedocs.io/en/stable/cancellation.html).
These references do not certify a particular agent's configured endpoint.

## Packaging and isolated verification

**VERIFIED — exact package:** The offline verifier requires exactly these seven
payloads, rejecting missing, modified, extra or symlinked files:

- Private transformed `main.py`, `main_candidate.py`, `report_export.py`.
- `api_reader_compatibility.py`, `api_session_compatibility.py`.
- `session-compatibility-routes.json`, `api_mcp_proxy.py`.

The private source/payloads contain production literals and must never enter Git.
Verification compiles syntax only; it never imports or starts either entry file.
A package check is not installation, rollback or release approval.

Run from a reviewed checkout using the existing backend interpreter, private
snapshot copies and a new private output directory:

```text
python tools/test-reader-compatibility-isolated.py --inputs PRIVATE_INPUTS --output NEW_PRIVATE_OUTPUT --include-session
node --test tools/test-session-fetch.cjs tools/test-legacy-api-config.cjs
node tools/audit-agent-shared.cjs
```

**VERIFIED — isolation:** The runner checks all 33 private input hashes, keeps
network/DNS, database, process and production-file effects prohibited, and checks
both candidate packages before/after tests. Its receipt always records
`release_approved: false`. Computation runs at background priority on the host.
The original three historical reproductions remain excluded and three current
helper tests adapted; these exceptions are listed in the receipt. No new test
is silently skipped. The existing reader-only candidate remains separately
testable without `--include-session`.

**VERIFIED — final validation, 2026-12-05T00:25:36Z (December 4, 19:25 Eastern):**
382 tests passed: 327 current-policy/framework, 21 original reader/safety and
34 session/MCP tests. Zero failures, errors, skips or unexpected effects;
five expected DNS-denial self-checks passed. All 33 input hashes matched and
all seven session payload hashes matched before/after execution.

The matrix made 6,600 synthetic requests across both entry files, 110 operations
and six identity cases. All 1,320 original-policy comparisons and 3,960 key-mode
comparisons matched; 232 baseline cases were permitted, while 1,088 were denied
or rejected by validation. Business handlers in that matrix are synthetic;
actual inline guards and current identity/policy middleware execute. Separate
tests exercise the actual report handler/internal helper, 13 existing order
behavior cases with synthetic storage, MCP protocol/header/auth forwarding and
stream cancellation cleanup. This is not 6,600 independent unit tests or a live
provider-transaction test. Four browser-wrapper tests and five legacy-config
tests also passed; canonical frontend source is unchanged.

## Preserved access and unresolved retirement gates

- **VERIFIED — current access, December 4 around 19:17 Eastern:** All eight live
  reader GETs returned 200; website/API/auth health passed and seven services
  were active. Five live source hashes and the served frontend asset still
  match the reviewed snapshots. The existing MCP bearer initialized directly
  and closed its own session successfully. Its live proxy still returned 406;
  the prepared fix has not been deployed.
- **VERIFIED — no installation, 19:25 Eastern:** The live MCP server source
  matches the reviewed snapshot. None of the three new runtime helper/data
  files exists in the production middleware directory. Current CORS allows
  all methods/headers; no live CORS configuration was changed.
- **VERIFIED — agent configuration:** Three inspected local Claude Code and
  Antigravity configuration catalogs match their baseline and have no literal
  legacy application key. No agent configuration, provider credential, SSH key,
  scoped credential, permission or schedule was edited. These checks are not
  each desktop agent's own signed-in data workflow. Both agents' acknowledgements
  still cover the earlier `4369018` revision only.
- **VERIFIED — disabled endpoint:** `/v2/ar/patients` remains disabled; tests run
  its real rejection body. No patient-detail access is enabled by this candidate.
- **VERIFIED — legacy non-data stubs:** `/v2/compliance` and
  `/v2/compliance/status` still return only the existing `not_configured` stub
  with a matching key. They have no inspected identity policy and no canonical
  frontend references; they remain unchanged, rather than becoming public or
  gaining an invented permission. Off-host consumers remain unverified.
- **VERIFIED — legacy issuer:** `/oauth2/token` is unchanged and still compares
  its client secret with the application key. The canonical frontend has no
  reference to this endpoint. That does not prove no external client uses it.
  Preserving the exposed key as an accepted alternative would not retire it.
- **ASSUMED — caller closure:** Identify/migrate or explicitly retire callers
  of the legacy issuer and static stubs, and any infrequent/external key-only
  consumers. Do not rotate while this is unresolved. The isolated human/job
  matrix cannot establish all external clients or real post-change sessions.
- **ASSUMED — agent review and release:** Claude Code and Antigravity must
  independently review the new commit and verify their own existing access.
  Confirm their supported MCP endpoints and Origin behavior. December 16 job
  expiry, exact release/source parity, safe installation/rollback, recovery and
  owner release authorization remain separate gates. No replacement privileged
  key belongs in browser assets.

## Evidence locators

**VERIFIED — private working evidence:** Nu Portal
`outputs/2026-12-04/legacy-key-rotation/` holds the preservation receipts and
candidate code archives. Host work is under
`/home/openclaw/.cache/nudashboard-key-rotation-20261204/compatibility/`.
The earlier `session-tested-01` attempt caught an outdated synthetic permission
and incorrectly treated three dormant/static routes as usable protected reads;
it had no unexpected effects. `session-tested-02` passed 380 tests. Final passing evidence
is in `session-tested-final/verification.json` with its private test log and
`session-package/`. Preserve earlier attempts as provenance.

See [connection continuity](../.agent-shared/CONNECTION_CONTINUITY.md),
[project state](../.agent-shared/PROJECT_STATE.md),
[recovery manifest](../.agent-shared/RECOVERY_MANIFEST.md) and
[collaboration protocol](../.agent-shared/COLLABORATION_PROTOCOL.md).
Existing Synology/Spaces backups were not replaced or refreshed.
