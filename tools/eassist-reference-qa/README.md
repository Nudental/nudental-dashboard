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
