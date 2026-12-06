BEGIN;
SET LOCAL lock_timeout = '2s';
DROP FUNCTION public.eassist_missing_state(text,date,jsonb);
DROP FUNCTION public.eassist_record_identity_dispute(text[],date,text,timestamptz,text,text,uuid);
COMMIT;
