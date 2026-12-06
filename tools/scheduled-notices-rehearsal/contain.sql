-- In a rehearsal rollback, keep occurrence receipts and the four original clock strings.
-- The only reversible state change needed to stop future job starts is the active flag.
BEGIN;
LOCK TABLE rehearsal.job, rehearsal.queue IN SHARE ROW EXCLUSIVE MODE;
UPDATE rehearsal.job SET active = false WHERE active;
UPDATE rehearsal.queue SET cancelled = true, bearer = NULL WHERE NOT acknowledged AND NOT cancelled;
COMMIT;
