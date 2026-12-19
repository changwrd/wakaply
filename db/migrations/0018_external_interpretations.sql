SET LOCAL search_path=wakaply,pg_catalog;

CREATE TABLE external_interpretations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source text NOT NULL, publication text NOT NULL, lot text NOT NULL DEFAULT '',
 profile text NOT NULL, fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 snapshot jsonb NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','succeeded','failed')),
 usage_id uuid NOT NULL REFERENCES ai_usage(id), started_by uuid NOT NULL REFERENCES profiles(id),
 approved_by uuid NOT NULL REFERENCES profiles(id), approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 dispatched_at timestamptz, result jsonb, review_decision text CHECK(review_decision IN ('accepted','rejected')),
 reviewed_by uuid REFERENCES profiles(id), reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
 FOREIGN KEY(source,publication,lot) REFERENCES external_lots(source,publication,lot),
 CHECK((review_decision IS NULL)=(reviewed_by IS NULL) AND (review_decision IS NULL)=(reviewed_at IS NULL))
);
CREATE UNIQUE INDEX external_interpretation_cache ON external_interpretations(source,publication,lot,profile,fingerprint)
 WHERE state IN ('pending','succeeded');
CREATE INDEX external_interpretation_history ON external_interpretations(source,publication,lot,created_at DESC);
ALTER TABLE external_interpretations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON external_interpretations FROM PUBLIC,wakaply_runtime;

CREATE FUNCTION external_interpret_data(p_source text,p_publication text,p_lot text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN (SELECT jsonb_build_object(
  'source',n.source,'publication',n.publication,
  'observation',jsonb_build_object('kind',n.kind,'outcome',l.outcome,'reason',l.reason,'cpv',l.cpv,
   'country',l.country,'published',n.published,'lot',l.lot,'region',l.region,'deadline',l.deadline,
   'budgetAvailable',l.estimate IS NOT NULL,'procedureKnown',n.procedure_id IS NOT NULL,
   'revisionKnown',n.identifier IS NOT NULL,'language',n.language),
  'candidates',coalesce((SELECT jsonb_agg(jsonb_build_object('index',c.idx-1,'publication',c.publication,'kind',c.kind,
    'outcome',c.outcome,'reason',c.reason,'cpv',c.cpv,'country',c.country,'published',c.published) ORDER BY c.idx)
   FROM (SELECT row_number() over(order by n2.published DESC,n2.publication DESC) AS idx,n2.publication,n2.kind,l2.outcome,l2.reason,l2.cpv,l2.country,n2.published
    FROM external_notices n2 JOIN external_lots l2 USING(source,publication)
    WHERE n2.source=n.source AND n2.publication<>n.publication
     AND ((l.cpv IS NOT NULL AND l2.cpv=l.cpv) OR (l.country IS NOT NULL AND l2.country=l.country))
    ORDER BY n2.published DESC,n2.publication DESC LIMIT 3) c),'[]'::jsonb))
 FROM external_notices n JOIN external_lots l USING(source,publication)
 WHERE n.source=p_source AND n.publication=p_publication AND l.lot=p_lot);
END
$$;

CREATE FUNCTION external_interpret_book(p_source text,p_publication text,p_lot text,p_profile text,p_fingerprint text,p_snapshot jsonb,
 p_model text,p_input integer,p_output integer,p_in_rate numeric,p_out_rate numeric,p_cap numeric)
 RETURNS TABLE(outcome text,ticket uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE balance ai_budget; amount numeric; usage uuid; candidate uuid; existing record; data jsonb;
BEGIN
 IF NOT admin() OR p_profile IS DISTINCT FROM 'external-demand-deepseek-v1' OR p_fingerprint IS NULL OR p_fingerprint !~ '^[a-f0-9]{64}$' THEN PERFORM forbidden(); END IF;
 IF NOT EXISTS(SELECT 1 FROM external_sources WHERE code=p_source AND private_ingest) THEN PERFORM forbidden(); END IF;
 IF p_model IS DISTINCT FROM 'accounts/fireworks/models/deepseek-v4p1-flash-1214'
  OR p_input IS NULL OR p_input NOT BETWEEN 128 AND 4096 OR p_output IS NULL OR p_output NOT BETWEEN 16 AND 1024
  OR p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25) OR p_in_rate IS NULL OR p_out_rate IS NULL
  OR NOT (p_in_rate BETWEEN 0.000001 AND 9999.999999 AND p_out_rate BETWEEN 0.000001 AND 9999.999999)
  OR p_in_rate<>round(p_in_rate,6) OR p_out_rate<>round(p_out_rate,6) THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404121);
 data:=external_interpret_data(p_source,p_publication,p_lot);
 IF data IS NULL OR data IS DISTINCT FROM p_snapshot THEN RETURN QUERY SELECT 'stale'::text,NULL::uuid; RETURN; END IF;
 SELECT i.id,i.state INTO existing FROM external_interpretations i
  WHERE i.source=p_source AND i.publication=p_publication AND i.lot=p_lot AND i.profile=p_profile
   AND i.fingerprint=p_fingerprint AND i.state IN ('pending','succeeded') ORDER BY i.created_at DESC LIMIT 1;
 IF FOUND THEN
  RETURN QUERY SELECT CASE WHEN existing.state='succeeded' THEN 'cached' ELSE 'busy' END,existing.id; RETURN;
 END IF;
 IF NOT hit_rate('external:ai',3,60) THEN RETURN QUERY SELECT 'limited'::text,NULL::uuid; RETURN; END IF;
 amount:=(p_input*p_in_rate+p_output*p_out_rate)/1000000;
 SELECT * INTO STRICT balance FROM ai_budget WHERE singleton FOR UPDATE;
 IF balance.halted OR balance.committed_usd+amount>p_cap THEN RETURN QUERY SELECT 'budget'::text,NULL::uuid; RETURN; END IF;
 UPDATE ai_budget SET committed_usd=committed_usd+amount WHERE singleton;
 INSERT INTO ai_usage(model,prompt_version,category,input_limit,output_limit,input_rate,output_rate,reserved_usd)
  VALUES(p_model,p_profile,'external-observation',p_input,p_output,p_in_rate,p_out_rate,amount) RETURNING id INTO usage;
 INSERT INTO external_interpretations(source,publication,lot,profile,fingerprint,snapshot,usage_id,started_by,approved_by)
  VALUES(p_source,p_publication,p_lot,p_profile,p_fingerprint,p_snapshot,usage,actor(),actor()) RETURNING id INTO candidate;
 RETURN QUERY SELECT 'reserved'::text,candidate;
