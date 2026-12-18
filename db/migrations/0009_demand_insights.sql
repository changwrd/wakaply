SET LOCAL search_path=wakaply,pg_catalog;

-- Existing rows have no external-processing consent. Never backfill opt-in.
ALTER TABLE missed_sales ADD COLUMN insight_revision uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN external_ai_at timestamptz, ADD COLUMN external_purpose text, ADD COLUMN external_feature text,
 ADD CONSTRAINT insight_external_choice CHECK (
 (external_ai_at IS NULL AND external_purpose IS NULL AND external_feature IS NULL) OR
 (external_ai_at IS NOT NULL AND external_purpose IS NOT NULL AND external_feature IS NOT NULL
 AND external_purpose IN ('store','preserve','transport','repair','power','clean','protect','learn','package','prepare')
 AND external_feature IN ('unspecified','portable','rechargeable','mains','manual','reusable','delivery','on_site','outdoor','indoor')));
CREATE FUNCTION insight_bump() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN NEW.insight_revision:=gen_random_uuid(); RETURN NEW; END $$;
CREATE TRIGGER insight_sale_revision BEFORE UPDATE ON missed_sales FOR EACH ROW EXECUTE FUNCTION insight_bump();
CREATE FUNCTION insight_signal_edited() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 UPDATE missed_sales SET external_ai_at=NULL,external_purpose=NULL,external_feature=NULL WHERE signal_id=NEW.id AND external_ai_at IS NOT NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER insight_signal_revision AFTER UPDATE ON demand_signals FOR EACH ROW EXECUTE FUNCTION insight_signal_edited();

CREATE TABLE insight_runs (
 id uuid PRIMARY KEY, org uuid NOT NULL REFERENCES organizations(id), started_by uuid NOT NULL REFERENCES profiles(id),
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','budget','interrupted','unavailable','empty','failure')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz);
CREATE UNIQUE INDEX insight_one_run ON insight_runs(org) WHERE status='running';
CREATE INDEX insight_run_history ON insight_runs(org,created_at DESC);
CREATE TABLE insight_attempts (
 id uuid PRIMARY KEY REFERENCES ai_usage(id), run_id uuid NOT NULL REFERENCES insight_runs(id),
 a uuid NOT NULL REFERENCES missed_sales(id), b uuid NOT NULL REFERENCES missed_sales(id), ar uuid NOT NULL, br uuid NOT NULL,
 UNIQUE(run_id,a,b), CHECK(a<b));
CREATE TABLE insight_pairs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org uuid NOT NULL REFERENCES organizations(id), run_id uuid NOT NULL REFERENCES insight_runs(id),
 a uuid NOT NULL REFERENCES missed_sales(id), b uuid NOT NULL REFERENCES missed_sales(id), ar uuid NOT NULL, br uuid NOT NULL,
 method text NOT NULL CHECK(method IN ('exact','ai')), verdict text NOT NULL CHECK(verdict IN ('equivalent','related','insufficient_evidence','distinct')),
 reason text NOT NULL CHECK(reason IN ('same_requirements','alternative_not_interchangeable','specification_conflict','negation_conflict','different_need','ambiguous_details','untrusted_instruction')),
 state text NOT NULL DEFAULT 'suggested' CHECK(state IN ('suggested','confirmed','related','dismissed','insufficient')),
 review_version integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(a<b), UNIQUE(org,a,b,ar,br));
CREATE INDEX insight_pair_history ON insight_pairs(org,state,created_at DESC);
CREATE TABLE insight_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pair_id uuid NOT NULL REFERENCES insight_pairs(id), reviewer uuid NOT NULL REFERENCES profiles(id),
 previous text NOT NULL, decision text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX insight_review_history ON insight_reviews(pair_id,at DESC);
