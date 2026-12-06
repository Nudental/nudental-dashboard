# Scheduled notice rehearsal

This test runs a timer, a disposable PostgreSQL 17 server, and an HTTP receiver on the local computer. Every accepted request ends with a canary acknowledgement. The receiver has no delivery provider, recipient list, message renderer, or external redirect. The package accepts no connection string, host, account, or credential as input. Nothing in the dashboard build or release pipeline runs it.

## Run

Use Node.js 22.13 or newer on a supported embedded PostgreSQL platform, as an ordinary local user. From this directory run `npm ci --no-audit --no-fund`, then `npm test`. Installation downloads locked development dependencies. The test itself uses two random loopback ports and an isolated temporary cluster, which it stops and removes at the end. Run from a checkout containing the reviewed migration sources two directories above this package.

## Coverage

| Job | Original UTC expression | Command input |
| --- | --- | --- |
| End of day | `30 0 * * *` | Stored command matches the recorded SHA-256 |
| Executive monthly | `0 8 1 * *` | Stored command matches the recorded SHA-256 |
| Weekly digest | `0 13 * * 1` | Stored command matches the recorded SHA-256 |
| Payroll | `0 14 * * *` | Synthetic equivalent with a different SHA-256. Review of the exact payroll source remains open. |

For the three matched jobs, the test executes the original, unconfigured command in the disposable database and checks its early failure. It then replaces the destination with a fixed loopback route and the authorization expression with a per-job credential lookup. The remaining command text, empty JSON body and clock strings are retained. Payroll follows the same rehearsal using the labeled fixture.

Two real PostgreSQL sessions exercise commit visibility and rollback. A real Node timer and UTC cron parser evaluate fixed calendar instants, including wrong-minute, wrong-day and repeated-tick controls. A small SQL adapter implements the HTTP enqueue signature in the scratch database. An independent worker sends the committed envelope to the real HTTP listener, which runs the candidate receiver guard. An ephemeral table stands in for Vault. The SQL adapter, timer and transport worker stand in for the hosted extensions. There is no claim about hosted extension execution or actual message delivery.

The run checks four distinct authenticated acknowledgements, a credential mismatch between jobs, rejected methods, scoped database privileges, missing credentials and rollback. The containment script disables the four scratch schedules, cancels the committed request still awaiting transport, purges its ephemeral bearer and retains completed occurrence IDs. The original schedules remain available for comparison. Containment can wait for any request already in flight. A request already accepted by a real provider cannot be recalled by a database rollback.

## Lost acknowledgements

The scheduler identifies an occurrence by job and scheduled UTC minute. Each authenticated receiver checks the committed occurrence in the isolated schedule ledger and independently commits one receipt for that pair before acknowledging the request. An unscheduled or canceled occurrence cannot create a receipt. On retry it returns the same receipt ID. The acknowledgement is signed using a separate, ephemeral Ed25519 key for that job. The dispatcher verifies its pinned public key, receipt ID, job and time before clearing the queue entry.

The isolated HTTP server runs the three checked-in EOD, monthly and weekly receiver registrations with a canary gate inserted in memory before their original handler bodies. All module clients and network delivery functions are unavailable in that test context. The harness accepts two reviewed Git source sets. The monthly and weekly archived app-link constants changed together in the restored release. EOD is identical in both. A mixed pair or a change to any source fails before registration. These source sets cover archived Git revisions only. The deployed receiver sources still require their own verification. The payroll scheduler receiver is represented by a fixture. No production handler, schedule, recipient list or provider adapter is installed or changed by the package.

A forced socket loss after each of the three commits leaves an unacknowledged entry on the dispatcher. Retrying acknowledges the same durable receipt. The EOD case also restarts the receiver, then makes concurrent duplicate requests and verifies the same receipt ID. Forged, unsigned, wrong-job and wrong-occurrence acknowledgements leave work pending. A subsequent valid acknowledgement clears the entry without accepting the event twice.

This proves durable acceptance in the tested PostgreSQL store. A canary receipt does not prove delivery. A real provider's acceptance followed by a crash is a different boundary. It requires independently reviewed provider idempotency or a reconciliation procedure before live use.

## Release owner checks

1. Verify all four exact job commands, executor identities and UTC schedules from independently approved source, including payroll.
2. Provide an isolated, non-delivering environment with the actual scheduler and HTTP extensions. Verify credential storage, queue visibility, receiver authentication and the early canary response there.
3. Repeat the socket-loss and receipt-authentication tests on the selected receiver runtime with protected persistent signing keys, a verified storage boundary and an implemented retention policy. Independently establish provider idempotency or reconcile ambiguous outcomes before enabling delivery.
4. Obtain separate approval for any recipient scope, release, provider delivery or historical replay. Existing schedules and real notices are outside this rehearsal.

The attached [local receipt](rehearsal-receipt.json) records the tested runtime, results and implementation boundaries.
