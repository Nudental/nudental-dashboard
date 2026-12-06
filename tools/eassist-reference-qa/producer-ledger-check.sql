DO $tests$
DECLARE day date := DATE '2181-01-09'; run uuid := '00000000-0000-4000-8000-000000000001';
  payload jsonb := jsonb_build_object('report_date',day,'office_canonical','Brick','run_id',run,'missing_report_status','missing');
  sig text := 'public.eassist_record_identity_dispute(text[],date,text,timestamptz,text,text,uuid)';
BEGIN
  IF has_function_privilege('authenticated',sig,'execute') OR has_function_privilege('anon',sig,'execute')
    OR NOT has_function_privilege('service_role',sig,'execute')
    OR has_function_privilege('authenticated','public.eassist_missing_state(text,date,jsonb)','execute')
    OR has_function_privilege('anon','public.eassist_missing_state(text,date,jsonb)','execute')
    OR NOT has_function_privilege('service_role','public.eassist_missing_state(text,date,jsonb)','execute')
    THEN RAISE EXCEPTION 'unexpected grants'; END IF;
  IF public.eassist_missing_state('Brick',day) <> 'absent' THEN RAISE EXCEPTION 'absent'; END IF;
  IF public.eassist_record_identity_dispute(ARRAY['Eatontown','Brick'],day,'fixture',NULL,'digest',NULL,run) <> 2
    THEN RAISE EXCEPTION 'both offices'; END IF;
  IF public.eassist_record_identity_dispute(ARRAY['Brick','Eatontown'],day,'fixture',NULL,'digest',NULL,run) <> 0
    THEN RAISE EXCEPTION 'duplicate'; END IF;
  IF public.eassist_missing_state('Brick',day,payload) <> 'disputed' THEN RAISE EXCEPTION 'withhold'; END IF;
  IF EXISTS (SELECT FROM public.eassist_daily_reports) THEN RAISE EXCEPTION 'placeholder under dispute'; END IF;
  IF EXISTS (SELECT FROM public.eassist_daily_reports_staging WHERE daily_total_coll IS NOT NULL OR
    email_received_at IS NOT NULL OR source_attachment_hash IS NOT NULL OR validation_status IS DISTINCT FROM 'pending')
    THEN RAISE EXCEPTION 'invented evidence'; END IF;
  UPDATE public.eassist_daily_reports_staging SET validation_status='rejected' WHERE office_canonical='Brick';
  IF public.eassist_record_identity_dispute(ARRAY['Brick','Eatontown'],day,'fixture',NULL,'digest',NULL,run) <> 0
    THEN RAISE EXCEPTION 'retry after rejection'; END IF;
  IF public.eassist_missing_state('Brick',day,payload) <> 'created' OR
    public.eassist_missing_state('Eatontown',day) <> 'disputed' THEN RAISE EXCEPTION 'office resolution'; END IF;
  IF public.eassist_missing_state('Brick',day,payload) <> 'missing' THEN RAISE EXCEPTION 'duplicate placeholder'; END IF;
  BEGIN
    PERFORM public.eassist_record_identity_dispute(ARRAY['Brick','Staten Island'],day,'reject',NULL,NULL,NULL,run);
    RAISE EXCEPTION 'invalid office accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  IF EXISTS (SELECT FROM public.eassist_daily_reports_staging WHERE email_message_id='reject') THEN RAISE EXCEPTION 'partial write'; END IF;
END
$tests$;
