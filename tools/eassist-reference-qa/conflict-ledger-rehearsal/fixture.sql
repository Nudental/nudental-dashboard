CREATE SCHEMA private;
CREATE TABLE public.eassist_daily_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_date date, office_canonical text, office_raw text,
 location_id text, office_id text, source_type text, missing_report_status text, parser_status text, duplicate_status text,
 email_received_at timestamptz, validation_status text, claims_submitted_total int, claims_submitted_within_24h int,
 claims_corrected_resubmitted int, preauths_sent int, eob_scans_posted_within_24h int, daily_insurance_coll numeric,
 daily_production numeric, daily_total_coll numeric, report_hash text, source_attachment_hash text,
 UNIQUE (office_canonical, report_date));
CREATE TABLE public.eassist_daily_reports_staging (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_date date, office_canonical text,
 email_message_id text, staging_reason text, validation_status text);
CREATE TABLE private.qa_reference_coverage (office_id uuid, practice text, provider_key text, receives_email_reference bool);
CREATE TABLE private.finance_reference_date_basis (report_id uuid, office_id uuid, report_date date, source_fingerprint text,
 production_service_date_confirmed bool, collections_transaction_date_confirmed bool);
CREATE TABLE public.offices (id uuid, is_active bool);
CREATE FUNCTION private.rcm_review_authorized(text,uuid) RETURNS bool LANGUAGE sql AS 'select true';
CREATE FUNCTION private.qa_email_reference_office(uuid) RETURNS bool LANGUAGE sql AS 'select true';
CREATE FUNCTION private.rcm_review_office_matches(uuid,text[]) RETURNS bool LANGUAGE sql AS 'select true';
CREATE FUNCTION private.rcm_review_office_touches(p uuid, k text[]) RETURNS bool LANGUAGE sql AS
 'select (select practice from private.qa_reference_coverage where office_id=p) = any(k)';
CREATE FUNCTION public.is_super_admin() RETURNS bool LANGUAGE sql AS 'select true';
CREATE FUNCTION public.regional_finance_report_access(uuid) RETURNS bool LANGUAGE sql AS 'select true';
CREATE FUNCTION public.dashboard_has_active_profile() RETURNS bool LANGUAGE sql AS 'select true';
-- synthetic office (de-identified; not a real office id)
INSERT INTO private.qa_reference_coverage VALUES ('873fd448-c507-5a1d-aebe-4b22278b3a28','Brick','qa-location-b',true);
INSERT INTO public.offices VALUES ('873fd448-c507-5a1d-aebe-4b22278b3a28',true);
INSERT INTO public.eassist_daily_reports (report_date,office_canonical,office_raw,location_id,office_id,source_type,missing_report_status,parser_status,duplicate_status,email_received_at,validation_status,claims_submitted_total)
SELECT d,'Brick','Brick','873fd448-c507-5a1d-aebe-4b22278b3a28','qa-location-b','eassist_email_body','received','success','unique',now(),'validated',1
FROM (VALUES ('2181-03-01'::date),('2181-03-02'::date)) v(d);
