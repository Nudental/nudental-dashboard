-- Install only after conflict-ledger.sql. Both functions run with the caller's privileges.
BEGIN;
SET LOCAL lock_timeout = '2s';
DO $guard$
BEGIN
  IF to_regclass('public.uq_eassist_staging_identity_conflict') IS NULL THEN
    RAISE EXCEPTION 'Install the reviewed identity-conflict index first';
  END IF;
END
$guard$;

CREATE FUNCTION public.eassist_record_identity_dispute(
  p_offices text[], p_day date, p_message text, p_received timestamptz,
  p_report_hash text, p_attachment_hash text, p_run uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  practice text;
  inserted integer;
BEGIN
  IF p_day IS NULL OR NOT isfinite(p_day) OR nullif(btrim(p_message),'') IS NULL OR p_run IS NULL
     OR cardinality(p_offices) IS NULL OR cardinality(p_offices) NOT BETWEEN 1 AND 2
     OR EXISTS (SELECT FROM unnest(p_offices) o
                WHERE o IS NULL OR o NOT IN ('Barnegat','Brick','Eatontown')) THEN
    RAISE EXCEPTION 'Invalid office dispute metadata' USING ERRCODE = '22023';
  END IF;
  FOR practice IN SELECT DISTINCT office FROM unnest(p_offices) AS t(office) ORDER BY office LOOP
    PERFORM pg_advisory_xact_lock(hashtext(practice), p_day - DATE '2000-01-01');
  END LOOP;
  INSERT INTO public.eassist_daily_reports_staging
    (office_canonical,office_raw,report_date,email_message_id,email_received_at,report_hash,
     source_attachment_hash,run_id,staging_reason,missing_report_status,parser_status,validation_status)
  SELECT DISTINCT office,office,p_day,p_message,p_received,p_report_hash,p_attachment_hash,p_run,
    'office_identity_conflict','disputed','conflict','pending' FROM unnest(p_offices) AS t(office)
  ON CONFLICT (office_canonical,report_date,email_message_id)
    WHERE staging_reason='office_identity_conflict' DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END
$$;

CREATE FUNCTION public.eassist_missing_state(p_office text, p_day date, p_placeholder jsonb DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE existing text;
BEGIN
  IF p_office IS NULL OR p_office NOT IN ('Barnegat','Brick','Eatontown')
     OR p_day IS NULL OR NOT isfinite(p_day) THEN
    RAISE EXCEPTION 'Invalid missing check' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_office), p_day - DATE '2000-01-01');
  IF EXISTS (SELECT FROM public.eassist_daily_reports_staging c WHERE
      c.office_canonical=p_office AND c.report_date=p_day AND c.staging_reason='office_identity_conflict'
      AND c.validation_status IS DISTINCT FROM 'rejected') THEN
    RETURN 'disputed';
  END IF;
  SELECT r.parser_status INTO existing FROM public.eassist_daily_reports r
    WHERE r.office_canonical=p_office AND r.report_date=p_day;
  IF FOUND THEN RETURN CASE WHEN existing='missing' THEN 'missing' ELSE 'reported' END; END IF;
  IF p_placeholder IS NULL THEN RETURN 'absent'; END IF;
  IF jsonb_typeof(p_placeholder) IS DISTINCT FROM 'object'
     OR p_placeholder->>'office_canonical' IS DISTINCT FROM p_office
     OR p_placeholder->>'report_date' IS DISTINCT FROM p_day::text
     OR p_placeholder->>'missing_report_status' IS DISTINCT FROM 'missing'
     OR nullif(p_placeholder->>'run_id','') IS NULL THEN
    RAISE EXCEPTION 'Invalid placeholder' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.eassist_daily_reports
    (office_canonical,report_date,office_raw,location_id,office_id,source_type,run_id,missing_report_status,
     parser_status,parser_confidence,parser_version,validation_status,duplicate_status)
  VALUES (p_office,p_day,p_placeholder->>'office_raw',p_placeholder->>'location_id',p_placeholder->>'office_id',
    'eassist_email_body',(p_placeholder->>'run_id')::uuid,'missing','missing',0,p_placeholder->>'parser_version',
    'pending',p_placeholder->>'duplicate_status')
  ON CONFLICT (office_canonical,report_date) DO NOTHING;
  IF FOUND THEN RETURN 'created'; END IF;
  RETURN 'existing';
END
$$;
REVOKE ALL ON FUNCTION public.eassist_record_identity_dispute(text[],date,text,timestamptz,text,text,uuid),
  public.eassist_missing_state(text,date,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eassist_record_identity_dispute(text[],date,text,timestamptz,text,text,uuid),
  public.eassist_missing_state(text,date,jsonb) TO service_role;
COMMIT;