END $$;

CREATE FUNCTION external_interpret_prepare(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE i external_interpretations; data jsonb;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404121);
 SELECT * INTO i FROM external_interpretations WHERE id=p_id AND started_by=actor() AND state='pending' AND dispatched_at IS NULL;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM ai_usage WHERE id=i.usage_id AND state='pending') THEN RETURN NULL; END IF;
 IF admin() THEN data:=external_interpret_data(i.source,i.publication,i.lot); ELSE data:=NULL; END IF;
 IF data IS NULL OR data IS DISTINCT FROM i.snapshot THEN RETURN NULL; END IF;
 UPDATE external_interpretations SET dispatched_at=clock_timestamp() WHERE id=p_id;
 RETURN i.snapshot;
END $$;

CREATE FUNCTION external_interpret_settle(p_id uuid,p_input integer,p_output integer,p_valid boolean,p_result jsonb) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE i external_interpretations; u ai_usage; data jsonb; valid boolean; previous text;
BEGIN
 PERFORM pg_advisory_xact_lock(657404121);
 SELECT * INTO i FROM external_interpretations WHERE id=p_id AND started_by=actor() AND state='pending' FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM singleton FROM ai_budget WHERE singleton FOR UPDATE;
 SELECT * INTO u FROM ai_usage WHERE id=i.usage_id AND state='pending' FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF i.dispatched_at IS NULL THEN
  UPDATE ai_budget SET committed_usd=committed_usd-u.reserved_usd WHERE singleton;
  UPDATE ai_usage SET state='failed',estimated_usd=0,input_tokens=0,output_tokens=0,finished_at=clock_timestamp() WHERE id=u.id;
  UPDATE external_interpretations SET state='failed',finished_at=clock_timestamp() WHERE id=i.id;
  RETURN false;
 END IF;
 data:=external_interpret_data(i.source,i.publication,i.lot);
 valid:=coalesce(admin() AND data IS NOT DISTINCT FROM i.snapshot
  AND p_input BETWEEN 1 AND u.input_limit AND p_output BETWEEN 0 AND u.output_limit
  AND p_valid AND p_result IS NOT NULL AND jsonb_typeof(p_result)='object'
  AND p_result ?& array['theme','outcomeClass','relationship','relatedIndices','limitations','abstained'],false);
 previous:=current_setting('wakaply.actor',true);
 PERFORM set_config('wakaply.actor','',true);
 PERFORM ai_settle(u.id,p_input,p_output,valid);
 PERFORM set_config('wakaply.actor',previous,true);
 IF valid THEN UPDATE external_interpretations SET state='succeeded',result=p_result,finished_at=clock_timestamp() WHERE id=i.id;
 ELSE UPDATE external_interpretations SET state='failed',finished_at=clock_timestamp() WHERE id=i.id; END IF;
 RETURN valid;
END $$;

