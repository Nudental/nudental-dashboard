# Morning Huddle source coverage

The QA candidate records successful incremental SQLite cache polls and reports which Huddle metrics were readable for the selected office and date. A completed poll describes what the incremental cursor observed. The provider can revise older records, and later distribution or streaming updates can alter the cache. The timestamp cannot certify that all historical Dentrix records were reconciled. Huddle workflow updates have a separate timestamp.

| Report field | Required local sources |
|---|---|
| MTD net production | Procedures, adjustments, providers and locations |
| MTD collections | Patient and insurance payments, including their materialized distribution lines |
| MTD and daily new patients | Appointments. The report counts first appointments by office. |

A valid final page, including a successful zero-change poll, records a completed scan. A failed, malformed or incomplete attempt preserves the previous completion time. Each source exposes its latest attempt status, prior successful scan and last durable cursor write when available. Existing cursors and page writes alone cannot establish a completed scan. The fixed-size provider and location directory readers conservatively treat a full response page as incomplete. An early restart leaves affected sources unavailable until their next successful scan.

Morning Huddle reads avoid cached service responses and require stable completion records on both sides of each metric calculation. An incomplete or changing dependency clears affected observations and derived values. Independent metrics and recorded goals remain usable. A successful count or sum of zero stays zero. The overall time is the oldest relevant completed incremental scan, available only when all four observations have coverage. Sources with separate data or ingestion dependencies, including office goals, staffing schedules, workflow records and the Supabase mirror, have separate provenance.

The SQLite initialization creates a small status table. Competing incremental sync callers use an exclusive lock on a separate, data-free SQLite file next to the cache. Read-only Huddle requests do not acquire that lock. Deployment rehearsal must confirm the app's SQLite directory is writable, and that restored pre-upgrade caches start with unknown scan status. A rollback can restore the preceding application while leaving additive metadata in place. Schedule and review any later removal separately.

## Offline checks

Run `python phase5-reconciliation/test-huddle-source-coverage.py`. The suite uses disposable SQLite databases, stubbed upstream pages, a disabled network and synthetic offices. It exercises normal report calculations, completed and failed scans, concurrency, a changed source during a read, legacy cache behavior, and an unreadable source. `node --test phase5-reconciliation/test-operational-browser.cjs` covers the normal Huddle page with isolated dependencies and simulated report data. Its fixture distinguishes measured zero, unavailable coverage, and the legacy response without coverage flags.

A hosted rehearsal with a synthetic-only sync input and independently verified ordinary, unchanged, failed and recovered cycles remains pending. This source-only candidate does not run a live sync or publish to a service.
