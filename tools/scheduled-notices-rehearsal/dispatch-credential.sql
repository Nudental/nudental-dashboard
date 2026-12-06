-- Candidate only. Install in an approved, transport-isolated target after change control.
-- These four secrets are newly scoped scheduler credentials. They are independent of dashboard authentication.
-- Do not insert credentials here. A missing or ambiguous Vault binding raises before dispatch.
BEGIN;
CREATE FUNCTION private.nu_notice_credential(p_kind text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  bound_token text;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('eod', 'monthly', 'payroll', 'rcm') THEN
    RAISE EXCEPTION 'unknown notice job';
  END IF;
  SELECT s.decrypted_secret INTO STRICT bound_token
    FROM vault.decrypted_secrets s
    WHERE s.name = 'nu_notice_' || p_kind || '_v1';
  IF bound_token IS NULL OR bound_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid notice credential binding';
  END IF;
  RETURN bound_token;
END;
$function$;
REVOKE ALL ON FUNCTION private.nu_notice_credential(text)
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
