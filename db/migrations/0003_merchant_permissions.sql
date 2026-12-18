SET LOCAL search_path=wakaply,pg_catalog;
ALTER TABLE missed_sales ADD COLUMN deleted_at timestamptz;
DROP POLICY signal_read ON demand_signals;
CREATE POLICY signal_read ON demand_signals FOR SELECT USING((organization_id IS NULL AND contributor_id=actor()) OR role_in(organization_id) IS NOT NULL OR (admin() AND visibility='public'));
CREATE FUNCTION write_sale(org uuid,sale uuid,body jsonb,import_ok boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE given_key uuid:=(body->>'key')::uuid; linked uuid; created_sale uuid; entry missed_sales;
 consent boolean:=coalesce((body->>'anonymized')::boolean,false); src uuid; original_actor uuid;
BEGIN
 IF NOT can_write(org) OR body->>'kind' NOT IN ('product','service') OR has_contact(body->>'description') OR has_contact(body->>'reason') OR has_contact(body->>'location') THEN PERFORM forbidden(); END IF;
 SELECT id INTO src FROM data_sources WHERE code=CASE WHEN import_ok THEN 'device_import' ELSE 'merchant' END;
 IF sale IS NULL THEN
  INSERT INTO demand_signals(contributor_id,organization_id,source_id,client_key,description,kind,category,country,location,quantity,budget,currency,budget_unit,urgency,original_language,visibility,processing_consent)
  VALUES(actor(),org,src,given_key,btrim(body->>'description'),body->>'kind',body->>'category',body->>'country',btrim(body->>'location'),nullif(body->>'quantity','')::numeric,nullif(body->>'budget','')::numeric,body->>'currency',body->>'budgetUnit',body->>'urgency',body->>'language','organization',consent)
  ON CONFLICT(contributor_id,client_key) DO NOTHING RETURNING id INTO linked;
  IF linked IS NULL THEN
   SELECT m.id INTO created_sale FROM missed_sales m JOIN demand_signals d ON m.signal_id=d.id WHERE d.client_key=given_key AND d.contributor_id=actor() AND m.organization_id=org;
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
CREATE FUNCTION delete_sale(org uuid,sale uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE linked uuid; original_actor uuid;
BEGIN
 IF NOT can_write(org) THEN PERFORM forbidden(); END IF;
 SELECT signal_id INTO linked FROM missed_sales WHERE id=sale AND organization_id=org AND deleted_at IS NULL FOR UPDATE;
 SELECT contributor_id INTO original_actor FROM demand_signals WHERE id=linked;
 IF linked IS NULL OR (role_in(org)='contributor' AND original_actor<>actor()) THEN PERFORM forbidden(); END IF;
 UPDATE missed_sales SET deleted_at=now(),anonymized_analysis=false,reason='[withdrawn]' WHERE id=sale;
 UPDATE demand_signals SET status='withdrawn',processing_consent=false,description='[withdrawn]',location='-',country='ZZ',quantity=NULL,budget=NULL,updated_at=now() WHERE id=linked;
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(linked,actor(),'anonymized_analysis',false);
 PERFORM record_audit('sale.withdrawn',sale);
END $$;
CREATE FUNCTION export_sales(org uuid) RETURNS TABLE(sale_date date,description text,quantity numeric,reason text,budget numeric,currency text,location text,urgency text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF role_in(org) IS NULL OR role_in(org) NOT IN ('owner','manager') THEN PERFORM forbidden(); END IF;
 PERFORM record_audit('organization.exported',org);
 RETURN QUERY SELECT m.sale_date,d.description,d.quantity,m.reason,d.budget,d.currency,d.location,d.urgency FROM missed_sales m
 JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=org AND m.deleted_at IS NULL ORDER BY m.sale_date DESC LIMIT 10000;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA wakaply FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA wakaply FROM PUBLIC;
GRANT USAGE ON SCHEMA wakaply TO wakaply_runtime;
GRANT SELECT ON profiles,organizations,organization_members,missed_sales,demand_signals,data_sources,consent_events,moderation_cases,audit_logs,saved_reports,processing_jobs TO wakaply_runtime;
GRANT SELECT (id,organization_id,email,role,created_at,expires_at,accepted_at) ON invitations TO wakaply_runtime;
GRANT EXECUTE ON FUNCTION actor(),admin(),role_in(uuid),can_write(uuid),hit_rate(text,int,int),sync_profile(text,text),edit_profile(text,text),
 write_org(uuid,text,text),set_member(uuid,uuid,member_role),create_invitation(uuid,text,member_role,text),accept_invitation(text),
 save_signal(jsonb,uuid,boolean),transition_signal(uuid,text),moderate(uuid,text,text),flag_signal(uuid,text),public_signals(uuid,text,text,text,text,text),
 save_report(text,boolean),write_sale(uuid,uuid,jsonb,boolean),delete_sale(uuid,uuid),export_sales(uuid) TO wakaply_runtime;