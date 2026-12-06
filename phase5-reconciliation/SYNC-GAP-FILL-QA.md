# Incremental sync connection and missing-reference repair

The normal sync entry point previously closed its SQLite connection after the claim attribution backfill. A later query attempted to use that closed connection, logged a nonfatal error and skipped the missing-reference pass. The source owner already closes the connection on normal and exceptional exit. The candidate removes the premature close so the existing final operation can finish its own transactions.

The regular patient-list writer and the missing-reference writer now name the original seven SQLite columns explicitly. Both support an optional column named `preferred_location_id`. The missing-reference pass requires the returned ID to match the request and leaves an existing row intact when another writer filled it first. Blank references are skipped. The regular list update preserves a previously recorded preference when the response omits it.

Four offline tests call the normal sync entry point using synthetic identifiers and a network-denying transport. They cover old and extended SQLite schemas, actual commits, one connection close, a failed lookup followed by a successful retry, preventing an incorrect subject from being inserted, another writer filling a row during the lookup, and repeated bulk scans. No live records were copied or requested. Three cases reproduced the closed-connection defect on the preceding commit before the patch was applied.

A deployment would re-enable the existing per-record upstream lookup for missing references. Before release, rehearse with the dedicated synthetic QA provider and confirm the expected backlog, rate limits and handling of partial upstream failure. The historical ingestion job uses its existing schedule. This draft does not authorize operating that job.
