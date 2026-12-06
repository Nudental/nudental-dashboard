-- QA only. Identity-conflict ledger on eassist_daily_reports_staging (Claude, 2026-12-06).
-- Applies on top of PR #15 candidate.sql; withholds any office-day with an unresolved
-- office_identity_conflict receipt. No rows are read, written or replayed.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.rcm_review_eassist_daily(uuid,date,date)')) IS DISTINCT FROM 'a97f08912019f001a1a6ba7e293fa58a' THEN
   RAISE EXCEPTION 'QA preimage mismatch for public.rcm_review_eassist_daily(uuid,date,date)';
 END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.regional_finance_email_reference(uuid,date,date)')) IS DISTINCT FROM '5eb7dccdec1b409b046118d8c0aa4369' THEN
   RAISE EXCEPTION 'QA preimage mismatch for public.regional_finance_email_reference(uuid,date,date)';
 END IF;
END $guard$;
CREATE UNIQUE INDEX uq_eassist_staging_identity_conflict
  ON public.eassist_daily_reports_staging (office_canonical, report_date, email_message_id)
  WHERE staging_reason = 'office_identity_conflict';
CREATE OR REPLACE FUNCTION public.rcm_review_eassist_daily(p_office_id uuid,p_from date,p_to date)
RETURNS TABLE(office_id uuid,report_date date,claims_submitted_total integer,
  claims_submitted_within_24h integer,claims_corrected_resubmitted integer,preauths_sent integer,
  eob_scans_posted_within_24h integer,daily_insurance_coll numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.rcm_review_authorized('eassist',p_office_id) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Office report unavailable to this identity';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 365 THEN
    RAISE invalid_parameter_value USING MESSAGE = 'Invalid daily report interval';
  END IF;
  IF NOT private.qa_email_reference_office(p_office_id) THEN RETURN; END IF;
  RETURN QUERY
    WITH scoped AS (
      SELECT s.*, btrim(s.office_id) = coverage.provider_key
        AND lower(btrim(s.location_id)) = coverage.office_id::text
        AND lower(btrim(s.office_canonical)) = lower(coverage.practice)
        AND private.rcm_review_office_matches(p_office_id,
        ARRAY[s.office_canonical,s.office_id,s.location_id,s.office_raw]) AS exact_office,
        count(*) OVER (PARTITION BY s.report_date) AS candidates
      FROM public.eassist_daily_reports s
      JOIN private.qa_reference_coverage coverage ON coverage.office_id=p_office_id
      WHERE s.report_date BETWEEN p_from AND p_to
        AND private.rcm_review_office_touches(p_office_id,
          ARRAY[s.office_canonical,s.office_id,s.location_id,s.office_raw])
        AND NOT EXISTS (SELECT FROM public.eassist_daily_reports_staging c
          WHERE c.staging_reason = 'office_identity_conflict' AND c.report_date = s.report_date
            AND lower(btrim(c.office_canonical)) = lower(coverage.practice)
            AND c.validation_status IS DISTINCT FROM 'rejected')
    )
    SELECT p_office_id,s.report_date,s.claims_submitted_total,s.claims_submitted_within_24h,
      CASE WHEN public.is_super_admin() THEN s.claims_corrected_resubmitted END,
      CASE WHEN public.is_super_admin() THEN s.preauths_sent END,
      CASE WHEN public.is_super_admin() THEN s.eob_scans_posted_within_24h END,
      CASE WHEN public.is_super_admin() THEN s.daily_insurance_coll END
    FROM scoped s WHERE s.candidates=1 AND s.exact_office AND s.source_type='eassist_email_body' AND s.missing_report_status='received'
      AND s.parser_status='success' AND s.duplicate_status='unique'
      AND s.email_received_at IS NOT NULL AND s.validation_status='validated'
    ORDER BY s.report_date DESC;
END
$$;
CREATE OR REPLACE FUNCTION public.regional_finance_email_reference(p_office_id uuid,p_start date,p_end date)
RETURNS TABLE(office_id uuid,activity_date date,gross_production numeric,collections_total numeric,
  received_at timestamptz,source text,production_service_date_confirmed boolean,collections_transaction_date_confirmed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_office_id IS NULL OR NOT (public.regional_finance_report_access(p_office_id)
   OR (public.is_super_admin() AND public.dashboard_has_active_profile()
       AND EXISTS (SELECT FROM public.offices o WHERE o.id=p_office_id AND o.is_active))) THEN
   RAISE insufficient_privilege USING MESSAGE='Office report unavailable to this identity';
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end)
    OR p_end<p_start OR p_end-p_start>365 THEN
   RAISE invalid_parameter_value USING MESSAGE='Select up to 366 calendar days';
 END IF;
 IF NOT private.qa_email_reference_office(p_office_id) THEN RETURN; END IF;
 RETURN QUERY
  WITH rows AS (
    SELECT r.*,count(*) OVER (PARTITION BY r.report_date) AS eligible_rows,
      btrim(r.office_id) = coverage.provider_key
        AND lower(btrim(r.location_id)) = coverage.office_id::text
        AND lower(btrim(r.office_canonical)) = lower(coverage.practice)
        AND private.rcm_review_office_matches(p_office_id,ARRAY[r.office_canonical,r.office_id,r.location_id,r.office_raw]) AS exact_office
    FROM public.eassist_daily_reports r
      JOIN private.qa_reference_coverage coverage ON coverage.office_id=p_office_id WHERE r.report_date BETWEEN p_start AND p_end
      AND private.rcm_review_office_touches(p_office_id,ARRAY[r.office_canonical,r.office_id,r.location_id,r.office_raw])
      AND NOT EXISTS (SELECT FROM public.eassist_daily_reports_staging c
          WHERE c.staging_reason = 'office_identity_conflict' AND c.report_date = r.report_date
            AND lower(btrim(c.office_canonical)) = lower(coverage.practice)
            AND c.validation_status IS DISTINCT FROM 'rejected')
  )
  SELECT p_office_id,r.report_date,CASE WHEN b.production_service_date_confirmed THEN r.daily_production END,
     CASE WHEN b.collections_transaction_date_confirmed THEN r.daily_total_coll END,r.email_received_at,'eassist_email_reference'::text,
     coalesce(b.production_service_date_confirmed,false),coalesce(b.collections_transaction_date_confirmed,false)
  FROM rows r LEFT JOIN private.finance_reference_date_basis b ON b.report_id=r.id AND b.office_id=p_office_id AND b.report_date=r.report_date
     AND b.source_fingerprint=md5(jsonb_build_array(r.id,r.report_date,r.office_canonical,r.office_id,r.location_id,r.office_raw,
 r.source_type,r.daily_production,r.daily_total_coll,r.email_received_at,r.report_hash,r.source_attachment_hash)::text)
  WHERE r.eligible_rows=1 AND r.exact_office AND r.missing_report_status='received'
    AND r.parser_status='success' AND r.email_received_at IS NOT NULL AND r.validation_status='validated' AND r.duplicate_status='unique'
    AND r.source_type='eassist_email_body'
  ORDER BY r.report_date;
END
$$;
COMMIT;