CREATE FUNCTION external_interpret_review(p_id uuid,p_decision text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE i external_interpretations;
BEGIN
 IF NOT admin() OR p_decision IS NULL OR p_decision NOT IN ('accepted','rejected','reopen') THEN PERFORM forbidden(); END IF;
 SELECT * INTO i FROM external_interpretations WHERE id=p_id AND state='succeeded' AND result IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF p_decision='reopen' THEN
  IF i.review_decision IS NULL THEN PERFORM forbidden(); END IF;
  UPDATE external_interpretations SET review_decision=NULL,reviewed_by=NULL,reviewed_at=NULL WHERE id=p_id;
 ELSE
  UPDATE external_interpretations SET review_decision=p_decision,reviewed_by=actor(),reviewed_at=clock_timestamp() WHERE id=p_id;
 END IF;
 PERFORM record_audit('external.interpretation_reviewed',p_id,jsonb_build_object('decision',p_decision));
END $$;

CREATE OR REPLACE FUNCTION external_inspect(p_source text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN (SELECT jsonb_build_object('permitted',s.private_ingest,'lastSuccess',s.last_success,
  'paused',s.next_attempt>now() OR EXISTS(SELECT 1 FROM external_sync_runs r WHERE r.source=s.code AND r.finished IS NULL AND r.begun>now()-interval '2 minutes'),
  'runs',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.begun DESC) FROM (SELECT begun,day,
   CASE WHEN finished IS NULL AND begun<now()-interval '2 minutes' THEN 'timeout' ELSE state END AS state, imported,duplicates,excluded
   FROM external_sync_runs WHERE source=s.code ORDER BY begun DESC LIMIT 10) r),'[]'::jsonb),
  'signals',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.published DESC,d.publication DESC,d.lot) FROM (
   SELECT n.publication,n.published,n.language,n.kind,n.replaces,l.lot,l.outcome,l.reason,l.cpv,l.country,l.region,l.deadline,
    trim_scale(l.estimate)::text AS estimate,l.currency,
    EXISTS(SELECT 1 FROM external_notices newer WHERE newer.source=n.source AND newer.procedure_id=n.procedure_id
      AND newer.publication<>n.publication AND newer.published>=n.published AND
      ((newer.identifier=n.identifier AND newer.version>n.version) OR newer.replaces IN
       (n.publication,n.identifier::text||'-'||lpad(n.version::text,2,'0')))) AS superseded,
    (SELECT other.publication FROM external_notices other JOIN external_lots ol USING(source,publication)
     WHERE other.source=n.source AND other.procedure_id=n.procedure_id AND n.procedure_id<>'00000000-0000-4000-8000-000000000000'
      AND ol.lot=l.lot AND l.lot<>'' AND
      ((n.kind='competition' AND other.kind='result' AND other.published>=n.published)
       OR (n.kind='result' AND other.kind='competition' AND other.published<=n.published))
     ORDER BY other.published DESC,other.publication DESC LIMIT 1) AS related
   FROM external_notices n JOIN external_lots l USING(source,publication) WHERE n.source=s.code
   ORDER BY n.published DESC,n.publication DESC,l.lot LIMIT 50) d),'[]'::jsonb),
  'interpretations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'publication',i.publication,'lot',i.lot,
    'profile',i.profile,'state',i.state,'result',i.result,'review',i.review_decision,'reviewedAt',i.reviewed_at,
    'createdAt',i.created_at,'finishedAt',i.finished_at,'model',u.model,'inputTokens',u.input_tokens,'outputTokens',u.output_tokens,
    'estimatedUsd',u.estimated_usd,
    'related',coalesce((SELECT jsonb_agg(jsonb_build_object('publication',i.snapshot->'candidates'->((e.value)::int)->>'publication',
      'cpv',i.snapshot->'candidates'->((e.value)::int)->>'cpv','country',i.snapshot->'candidates'->((e.value)::int)->>'country',
      'published',i.snapshot->'candidates'->((e.value)::int)->>'published'))
      FROM jsonb_array_elements_text(coalesce(i.result->'relatedIndices','[]'::jsonb)) e),'[]'::jsonb))
    ORDER BY i.created_at DESC) FROM external_interpretations i LEFT JOIN ai_usage u ON u.id=i.usage_id
    WHERE i.source=s.code),'[]'::jsonb))
 FROM external_sources s WHERE s.code=p_source);
END $$;

REVOKE ALL ON FUNCTION external_interpret_data(text,text,text),external_interpret_book(text,text,text,text,text,jsonb,text,integer,integer,numeric,numeric,numeric),
 external_interpret_prepare(uuid),external_interpret_settle(uuid,integer,integer,boolean,jsonb),external_interpret_review(uuid,text),external_inspect(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION external_interpret_data(text,text,text),external_interpret_book(text,text,text,text,text,jsonb,text,integer,integer,numeric,numeric,numeric),
 external_interpret_prepare(uuid),external_interpret_settle(uuid,integer,integer,boolean,jsonb),external_interpret_review(uuid,text),external_inspect(text) TO wakaply_runtime;
