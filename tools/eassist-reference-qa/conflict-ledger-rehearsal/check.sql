\pset format unaligned
\pset tuples_only on
SELECT 'rcm:'||coalesce(string_agg(report_date::text,',' ORDER BY report_date),'') FROM public.rcm_review_eassist_daily('873fd448-c507-5a1d-aebe-4b22278b3a28','2181-03-01','2181-03-31');
SELECT 'ref:'||coalesce(string_agg(activity_date::text,',' ORDER BY activity_date),'') FROM public.regional_finance_email_reference('873fd448-c507-5a1d-aebe-4b22278b3a28','2181-03-01','2181-03-31');
SELECT 'md5:'||string_agg(md5(prosrc),',' ORDER BY proname) FROM pg_proc WHERE proname IN ('rcm_review_eassist_daily','regional_finance_email_reference');
SELECT 'idx:'||count(*) FROM pg_indexes WHERE indexname='uq_eassist_staging_identity_conflict';
