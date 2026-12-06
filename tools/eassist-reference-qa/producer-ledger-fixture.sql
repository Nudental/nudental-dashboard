-- Disposable empty PostgreSQL instance only.
DO $$ BEGIN
  IF to_regclass('public.eassist_daily_reports_staging') IS NOT NULL
     OR to_regclass('public.eassist_daily_reports') IS NOT NULL THEN
    RAISE EXCEPTION 'Synthetic fixture requires empty tablespace';
  END IF;
END $$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.eassist_daily_reports_staging (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), office_canonical text NOT NULL, report_date date NOT NULL,
  office_raw text, email_message_id text, email_received_at timestamptz, report_hash text,
  source_attachment_hash text, run_id uuid, staging_reason text, missing_report_status text, parser_status text,
  validation_status text, daily_total_coll numeric
);
CREATE UNIQUE INDEX uq_eassist_staging_identity_conflict
  ON public.eassist_daily_reports_staging (office_canonical,report_date,email_message_id)
  WHERE staging_reason='office_identity_conflict';
CREATE TABLE public.eassist_daily_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), office_canonical text NOT NULL, report_date date NOT NULL,
 office_raw text,location_id text,office_id text,source_type text,run_id uuid,missing_report_status text,parser_status text,
 parser_confidence double precision,parser_version text,validation_status text,duplicate_status text,
 UNIQUE(office_canonical,report_date)
);
GRANT SELECT, INSERT ON public.eassist_daily_reports_staging,public.eassist_daily_reports TO service_role;
