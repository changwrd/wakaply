SET LOCAL search_path=wakaply,pg_catalog;
CREATE FUNCTION hit_rate(b text, max_hits int, window_seconds int) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE total int;
BEGIN
 INSERT INTO rate_limits AS r VALUES(b,clock_timestamp(),1) ON CONFLICT(bucket) DO UPDATE SET
 hits=CASE WHEN r.started_at<clock_timestamp()-make_interval(secs=>window_seconds) THEN 1 ELSE least(r.hits+1,1000000) END,
 started_at=CASE WHEN r.started_at<clock_timestamp()-make_interval(secs=>window_seconds) THEN clock_timestamp() ELSE r.started_at END RETURNING hits INTO total;
 RETURN total<=max_hits;
END $$;
CREATE FUNCTION sync_profile(mail text, lang text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF actor() IS NULL THEN PERFORM forbidden(); END IF;
 INSERT INTO profiles(id,email,locale) VALUES(actor(),lower(mail),lang) ON CONFLICT(id) DO UPDATE SET email=excluded.email WHERE profiles.email<>excluded.email;
END $$;
CREATE FUNCTION edit_profile(label text,lang text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 UPDATE profiles SET display_name=label,locale=lang,updated_at=now() WHERE id=actor() $$;
CREATE FUNCTION write_org(org uuid,label text,about text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF actor() IS NULL THEN PERFORM forbidden(); END IF;
 IF org IS NULL THEN
  INSERT INTO organizations(name,description,created_by) VALUES(label,about,actor()) RETURNING id INTO org;
  INSERT INTO organization_members VALUES(org,actor(),'owner',now());
  PERFORM record_audit('organization.created',org);
 ELSE
  IF role_in(org) IS NULL OR role_in(org) NOT IN ('owner','manager') THEN PERFORM forbidden(); END IF;
  UPDATE organizations SET name=label,description=about,updated_at=now() WHERE id=org;
 END IF;
 RETURN org;
END $$;
CREATE FUNCTION guard_last_owner() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (new.organization_id,new.user_id)<>(old.organization_id,old.user_id) THEN PERFORM forbidden(); END IF;
 IF old.role='owner' AND (TG_OP='DELETE' OR new.role<>'owner') THEN
  PERFORM 1 FROM organizations WHERE id=old.organization_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM organization_members WHERE organization_id=old.organization_id AND role='owner' AND user_id<>old.user_id) THEN
   RAISE EXCEPTION 'last_owner' USING ERRCODE='23514';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN old; ELSE RETURN new; END IF;
END $$;
CREATE TRIGGER retain_owner BEFORE UPDATE OR DELETE ON organization_members FOR EACH ROW EXECUTE FUNCTION guard_last_owner();
CREATE FUNCTION set_member(org uuid, member uuid, desired member_role) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE caller member_role; existing member_role;
BEGIN
 PERFORM 1 FROM organizations WHERE id=org FOR UPDATE;
 caller:=role_in(org);
 SELECT role INTO existing FROM organization_members WHERE organization_id=org AND user_id=member;
 IF caller IS NULL OR existing IS NULL OR caller NOT IN ('owner','manager') OR
  (caller='manager' AND (existing IN ('owner','manager') OR desired IN ('owner','manager'))) THEN PERFORM forbidden(); END IF;
 IF desired IS NULL THEN DELETE FROM organization_members WHERE organization_id=org AND user_id=member;
 ELSE UPDATE organization_members SET role=desired WHERE organization_id=org AND user_id=member; END IF;
 PERFORM record_audit('organization.member_changed',org,jsonb_build_object('member',member,'role',desired));
END $$;
CREATE FUNCTION create_invitation(org uuid, mail text, desired member_role, digest text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE invitation_id uuid; caller member_role;
BEGIN
 PERFORM 1 FROM organizations WHERE id=org FOR UPDATE;
 caller:=role_in(org);
 IF caller IS NULL OR caller NOT IN ('owner','manager') OR desired='owner' OR (caller='manager' AND desired='manager') THEN PERFORM forbidden(); END IF;
 INSERT INTO invitations(organization_id,email,role,token_hash,invited_by) VALUES(org,lower(mail),desired,digest,actor()) RETURNING id INTO invitation_id;
 PERFORM record_audit('organization.invitation_created',invitation_id,jsonb_build_object('organization',org));
 RETURN invitation_id;
END $$;
CREATE FUNCTION accept_invitation(digest text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE invitation invitations; mail text; inviter_role member_role;
BEGIN
 SELECT email INTO mail FROM profiles WHERE id=actor();
 SELECT * INTO invitation FROM invitations WHERE token_hash=digest FOR UPDATE;
 SELECT role INTO inviter_role FROM organization_members WHERE organization_id=invitation.organization_id AND user_id=invitation.invited_by;
 IF mail IS NULL OR invitation.id IS NULL OR lower(mail)<>invitation.email OR invitation.accepted_at IS NOT NULL OR invitation.expires_at<=now()
 OR inviter_role IS NULL OR inviter_role NOT IN ('owner','manager') OR (inviter_role='manager' AND invitation.role='manager') THEN PERFORM forbidden(); END IF;
 INSERT INTO organization_members(organization_id,user_id,role) VALUES(invitation.organization_id,actor(),invitation.role) ON CONFLICT DO NOTHING;
 UPDATE invitations SET accepted_at=now(),accepted_by=actor() WHERE id=invitation.id;
 PERFORM record_audit('organization.invitation_accepted',invitation.id);
 RETURN invitation.organization_id;
END $$;
CREATE FUNCTION has_contact(content text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT content ~* '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|https?://|www\.|[+]?([[:digit:]][[:space:]().-]*){7,})' $$;
CREATE FUNCTION save_signal(body jsonb, signal uuid, import_ok boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE owner_id uuid:=actor(); scope visibility:=coalesce(body->>'visibility','private')::visibility;
 org uuid:=nullif(body->>'organization','')::uuid; current_row demand_signals; key_id uuid:=(body->>'key')::uuid;
 process_ok boolean:=coalesce((body->>'processing')::boolean,false); share_ok boolean:=coalesce((body->>'sharing')::boolean,false);
 phase signal_status:='draft'; src uuid; text_value text:=btrim(body->>'description'); created_id uuid;
BEGIN
 IF owner_id IS NULL OR (scope='organization' AND NOT can_write(org)) OR (scope<>'organization' AND org IS NOT NULL) THEN PERFORM forbidden(); END IF;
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
  IF created_id IS NULL THEN SELECT id INTO created_id FROM demand_signals WHERE contributor_id=owner_id AND client_key=key_id; RETURN created_id; END IF;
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
CREATE FUNCTION transition_signal(signal uuid, action_name text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE current_row demand_signals;
BEGIN
 SELECT * INTO current_row FROM demand_signals WHERE id=signal AND contributor_id=actor() FOR UPDATE;
 IF current_row.id IS NULL OR current_row.status='withdrawn' OR action_name NOT IN ('fulfilled','withdrawn')
 OR (action_name='fulfilled' AND current_row.status='fulfilled') OR EXISTS(SELECT 1 FROM missed_sales WHERE signal_id=signal) THEN PERFORM forbidden(); END IF;
 UPDATE demand_signals SET status=action_name::signal_status,published_at=NULL,sharing_consent=false,
 processing_consent=CASE WHEN action_name='withdrawn' THEN false ELSE processing_consent END,
 description=CASE WHEN action_name='withdrawn' THEN '[withdrawn]' ELSE description END,
 location=CASE WHEN action_name='withdrawn' THEN '-' ELSE location END,
 country=CASE WHEN action_name='withdrawn' THEN 'ZZ' ELSE country END,
 quantity=CASE WHEN action_name='withdrawn' THEN NULL ELSE quantity END,
 budget=CASE WHEN action_name='withdrawn' THEN NULL ELSE budget END,
 visibility=CASE WHEN visibility='public' THEN 'private'::visibility ELSE visibility END,updated_at=now() WHERE id=signal;
 UPDATE moderation_cases SET state='closed',resolved_at=now() WHERE signal_id=signal AND state='pending';
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(signal,actor(),'public_sharing',false);
 IF action_name='withdrawn' THEN INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(signal,actor(),'processing',false); END IF;
 PERFORM record_audit('signal.'||action_name,signal);
END $$;
CREATE FUNCTION moderate(case_id uuid,decision text,explanation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE item moderation_cases; entry demand_signals; target uuid;
BEGIN
 IF NOT admin() OR decision NOT IN ('approved','rejected','closed') OR length(btrim(coalesce(explanation,''))) NOT BETWEEN 3 AND 500 THEN PERFORM forbidden(); END IF;
 SELECT signal_id INTO target FROM moderation_cases WHERE id=case_id;
 SELECT * INTO entry FROM demand_signals WHERE id=target FOR UPDATE;
 SELECT * INTO item FROM moderation_cases WHERE id=case_id AND state='pending' FOR UPDATE;
 IF item.id IS NULL OR entry.visibility<>'public' THEN PERFORM forbidden(); END IF;
 IF item.kind='submission' THEN
  IF decision='closed' OR entry.status<>'pending_review' OR (decision='approved' AND (NOT entry.sharing_consent OR NOT entry.processing_consent
   OR has_contact(entry.description) OR has_contact(entry.location) OR EXISTS(SELECT 1 FROM moderation_cases WHERE signal_id=entry.id AND kind<>'submission' AND state='pending'))) THEN PERFORM forbidden(); END IF;
  UPDATE demand_signals SET status=CASE WHEN decision='approved' THEN 'published'::signal_status ELSE 'rejected'::signal_status END,
   published_at=CASE WHEN decision='approved' THEN now() END,updated_at=now() WHERE id=entry.id;
  IF decision='rejected' THEN UPDATE moderation_cases SET state='closed',resolved_at=now() WHERE signal_id=entry.id AND id<>case_id AND state='pending'; END IF;
 ELSIF decision='approved' THEN PERFORM forbidden();
 ELSIF decision='rejected' THEN
  UPDATE demand_signals SET status='rejected',published_at=NULL,updated_at=now() WHERE id=entry.id;
  UPDATE moderation_cases SET state='closed',resolved_at=now() WHERE signal_id=entry.id AND id<>case_id AND state='pending';
 END IF;
 UPDATE moderation_cases SET state=decision,reason=btrim(explanation),reviewer_id=actor(),resolved_at=now() WHERE id=case_id;
 PERFORM record_audit('moderation.'||decision,case_id,jsonb_build_object('signal',entry.id,'case_kind',item.kind,'reason',btrim(explanation)));
END $$;
CREATE FUNCTION flag_signal(signal uuid,case_kind text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() OR case_kind NOT IN ('duplicate','suspicious') THEN PERFORM forbidden(); END IF;
 PERFORM 1 FROM demand_signals WHERE id=signal AND visibility='public' AND status IN ('pending_review','published') FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 INSERT INTO moderation_cases(signal_id,state,kind) VALUES(signal,'pending',case_kind) ON CONFLICT DO NOTHING;
 IF FOUND THEN PERFORM record_audit('moderation.flagged',signal,jsonb_build_object('kind',case_kind)); END IF;
END $$;
CREATE FUNCTION public_signals(signal uuid DEFAULT NULL, query text DEFAULT '', region text DEFAULT '', category_filter text DEFAULT '', kind_filter text DEFAULT '', ordering text DEFAULT 'newest')
 RETURNS TABLE(id uuid,description text,kind text,category text,country text,location text,quantity numeric,budget numeric,currency text,budget_unit text,original_language text,published_at timestamptz)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT d.id,d.description,d.kind,d.category,d.country,d.location,d.quantity,d.budget,d.currency,d.budget_unit,d.original_language,d.published_at
 FROM demand_signals d WHERE d.visibility='public' AND d.status='published' AND d.sharing_consent AND NOT has_contact(d.description) AND NOT has_contact(d.location)
 AND (signal IS NULL OR d.id=signal) AND (query='' OR strpos(lower(d.description||' '||d.location),lower(query))>0)
 AND (region='' OR d.country=region) AND (category_filter='' OR d.category=category_filter) AND (kind_filter='' OR d.kind=kind_filter)
 ORDER BY CASE WHEN ordering='oldest' THEN d.published_at END ASC,d.published_at DESC LIMIT 100 $$;
CREATE FUNCTION save_report(report text,wanted boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF actor() IS NULL OR report !~ '^(demo:[a-z0-9-]{1,50}|public:[a-f0-9-]{36})$' THEN PERFORM forbidden(); END IF;
 IF wanted THEN INSERT INTO saved_reports(user_id,report_key) VALUES(actor(),report) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM saved_reports WHERE user_id=actor() AND report_key=report; END IF;
END $$;