CREATE TRIGGER insight_immutable_reviews BEFORE UPDATE OR DELETE OR TRUNCATE ON insight_reviews FOR EACH STATEMENT EXECUTE FUNCTION immutable_log();
ALTER TABLE insight_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE insight_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE insight_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE insight_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON insight_runs,insight_attempts,insight_pairs,insight_reviews FROM PUBLIC,wakaply_runtime;

CREATE FUNCTION insight_role(p_org uuid,p_manage boolean) RETURNS member_role LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE r member_role;
BEGIN r:=role_in(p_org); IF r IS NULL OR (p_manage AND r NOT IN ('owner','manager')) THEN PERFORM forbidden(); END IF; RETURN r; END $$;
CREATE FUNCTION insight_eligible(m missed_sales,d demand_signals) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT m.deleted_at IS NULL AND d.status NOT IN ('withdrawn','fulfilled','rejected') AND d.visibility='organization'
  AND m.anonymized_analysis AND d.processing_consent AND m.external_ai_at IS NOT NULL $$;
CREATE FUNCTION insight_consent(p_org uuid,p_sale uuid,p_revision uuid,p_allow boolean,p_purpose text,p_feature text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE r member_role; row_sale missed_sales; row_signal demand_signals;
BEGIN
 r:=insight_role(p_org,false);
 SELECT * INTO row_sale FROM missed_sales WHERE id=p_sale AND organization_id=p_org AND deleted_at IS NULL AND insight_revision=p_revision FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 SELECT * INTO STRICT row_signal FROM demand_signals WHERE id=row_sale.signal_id FOR SHARE;
 IF p_allow IS TRUE THEN
  IF r='viewer' OR row_signal.contributor_id<>actor() OR NOT row_sale.anonymized_analysis OR NOT row_signal.processing_consent
    OR row_signal.status IN ('withdrawn','fulfilled','rejected') OR p_purpose IS NULL OR p_feature IS NULL THEN PERFORM forbidden(); END IF;
  UPDATE missed_sales SET external_ai_at=clock_timestamp(),external_purpose=p_purpose,external_feature=p_feature WHERE id=p_sale;
 ELSE
  IF r='viewer' OR (r='contributor' AND row_signal.contributor_id<>actor()) THEN PERFORM forbidden(); END IF;
  UPDATE missed_sales SET external_ai_at=NULL,external_purpose=NULL,external_feature=NULL WHERE id=p_sale;
 END IF;
 PERFORM record_audit('insights.external_consent',p_sale,jsonb_build_object('organization',p_org,'granted',p_allow IS TRUE,'policy','structured-only-v1'));
END $$;
CREATE FUNCTION insight_source(m missed_sales,d demand_signals) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('id',m.id,'rev',m.insight_revision,'description',d.description,'kind',d.kind,'category',d.category,
  'language',d.original_language,'country',d.country,'location',d.location,'date',m.sale_date,'quantity',d.quantity::text,
  'budget',d.budget::text,'currency',d.currency,'budgetUnit',d.budget_unit,'purpose',m.external_purpose,'feature',m.external_feature,
  'own',d.contributor_id=actor(),'anonymized',m.anonymized_analysis AND d.processing_consent,'consent',m.external_ai_at IS NOT NULL) $$;
CREATE FUNCTION insight_overview(p_org uuid,p_view text,p_sale uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 PERFORM insight_role(p_org,false);
 RETURN (WITH valid_pairs AS (
  SELECT p.*,insight_source(m,d) AS left_evidence,insight_source(n,e) AS right_evidence
  FROM insight_pairs p JOIN missed_sales m ON m.id=p.a AND m.organization_id=p_org AND m.insight_revision=p.ar
  JOIN missed_sales n ON n.id=p.b AND n.organization_id=p_org AND n.insight_revision=p.br
  JOIN demand_signals d ON d.id=m.signal_id JOIN demand_signals e ON e.id=n.signal_id
  WHERE p.org=p_org AND p.verdict<>'distinct' AND insight_eligible(m,d) AND insight_eligible(n,e)
 ), visible AS (SELECT * FROM valid_pairs WHERE CASE p_view WHEN 'confirmed' THEN state IN ('confirmed','related')
  WHEN 'dismissed' THEN state IN ('dismissed','insufficient') ELSE state='suggested' END ORDER BY created_at DESC,id LIMIT 24)
 SELECT jsonb_build_object(
  'eligible',(SELECT count(*) FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org AND insight_eligible(m,d)),
  'noAnonymized',(SELECT count(*) FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org AND m.deleted_at IS NULL AND d.status NOT IN ('withdrawn','fulfilled','rejected') AND NOT (m.anonymized_analysis AND d.processing_consent)),
  'noExternal',(SELECT count(*) FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org AND m.deleted_at IS NULL AND d.status NOT IN ('withdrawn','fulfilled','rejected') AND m.anonymized_analysis AND d.processing_consent AND m.external_ai_at IS NULL),
  'suggested',(SELECT count(*) FROM valid_pairs WHERE state='suggested'),
  'confirmed',(SELECT count(*) FROM valid_pairs WHERE state IN ('confirmed','related')),
  'dismissed',(SELECT count(*) FROM valid_pairs WHERE state IN ('dismissed','insufficient')),
  'sources',coalesce((SELECT jsonb_agg(x.data ORDER BY x.sale_date DESC,x.id) FROM (SELECT insight_source(m,d) AS data,m.sale_date,m.id
    FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org AND m.deleted_at IS NULL
     AND d.status NOT IN ('withdrawn','fulfilled','rejected') AND (p_sale IS NULL OR m.id=p_sale) ORDER BY m.sale_date DESC,m.id LIMIT 24) x),'[]'),
  'pairs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'method',v.method,'verdict',v.verdict,'reason',v.reason,'state',v.state,
    'version',v.review_version,'left',v.left_evidence,'right',v.right_evidence,'history',coalesce((SELECT jsonb_agg(h.data ORDER BY h.at DESC) FROM
      (SELECT r.at,jsonb_build_object('reviewer',coalesce(nullif(pr.display_name,''),left(r.reviewer::text,8)),
       'previous',r.previous,'decision',r.decision,'at',r.at) AS data FROM insight_reviews r JOIN profiles pr ON pr.id=r.reviewer
       WHERE r.pair_id=v.id ORDER BY r.at DESC LIMIT 12) h),'[]')) ORDER BY v.created_at DESC,v.id) FROM visible v),'[]'),
  'runs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'status',CASE WHEN x.status='running' AND x.created_at<clock_timestamp()-interval '5 minutes' THEN 'interrupted' ELSE x.status END,
    'at',x.created_at,'finished',x.finished_at,'suggestions',(SELECT count(*) FROM valid_pairs v WHERE v.run_id=x.id)) ORDER BY x.created_at DESC)
    FROM (SELECT * FROM insight_runs WHERE org=p_org ORDER BY created_at DESC LIMIT 12) x),'[]')));
