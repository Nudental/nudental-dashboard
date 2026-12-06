# eAssist reference and intake candidate

The dashboard treats Dentrix Ascend as authoritative. eAssist supplies morning email references for Barnegat, Brick and Eatontown. Staten Island does not use eAssist.

The December 5 read-only review found 486 records with a dashboard office UUID that matched the practice and a Dentrix location number that belonged to another practice. The historical records require individual reconciliation by the data owner. No claim about the amounts in those records follows from a matching office label.

## Review scope

- The changes to the tracked ingestion-status reader and RCM panel make missing, unavailable, and inapplicable sources visible. Unknown office selectors return before reading a source.
- [The QA database candidate](candidate.sql) and [its inverse](inverse.sql) require the expected function preimages. The two projections check the canonical office, dashboard UUID and Dentrix ID together. A discrepancy withholds the reference. The PostgreSQL rehearsal verified exact reversal. [Database evidence](database-receipt.json)
- [The QA Finance reader and display patch](reporting.patch) targets the QA-bound gateway and regional Finance source identified in [the source manifest](source-pins.json). An unavailable email reference leaves the authoritative Dentrix result available. [Reporting evidence](reporting-receipt.json) · [Intake evidence](intake-receipt.json)
- [The producer candidate](eassist-ingestion-identity.patch) updates the map used for new reports and missing placeholders. It excludes unsupported offices at intake. A disagreement between two recognized offices in a single email withholds the report. The receipt records 28 isolated checks of the actual source expressions with synthetic inputs. [Producer evidence](producer-receipt.json)

## Rehearsal and release

Use Python with [the producer verifier](verify-producer-patch.py) and a protected capture matching its source fingerprint. The verifier applies and reverses the patch in a temporary directory and does not run the ingestion program. Keep the captured file outside Git.

The QA database and reporting checks used synthetic office-day data. The scoped intake API and UI regression can be run with `python test-intake.py` after installing the locked frontend dependencies. The candidate preserves the existing policy for an email whose subject identifies a supported office and whose body contains no recognized office. It assigns no verified financial amount without an agreed metric basis. The data owner still needs to confirm the cutoff, resolve historic references and verify a future intake. No candidate in this directory has modified live records or sent email.

The hosted QA database also accepted both candidate function bodies and their inverse in a rolled-back transaction. An independent second request verified both original fingerprints and anonymous access restrictions. See [the hosted catalog rehearsal](hosted-catalog-rehearsal.json).

### Producer release hold from caller review

The batch caller records failures and subsequently checks for missing reports. At the reviewed source hash, its missing-placeholder scan runs independently of the failed-message set. A received email with contradictory office identifiers can therefore be withheld correctly by the proposed producer and still leave an office-day eligible for a missing placeholder. The 28 producer checks cover the individual ingestion and placeholder functions. Production use requires an end-to-end batch test covering the immediate missing scan, a later retry, resolution of the two affected office-days, and prevention of unintended notifications. Historical rows require a separate reconciliation decision.
## Identity-conflict ledger (follow-up candidate)

An email whose office identifiers disagree is a disputed receipt, not a missing report. The existing staging table holds it as a durable ledger, so retries and the missing-placeholder scan can see it. Nothing is replayed automatically and no historical row is inferred or changed.

- [conflict-ledger.sql](conflict-ledger.sql) and [its inverse](conflict-ledger-inverse.sql) apply on top of `candidate.sql` and require its exact function fingerprints. They add a partial unique index on `(office_canonical, report_date, email_message_id)` for `staging_reason = 'office_identity_conflict'`, so a retried email writes nothing new. Both projections then withhold any office-day with a conflict whose `validation_status` is not `rejected`. [The rehearsal](conflict-ledger-rehearsal/run.sh) runs against an ephemeral PostgreSQL with synthetic rows.
- `eassist_ingest_status` reads unresolved conflicts for the last business day. It returns them as `coverage.disputedReports` (NJ offices only, deduplicated, office-scoped) and removes those office-days from `missingReports`. The RCM panel lists them separately as disputed. `test-intake.py` covers these cases.
- **Producer change (spec; needs the protected source with context hunks):**
  1. On disagreement, insert one staging row for each recognized NJ office named in the email, for the report date. Set `staging_reason='office_identity_conflict'`, `missing_report_status='disputed'`, `parser_status='conflict'` and `validation_status='pending'`, plus the message id, received time, report and attachment hashes, raw office text and run id. Write no metric columns. Use `ON CONFLICT DO NOTHING` on the index. Count it in `reports_conflict`.
  2. Before inserting a missing placeholder for an office-day, skip it if an unresolved identity conflict exists for that office-day.
- **Resolution:** the data owner sets `validation_status` to `rejected` (releases the day to normal handling) or to a resolved value with `validated_by`/`validated_at`. Re-ingesting a resolved email is a separate, explicit operator run.
- QA staging-table access (catalog only, no records read; this candidate doesn't change it): row security is on, and the permissive `eassist_staging_all` policy is combined with six RESTRICTIVE policies. Two deny `anon` outright, and `rcm_review_raw_owner` requires a signed-in, active Super Admin for every command. QA staging is therefore not open to everyone. Each environment's staging privileges must be confirmed by the owner before the ledger is relied on there.

The protected-source implementation, 18 batch checks, SQL tests and rollback are in [the producer rehearsal](PRODUCER-REHEARSAL.md).
