SET LOCAL search_path=wakaply,pg_catalog;

-- A JSON scalar or missing UUID is a rejected input, not a signal to mint a new key.
CREATE FUNCTION submission_key(body jsonb) RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
 IF jsonb_typeof(body) IS DISTINCT FROM 'object' OR jsonb_typeof(body->'key') IS DISTINCT FROM 'string'
    OR (body->>'key') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION 'A JSON object with a valid submission key is required' USING ERRCODE='22023';
 END IF;
 RETURN (body->>'key')::uuid;
END $$;
REVOKE ALL ON FUNCTION submission_key(jsonb) FROM PUBLIC;

-- Preserve the existing SECURITY DEFINER owner, runtime grants, and contributor/key constraints.
CREATE OR REPLACE FUNCTION save_signal(body jsonb, signal uuid, import_ok boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE owner_id uuid:=actor(); scope visibility:=coalesce(body->>'visibility','private')::visibility;
 org uuid:=nullif(body->>'organization','')::uuid; current_row demand_signals; key_id uuid;
 process_ok boolean:=coalesce((body->>'processing')::boolean,false); share_ok boolean:=coalesce((body->>'sharing')::boolean,false);
 phase signal_status:='draft'; src uuid; text_value text:=btrim(body->>'description'); created_id uuid;
BEGIN
 IF owner_id IS NULL OR (scope='organization' AND NOT can_write(org)) OR (scope<>'organization' AND org IS NOT NULL) THEN PERFORM forbidden(); END IF;
 key_id:=submission_key(body);
 IF scope='public' THEN
  IF NOT process_ok OR NOT share_ok OR has_contact(text_value) OR has_contact(body->>'location') THEN RAISE EXCEPTION 'public_consent_or_contact' USING ERRCODE='23514'; END IF;
  phase:='pending_review';
 ELSE share_ok:=false; END IF;
 IF import_ok AND scope<>'private' THEN PERFORM forbidden(); END IF;
 SELECT id INTO src FROM data_sources WHERE code=CASE WHEN import_ok THEN 'device_import' ELSE 'direct' END;
 IF signal IS NULL THEN
  INSERT INTO demand_signals(contributor_id,organization_id,source_id,client_key,description,kind,category,country,location,quantity,budget,currency,budget_unit,urgency,original_language,visibility,status,processing_consent,sharing_consent)
  VALUES(owner_id,org,src,key_id,text_value,body->>'kind',body->>'category',body->>'country',btrim(body->>'location'),nullif(body->>'quantity','')::numeric,nullif(body->>'budget','')::numeric,body->>'currency',body->>'budgetUnit',body->>'urgency',body->>'language',scope,phase,process_ok,share_ok)
  ON CONFLICT(contributor_id,client_key) DO NOTHING RETURNING id INTO created_id;
  IF created_id IS NULL THEN
   SELECT d.id INTO created_id FROM demand_signals d WHERE d.contributor_id=owner_id AND d.client_key=key_id AND d.source_id=src
    AND NOT EXISTS(SELECT 1 FROM missed_sales m WHERE m.signal_id=d.id);
   IF created_id IS NULL THEN PERFORM forbidden(); END IF;
   RETURN created_id;
  END IF;
 ELSE
  SELECT * INTO current_row FROM demand_signals WHERE id=signal AND contributor_id=owner_id FOR UPDATE;
  IF current_row.id IS NULL OR current_row.status IN ('fulfilled','withdrawn') OR EXISTS(SELECT 1 FROM missed_sales WHERE signal_id=signal) THEN PERFORM forbidden(); END IF;
  IF current_row.organization_id IS NOT NULL AND NOT can_write(current_row.organization_id) THEN PERFORM forbidden(); END IF;
  UPDATE demand_signals SET organization_id=org,description=text_value,kind=body->>'kind',category=body->>'category',country=body->>'country',location=btrim(body->>'location'),
   quantity=nullif(body->>'quantity','')::numeric,budget=nullif(body->>'budget','')::numeric,currency=body->>'currency',budget_unit=body->>'budgetUnit',urgency=body->>'urgency',original_language=body->>'language',
   visibility=scope,status=phase,processing_consent=process_ok,sharing_consent=share_ok,published_at=NULL,updated_at=now() WHERE id=signal;
  UPDATE moderation_cases SET state='closed',resolved_at=now() WHERE signal_id=signal AND state='pending';
  created_id:=signal;
 END IF;
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(created_id,owner_id,'processing',process_ok),(created_id,owner_id,'public_sharing',share_ok);
 IF import_ok THEN INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(created_id,owner_id,'device_import',true); END IF;
 IF scope='public' THEN
  INSERT INTO moderation_cases(signal_id,state) VALUES(created_id,'pending');
  IF EXISTS(SELECT 1 FROM demand_signals WHERE id<>created_id AND visibility='public' AND status IN ('pending_review','published') AND country=body->>'country' AND lower(description)=lower(text_value)) THEN
   INSERT INTO moderation_cases(signal_id,state,kind) VALUES(created_id,'pending','duplicate');
  END IF;
 END IF;
 RETURN created_id;
END $$;

CREATE OR REPLACE FUNCTION write_sale(org uuid,sale uuid,body jsonb,import_ok boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE given_key uuid; linked uuid; created_sale uuid; entry missed_sales;
 consent boolean:=coalesce((body->>'anonymized')::boolean,false); src uuid; original_actor uuid;
BEGIN
 IF NOT can_write(org) OR body->>'kind' NOT IN ('product','service') OR has_contact(body->>'description') OR has_contact(body->>'reason') OR has_contact(body->>'location') THEN PERFORM forbidden(); END IF;
 given_key:=submission_key(body);
 SELECT id INTO src FROM data_sources WHERE code=CASE WHEN import_ok THEN 'device_import' ELSE 'merchant' END;
 IF sale IS NULL THEN
  INSERT INTO demand_signals(contributor_id,organization_id,source_id,client_key,description,kind,category,country,location,quantity,budget,currency,budget_unit,urgency,original_language,visibility,processing_consent)
  VALUES(actor(),org,src,given_key,btrim(body->>'description'),body->>'kind',body->>'category',body->>'country',btrim(body->>'location'),nullif(body->>'quantity','')::numeric,nullif(body->>'budget','')::numeric,body->>'currency',body->>'budgetUnit',body->>'urgency',body->>'language','organization',consent)
  ON CONFLICT(contributor_id,client_key) DO NOTHING RETURNING id INTO linked;
  IF linked IS NULL THEN
   SELECT m.id INTO created_sale FROM missed_sales m JOIN demand_signals d ON m.signal_id=d.id WHERE d.client_key=given_key AND d.contributor_id=actor() AND m.organization_id=org AND d.source_id=src;
   IF created_sale IS NULL THEN PERFORM forbidden(); END IF;
   RETURN created_sale;
  END IF;
  INSERT INTO missed_sales(signal_id,organization_id,reason,sale_date,anonymized_analysis) VALUES(linked,org,btrim(body->>'reason'),(body->>'date')::date,consent) RETURNING id INTO created_sale;
 ELSE
  SELECT * INTO entry FROM missed_sales WHERE id=sale AND organization_id=org AND deleted_at IS NULL FOR UPDATE;
  SELECT contributor_id INTO original_actor FROM demand_signals WHERE id=entry.signal_id;
  IF entry.id IS NULL OR (role_in(org)='contributor' AND original_actor<>actor()) THEN PERFORM forbidden(); END IF;
  linked:=entry.signal_id; created_sale:=entry.id;
  UPDATE demand_signals SET description=btrim(body->>'description'),kind=body->>'kind',category=body->>'category',country=body->>'country',location=btrim(body->>'location'),
   quantity=nullif(body->>'quantity','')::numeric,budget=nullif(body->>'budget','')::numeric,currency=body->>'currency',budget_unit=body->>'budgetUnit',urgency=body->>'urgency',original_language=body->>'language',processing_consent=consent,updated_at=now() WHERE id=linked;
  UPDATE missed_sales SET reason=btrim(body->>'reason'),sale_date=(body->>'date')::date,anonymized_analysis=consent,updated_at=now() WHERE id=sale;
 END IF;
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(linked,actor(),'anonymized_analysis',consent);
 IF import_ok THEN INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(linked,actor(),'device_import',true); END IF;
 RETURN created_sale;
END $$;