END $$;

CREATE FUNCTION insight_candidates(p_org uuid) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN PERFORM insight_role(p_org,true);
 RETURN QUERY SELECT insight_source(m,d) FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id
 WHERE m.organization_id=p_org AND insight_eligible(m,d) ORDER BY m.sale_date DESC,m.id LIMIT 24; END $$;
CREATE FUNCTION insight_begin(p_org uuid,p_run uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 PERFORM insight_role(p_org,true);
 PERFORM id FROM organizations WHERE id=p_org FOR UPDATE;
 IF EXISTS(SELECT 1 FROM insight_runs WHERE id=p_run AND org=p_org AND started_by=actor()) THEN RETURN 'replay'; END IF;
 UPDATE insight_runs SET status='interrupted',finished_at=clock_timestamp() WHERE org=p_org AND status='running' AND created_at<clock_timestamp()-interval '5 minutes';
 IF EXISTS(SELECT 1 FROM insight_runs WHERE org=p_org AND status='running') THEN RETURN 'busy'; END IF;
 IF NOT hit_rate('insights:'||p_org::text,2,300) THEN RETURN 'rate'; END IF;
 INSERT INTO insight_runs(id,org,started_by) VALUES(p_run,p_org,actor()); RETURN 'started';
END $$;
CREATE FUNCTION insight_active_run(p_org uuid,p_run uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN PERFORM insight_role(p_org,true);
 PERFORM id FROM insight_runs WHERE id=p_run AND org=p_org AND started_by=actor() AND status='running'
  AND created_at>clock_timestamp()-interval '5 minutes' FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
END $$;
CREATE FUNCTION insight_current(p_org uuid,p_a uuid,p_b uuid,p_ar uuid,p_br uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE n integer;
BEGIN
 IF p_a IS NULL OR p_b IS NULL OR p_a>=p_b THEN RETURN false; END IF;
 SELECT count(*) INTO n FROM (SELECT m.id FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org
  AND ((m.id=p_a AND m.insight_revision=p_ar) OR (m.id=p_b AND m.insight_revision=p_br)) AND insight_eligible(m,d)
  ORDER BY m.id FOR SHARE OF m,d) current_evidence;
 RETURN n=2;
END $$;
CREATE FUNCTION insight_exact(p_org uuid,p_run uuid,p_a uuid,p_b uuid,p_ar uuid,p_br uuid) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 PERFORM insight_active_run(p_org,p_run);
 IF NOT insight_current(p_org,p_a,p_b,p_ar,p_br) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM insight_pairs WHERE run_id=p_run AND method='exact')>=6 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM missed_sales a JOIN demand_signals d ON d.id=a.signal_id,
  missed_sales b JOIN demand_signals e ON e.id=b.signal_id WHERE a.id=p_a AND b.id=p_b
  AND d.kind=e.kind AND d.category=e.category AND d.original_language=e.original_language
  AND normalize(regexp_replace(trim(d.description),'[[:space:]]+',' ','g'),NFC)=normalize(regexp_replace(trim(e.description),'[[:space:]]+',' ','g'),NFC)) THEN RETURN false; END IF;
 INSERT INTO insight_pairs(org,run_id,a,b,ar,br,method,verdict,reason) VALUES(p_org,p_run,p_a,p_b,p_ar,p_br,'exact','equivalent','same_requirements')
 ON CONFLICT(org,a,b,ar,br) DO NOTHING;
 RETURN FOUND;
END $$;

ALTER TABLE insight_attempts ADD COLUMN dispatched boolean NOT NULL DEFAULT false;
CREATE FUNCTION insight_reserve(p_org uuid,p_run uuid,p_a uuid,p_b uuid,p_ar uuid,p_br uuid,p_model text,p_digest text,
 p_input int,p_output int,p_ri numeric,p_ro numeric,p_cap numeric) RETURNS TABLE(outcome text,ticket uuid)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE amount numeric; balance ai_budget; reservation uuid;
BEGIN
 PERFORM insight_active_run(p_org,p_run);
 IF NOT insight_current(p_org,p_a,p_b,p_ar,p_br) THEN RETURN QUERY SELECT 'stale'::text,NULL::uuid; RETURN; END IF;
 IF EXISTS(SELECT 1 FROM insight_pairs WHERE org=p_org AND a=p_a AND b=p_b AND ar=p_ar AND br=p_br) THEN
  RETURN QUERY SELECT 'existing'::text,NULL::uuid; RETURN; END IF;
 IF (SELECT count(*) FROM insight_attempts WHERE run_id=p_run)>=3 OR EXISTS(SELECT 1 FROM insight_attempts WHERE run_id=p_run AND a=p_a AND b=p_b) THEN
  RETURN QUERY SELECT 'limit'::text,NULL::uuid; RETURN; END IF;
 IF p_model IS DISTINCT FROM 'accounts/fireworks/models/deepseek-v4p1-flash-1214' OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
  OR p_input IS NULL OR p_input NOT BETWEEN 128 AND 4096 OR p_output IS NULL OR p_output NOT BETWEEN 16 AND 1024
  OR p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25) OR p_ri IS NULL OR p_ro IS NULL
  OR NOT (p_ri BETWEEN 0.000001 AND 9999.999999 AND p_ro BETWEEN 0.000001 AND 9999.999999)
  OR p_ri<>round(p_ri,6) OR p_ro<>round(p_ro,6) THEN RAISE EXCEPTION 'Invalid insight budget' USING ERRCODE='22023'; END IF;
 amount:=(p_input*p_ri+p_output*p_ro)/1000000;
 SELECT * INTO STRICT balance FROM ai_budget WHERE singleton FOR UPDATE;
 IF balance.halted OR balance.committed_usd+amount>p_cap THEN RETURN QUERY SELECT 'budget'::text,NULL::uuid; RETURN; END IF;
 UPDATE ai_budget SET committed_usd=committed_usd+amount WHERE singleton;
 INSERT INTO ai_usage(organization_id,sale_id,actor_id,model,prompt_version,category,input_limit,output_limit,input_rate,output_rate,reserved_usd)
 VALUES(p_org,p_a,actor(),p_model,'business-insights-v1',p_digest,p_input,p_output,p_ri,p_ro,amount) RETURNING id INTO reservation;
 INSERT INTO insight_attempts(id,run_id,a,b,ar,br) VALUES(reservation,p_run,p_a,p_b,p_ar,p_br);
 RETURN QUERY SELECT 'reserved'::text,reservation;
END $$;
CREATE FUNCTION insight_prepare(p_org uuid,p_run uuid,p_ticket uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE x insight_attempts; payload jsonb;
BEGIN
 PERFORM insight_active_run(p_org,p_run);
 SELECT * INTO x FROM insight_attempts WHERE id=p_ticket AND run_id=p_run AND NOT dispatched FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT insight_current(p_org,x.a,x.b,x.ar,x.br) THEN RETURN NULL; END IF;
 -- Strict outbound projection: these controlled codes, never the original source or arbitrary user text.
 SELECT jsonb_agg(jsonb_build_object('category',d.category,'kind',d.kind,'purpose',m.external_purpose,'feature',m.external_feature) ORDER BY m.id)
 INTO payload FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id WHERE m.id IN (x.a,x.b);
 UPDATE insight_attempts SET dispatched=true WHERE id=p_ticket;
 RETURN payload;
END $$;
CREATE FUNCTION insight_settle(p_org uuid,p_run uuid,p_ticket uuid,p_input int,p_output int,p_verdict text,p_reason text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE x insight_attempts; new_state text; permitted boolean;
BEGIN
 -- Billing must settle even when the owner loses permission or evidence is revoked mid-request.
 SELECT a.* INTO x FROM insight_attempts a JOIN insight_runs r ON r.id=a.run_id
 WHERE a.id=p_ticket AND a.run_id=p_run AND r.org=p_org AND r.started_by=actor();
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF NOT x.dispatched THEN
  PERFORM singleton FROM ai_budget WHERE singleton FOR UPDATE;
  UPDATE ai_usage SET state='failed',estimated_usd=0,finished_at=clock_timestamp() WHERE id=p_ticket AND state='pending';
  IF FOUND THEN UPDATE ai_budget SET committed_usd=committed_usd-(SELECT reserved_usd FROM ai_usage WHERE id=p_ticket) WHERE singleton; END IF;
  RETURN false;
 END IF;
 permitted:=coalesce(role_in(p_org) IN ('owner','manager'),false)
  AND EXISTS(SELECT 1 FROM insight_runs WHERE id=p_run AND status='running' AND created_at>clock_timestamp()-interval '5 minutes')
  AND insight_current(p_org,x.a,x.b,x.ar,x.br)
  AND coalesce(CASE p_verdict WHEN 'equivalent' THEN p_reason='same_requirements'
   WHEN 'related' THEN p_reason='alternative_not_interchangeable' WHEN 'distinct' THEN p_reason IN ('specification_conflict','negation_conflict','different_need')
   WHEN 'insufficient_evidence' THEN p_reason IN ('ambiguous_details','untrusted_instruction') ELSE false END,false);
 PERFORM ai_settle(p_ticket,p_input,p_output,permitted);
 SELECT state INTO new_state FROM ai_usage WHERE id=p_ticket;
 IF NOT permitted OR new_state<>'succeeded' THEN RETURN false; END IF;
 INSERT INTO insight_pairs(org,run_id,a,b,ar,br,method,verdict,reason) VALUES(p_org,p_run,x.a,x.b,x.ar,x.br,'ai',p_verdict,p_reason)
 ON CONFLICT(org,a,b,ar,br) DO NOTHING;
 RETURN FOUND;
END $$;
CREATE FUNCTION insight_finish(p_org uuid,p_run uuid,p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF p_status NOT IN ('completed','budget','interrupted','unavailable','empty','failure') THEN PERFORM forbidden(); END IF;
 UPDATE insight_runs SET status=p_status,finished_at=clock_timestamp() WHERE id=p_run AND org=p_org AND started_by=actor() AND status='running';
END $$;
CREATE FUNCTION insight_review(p_org uuid,p_pair uuid,p_version int,p_state text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE v insight_pairs;
BEGIN
 PERFORM insight_role(p_org,true);
 SELECT * INTO v FROM insight_pairs WHERE id=p_pair AND org=p_org AND verdict<>'distinct' AND review_version=p_version FOR UPDATE;
 IF NOT FOUND OR NOT insight_current(p_org,v.a,v.b,v.ar,v.br) OR p_state NOT IN ('suggested','confirmed','related','dismissed','insufficient')
  OR p_state=v.state THEN PERFORM forbidden(); END IF;
 UPDATE insight_pairs SET state=p_state,review_version=review_version+1 WHERE id=p_pair;
 INSERT INTO insight_reviews(pair_id,reviewer,previous,decision) VALUES(p_pair,actor(),v.state,p_state);
END $$;

REVOKE ALL ON FUNCTION insight_bump(),insight_signal_edited(),insight_role(uuid,boolean),insight_eligible(missed_sales,demand_signals),insight_source(missed_sales,demand_signals),
 insight_active_run(uuid,uuid),insight_current(uuid,uuid,uuid,uuid,uuid),
 insight_consent(uuid,uuid,uuid,boolean,text,text),insight_overview(uuid,text,uuid),insight_candidates(uuid),insight_begin(uuid,uuid),
 insight_exact(uuid,uuid,uuid,uuid,uuid,uuid),insight_reserve(uuid,uuid,uuid,uuid,uuid,uuid,text,text,int,int,numeric,numeric,numeric),
 insight_prepare(uuid,uuid,uuid),insight_settle(uuid,uuid,uuid,int,int,text,text),insight_finish(uuid,uuid,text),insight_review(uuid,uuid,int,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION insight_consent(uuid,uuid,uuid,boolean,text,text),insight_overview(uuid,text,uuid),insight_candidates(uuid),insight_begin(uuid,uuid),
 insight_exact(uuid,uuid,uuid,uuid,uuid,uuid),insight_reserve(uuid,uuid,uuid,uuid,uuid,uuid,text,text,int,int,numeric,numeric,numeric),
 insight_prepare(uuid,uuid,uuid),insight_settle(uuid,uuid,uuid,int,int,text,text),insight_finish(uuid,uuid,text),insight_review(uuid,uuid,int,text) TO wakaply_runtime;
