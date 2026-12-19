SET LOCAL search_path=wakaply,pg_catalog;

-- Separate, versioned consent. Nothing is backfilled or inherited from 0012.
CREATE TABLE evidence_cluster_consent (
 contribution uuid PRIMARY KEY REFERENCES evidence_contributions(id),
 purpose text NOT NULL CHECK(purpose IN ('store','preserve','transport','repair','power','clean','protect','learn','package','prepare')),
 requirement text NOT NULL CHECK(requirement IN ('unspecified','battery_only','mains_only','unpowered_only','onsite_only','remote_only')),
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reviewed_by uuid REFERENCES profiles(id), reviewed_at timestamptz, revoked_at timestamptz
);
CREATE TABLE evidence_cluster_pairs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 left_revision uuid NOT NULL REFERENCES evidence_cluster_consent(contribution),
 right_revision uuid NOT NULL REFERENCES evidence_cluster_consent(contribution),
 method text NOT NULL CHECK(method IN ('exact','ai')),
 profile text NOT NULL, fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 usage_id uuid UNIQUE REFERENCES ai_usage(id), started_by uuid NOT NULL REFERENCES profiles(id),
 dispatched_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 verdict text, reason text, reviewer uuid REFERENCES profiles(id), reviewed_at timestamptz,
 CHECK(left_revision<right_revision), CHECK((method='ai')=(usage_id IS NOT NULL)),
 CHECK((verdict IS NULL AND reason IS NULL) OR coalesce(CASE verdict
  WHEN 'equivalent' THEN reason='same_requirements' WHEN 'related' THEN reason='alternative_not_interchangeable'
  WHEN 'distinct' THEN reason IN ('specification_conflict','negation_conflict','different_need')
  WHEN 'insufficient_evidence' THEN reason IN ('ambiguous_details','untrusted_instruction') ELSE false END,false)),
 UNIQUE(left_revision,right_revision,profile,fingerprint)
);
CREATE INDEX evidence_cluster_pairs_right ON evidence_cluster_pairs(right_revision);
CREATE UNIQUE INDEX evidence_cluster_exact_once ON evidence_cluster_pairs(left_revision,right_revision,profile) WHERE method='exact';
ALTER TABLE evidence_cluster_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_cluster_pairs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON evidence_cluster_consent,evidence_cluster_pairs FROM PUBLIC,wakaply_runtime;

-- Serialize cluster writes with 0012 publication. Lock original source rows first
-- when necessary, then contribution rows; source edits already use this order.
CREATE FUNCTION cluster_lock_sources(ids uuid[]) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 PERFORM d.id FROM demand_signals d JOIN evidence_contributions e ON e.source_id=d.id
 WHERE e.id=ANY(ids) ORDER BY d.id FOR SHARE OF d;
 PERFORM id FROM evidence_contributions WHERE id=ANY(ids) ORDER BY id FOR SHARE;
 PERFORM m.id FROM moderation_cases m JOIN evidence_contributions e ON e.case_id=m.id
 WHERE e.id=ANY(ids) ORDER BY m.id FOR SHARE OF m;
END $$;

CREATE FUNCTION cluster_consent(p_revision uuid,p_agree boolean,p_purpose text,p_requirement text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE e evidence_contributions;
BEGIN
 IF actor() IS NULL OR p_agree IS NULL THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO e FROM evidence_contributions WHERE id=p_revision AND contributor_id=actor();
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF NOT p_agree THEN
  UPDATE evidence_cluster_consent SET revoked_at=clock_timestamp() WHERE contribution=e.id AND revoked_at IS NULL;
  IF FOUND THEN PERFORM record_audit('cluster.consent_revoked',e.id); END IF;
  RETURN;
 END IF;
 PERFORM cluster_lock_sources(ARRAY[e.id]);
 SELECT * INTO STRICT e FROM evidence_contributions WHERE id=p_revision;
 IF NOT evidence_live(e) OR NOT hit_rate('cluster-consent:'||actor()::text,4,300)
  OR p_purpose IS NULL OR p_requirement IS NULL THEN PERFORM forbidden(); END IF;
 INSERT INTO evidence_cluster_consent(contribution,purpose,requirement) VALUES(e.id,p_purpose,p_requirement)
 ON CONFLICT DO NOTHING;
 IF FOUND THEN PERFORM record_audit('cluster.consent_granted',e.id,jsonb_build_object('policy','external-cluster-v1'));
 ELSIF NOT EXISTS(SELECT 1 FROM evidence_cluster_consent WHERE contribution=e.id AND revoked_at IS NULL
  AND purpose=p_purpose AND requirement=p_requirement) THEN PERFORM forbidden(); END IF;
END $$;

-- Explicit moderator approval of the exact external projection; the 0012
-- aggregation decision alone does not authorize these additional descriptors.
CREATE FUNCTION cluster_review_projection(p_revision uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 PERFORM cluster_lock_sources(ARRAY[p_revision]);
 UPDATE evidence_cluster_consent c SET reviewed_by=actor(),reviewed_at=clock_timestamp()
 FROM evidence_contributions e WHERE e.id=p_revision AND c.contribution=e.id AND e.contributor_id<>actor()
 AND c.revoked_at IS NULL AND c.reviewed_at IS NULL AND evidence_live(e);
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM record_audit('cluster.projection_approved',p_revision);
END $$;

CREATE FUNCTION cluster_projection(p_revision uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('topic',e.topic,'kind',t.kind,'category',t.category,'purpose',c.purpose,'requirement',c.requirement)
 FROM evidence_contributions e JOIN evidence_topics t ON t.code=e.topic JOIN evidence_cluster_consent c ON c.contribution=e.id
 WHERE e.id=p_revision AND c.revoked_at IS NULL AND c.reviewed_at IS NOT NULL AND evidence_live(e)
 -- Use the same contributor election and sealed-membership rule as publication.
 AND NOT EXISTS(SELECT 1 FROM evidence_finding_members f WHERE f.period=e.period AND f.contributor_id=e.contributor_id)
 AND NOT EXISTS(SELECT 1 FROM evidence_contributions earlier WHERE earlier.period=e.period AND earlier.contributor_id=e.contributor_id
 AND (earlier.granted_at,earlier.id)<(e.granted_at,e.id) AND evidence_live(earlier))
$$;

CREATE FUNCTION cluster_pair_data(a uuid,b uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('left',a,'right',b,'projection',jsonb_build_array(pa.value,pb.value),
 'exact',x.topic=y.topic AND x.language=y.language AND pa.value=pb.value
 AND btrim(regexp_replace(normalize(d.description,NFC),'[[:space:]]+',' ','g')) COLLATE "C"
  = btrim(regexp_replace(normalize(f.description,NFC),'[[:space:]]+',' ','g')) COLLATE "C",
 -- Unstructured numeric/model specifications are not sent to the provider.
 -- If present in different wording, withhold semantic promotion rather than
 -- assuming compatible precision, models or units from the descriptors.
 'numericDetail',normalize(d.description,NFKC) ~ '[0-9٠-٩۰-۹]' OR normalize(f.description,NFKC) ~ '[0-9٠-٩۰-۹]',
 'conflict',ca.requirement<>cb.requirement AND
 ((ca.requirement IN ('battery_only','mains_only','unpowered_only') AND cb.requirement IN ('battery_only','mains_only','unpowered_only'))
 OR (ca.requirement IN ('onsite_only','remote_only') AND cb.requirement IN ('onsite_only','remote_only'))))
 FROM evidence_contributions x JOIN evidence_contributions y ON x.country=y.country AND x.period=y.period
 JOIN demand_signals d ON d.id=x.source_id JOIN demand_signals f ON f.id=y.source_id
 JOIN evidence_cluster_consent ca ON ca.contribution=x.id JOIN evidence_cluster_consent cb ON cb.contribution=y.id
 CROSS JOIN LATERAL (SELECT cluster_projection(a) AS value) pa CROSS JOIN LATERAL (SELECT cluster_projection(b) AS value) pb
 WHERE a<b AND x.id=a AND y.id=b AND x.source_id<>y.source_id AND x.contributor_id<>y.contributor_id
 AND pa.value IS NOT NULL AND pb.value IS NOT NULL AND pa.value->>'category'=pb.value->>'category'
$$;

CREATE FUNCTION cluster_plan(p_country text,p_period date) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN QUERY WITH source_window AS MATERIALIZED (
  SELECT e.id,c.purpose,t.category FROM evidence_contributions e JOIN evidence_cluster_consent c ON e.id=c.contribution
  JOIN evidence_topics t ON t.code=e.topic WHERE e.country=p_country AND e.period=p_period
  AND e.contributor_id<>actor() AND cluster_projection(e.id) IS NOT NULL ORDER BY e.granted_at,e.id LIMIT 24
 ), pairs AS MATERIALIZED (
  SELECT a.id AS left_id,b.id AS right_id,cluster_pair_data(a.id,b.id) AS data
  FROM source_window a CROSS JOIN LATERAL (SELECT s.id FROM source_window s
   WHERE s.id>a.id AND s.category=a.category ORDER BY (s.purpose=a.purpose) DESC,s.id LIMIT 3) b
 )
 SELECT data FROM pairs WHERE data IS NOT NULL AND NOT (data->>'conflict')::boolean
 ORDER BY (data->>'exact')::boolean DESC,left_id,right_id LIMIT 18;
END $$;

CREATE FUNCTION cluster_book(a uuid,b uuid,p_method text,p_digest text,p_model text,
 p_input integer,p_output integer,p_in_rate numeric,p_out_rate numeric,p_cap numeric)
 RETURNS TABLE(outcome text,ticket uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE data jsonb; balance ai_budget; amount numeric; usage uuid; candidate uuid;
 version text:=CASE WHEN p_method='exact' THEN 'public-cluster-exact-v1' ELSE 'public-cluster-deepseek-v1' END;
BEGIN
 IF NOT admin() OR p_method IS NULL OR p_method NOT IN ('exact','ai') OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 PERFORM cluster_lock_sources(ARRAY[a,b]);
 data:=cluster_pair_data(a,b);
 IF data IS NULL OR (data->>'conflict')::boolean OR (data->>'exact')::boolean<>(p_method='exact')
 OR EXISTS(SELECT 1 FROM evidence_contributions WHERE id IN (a,b) AND contributor_id=actor()) THEN
  RETURN QUERY SELECT 'stale'::text,NULL::uuid; RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM evidence_cluster_pairs WHERE left_revision=a AND right_revision=b
  AND (reviewer IS NOT NULL OR (profile=version AND (p_method='exact' OR fingerprint=p_digest)))) THEN
  RETURN QUERY SELECT 'existing'::text,NULL::uuid; RETURN;
 END IF;
 IF p_method='exact' THEN
  IF NOT hit_rate('cluster:exact',12,60) THEN RETURN QUERY SELECT 'limit'::text,NULL::uuid; RETURN; END IF;
  INSERT INTO evidence_cluster_pairs(left_revision,right_revision,method,profile,fingerprint,started_by,verdict,reason)
   VALUES(a,b,'exact',version,p_digest,actor(),'equivalent','same_requirements');
  RETURN QUERY SELECT 'recorded'::text,NULL::uuid; RETURN;
 END IF;
 IF p_model IS DISTINCT FROM 'accounts/fireworks/models/deepseek-v4p1-flash-1214'
 OR p_input IS NULL OR p_input NOT BETWEEN 128 AND 4096 OR p_output IS NULL OR p_output NOT BETWEEN 16 AND 1024
 OR p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25) OR p_in_rate IS NULL OR p_out_rate IS NULL
 OR NOT (p_in_rate BETWEEN 0.000001 AND 9999.999999 AND p_out_rate BETWEEN 0.000001 AND 9999.999999)
 OR p_in_rate<>round(p_in_rate,6) OR p_out_rate<>round(p_out_rate,6) THEN PERFORM forbidden(); END IF;
 IF NOT hit_rate('cluster:provider',3,60) THEN RETURN QUERY SELECT 'limit'::text,NULL::uuid; RETURN; END IF;
 amount:=(p_input*p_in_rate+p_output*p_out_rate)/1000000;
 SELECT * INTO STRICT balance FROM ai_budget WHERE singleton FOR UPDATE;
 IF balance.halted OR balance.committed_usd+amount>p_cap THEN RETURN QUERY SELECT 'budget'::text,NULL::uuid; RETURN; END IF;
 UPDATE ai_budget SET committed_usd=committed_usd+amount WHERE singleton;
 INSERT INTO ai_usage(model,prompt_version,category,input_limit,output_limit,input_rate,output_rate,reserved_usd)
 VALUES(p_model,version,p_digest,p_input,p_output,p_in_rate,p_out_rate,amount) RETURNING id INTO usage;
 INSERT INTO evidence_cluster_pairs(left_revision,right_revision,method,profile,fingerprint,usage_id,started_by)
 VALUES(a,b,'ai',version,p_digest,usage,actor()) RETURNING id INTO candidate;
 RETURN QUERY SELECT 'reserved'::text,candidate;
END $$;

CREATE FUNCTION cluster_prepare(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE p evidence_cluster_pairs; data jsonb;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO p FROM evidence_cluster_pairs WHERE id=p_id AND started_by=actor() AND method='ai' AND dispatched_at IS NULL;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM ai_usage WHERE id=p.usage_id AND state='pending') THEN RETURN NULL; END IF;
 PERFORM cluster_lock_sources(ARRAY[p.left_revision,p.right_revision]);
 data:=cluster_pair_data(p.left_revision,p.right_revision);
 IF data IS NULL OR (data->>'conflict')::boolean THEN RETURN NULL; END IF;
 UPDATE evidence_cluster_pairs SET dispatched_at=clock_timestamp() WHERE id=p_id;
 RETURN data->'projection';
END $$;

CREATE FUNCTION cluster_settle(p_id uuid,p_input integer,p_output integer,p_verdict text,p_reason text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE p evidence_cluster_pairs; u ai_usage; data jsonb; valid boolean;
BEGIN
 -- A run can account for billing after admin rights or source eligibility have
 -- been revoked, but cannot save a decision in that case.
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO p FROM evidence_cluster_pairs WHERE id=p_id AND started_by=actor() AND method='ai';
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM cluster_lock_sources(ARRAY[p.left_revision,p.right_revision]);
 PERFORM singleton FROM ai_budget WHERE singleton FOR UPDATE;
 SELECT * INTO u FROM ai_usage WHERE id=p.usage_id AND state='pending' FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF p.dispatched_at IS NULL THEN
  UPDATE ai_budget SET committed_usd=committed_usd-u.reserved_usd WHERE singleton;
  UPDATE ai_usage SET state='failed',estimated_usd=0,input_tokens=0,output_tokens=0,finished_at=clock_timestamp() WHERE id=u.id;
  RETURN false;
 END IF;
 data:=cluster_pair_data(p.left_revision,p.right_revision);
 valid:=coalesce(admin() AND data IS NOT NULL AND NOT (data->>'conflict')::boolean
  AND p_input BETWEEN 1 AND u.input_limit AND p_output BETWEEN 0 AND u.output_limit
  AND CASE p_verdict
  WHEN 'equivalent' THEN p_reason='same_requirements' AND data->'projection'->0=data->'projection'->1
    AND data->'projection'->0->>'requirement'<>'unspecified' AND NOT (data->>'numericDetail')::boolean
  WHEN 'related' THEN p_reason='alternative_not_interchangeable'
  WHEN 'distinct' THEN p_reason IN ('specification_conflict','negation_conflict','different_need')
  WHEN 'insufficient_evidence' THEN p_reason IN ('ambiguous_details','untrusted_instruction') ELSE false END,false);
 -- Same shared reservation/settlement logic; unlike fixture reservations, the
 -- cache is bound to the two live revision IDs and never returned across scopes.
 -- ai_settle expects a NULL actor for non-organization usage.
 DECLARE previous text:=current_setting('wakaply.actor',true);
 BEGIN
  PERFORM set_config('wakaply.actor','',true);
  PERFORM ai_settle(u.id,p_input,p_output,valid);
  PERFORM set_config('wakaply.actor',previous,true);
 END;
 IF valid THEN UPDATE evidence_cluster_pairs SET verdict=p_verdict,reason=p_reason WHERE id=p_id; END IF;
 RETURN valid;
END $$;

CREATE FUNCTION cluster_review(p_id uuid,p_confirm boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE p evidence_cluster_pairs; data jsonb;
BEGIN
 IF NOT admin() OR p_confirm IS NULL THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO p FROM evidence_cluster_pairs WHERE id=p_id AND verdict='equivalent';
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM cluster_lock_sources(ARRAY[p.left_revision,p.right_revision]);
 data:=cluster_pair_data(p.left_revision,p.right_revision);
 IF EXISTS(SELECT 1 FROM evidence_contributions WHERE id IN (p.left_revision,p.right_revision) AND contributor_id=actor()) OR
 (p_confirm AND (p.reviewer IS NOT NULL OR data IS NULL OR (data->>'conflict')::boolean OR EXISTS(
  SELECT 1 FROM evidence_cluster_pairs x WHERE x.left_revision=p.left_revision AND x.right_revision=p.right_revision
   AND (x.created_at,x.id)>(p.created_at,p.id) AND (x.verdict IS NOT NULL OR x.dispatched_at IS NOT NULL))
  OR EXISTS(
  SELECT 1 FROM evidence_cluster_pairs x WHERE x.reviewer IS NOT NULL
  AND (x.left_revision IN (p.left_revision,p.right_revision) OR x.right_revision IN (p.left_revision,p.right_revision))
  AND cluster_pair_data(x.left_revision,x.right_revision) IS NOT NULL)))
  OR (NOT p_confirm AND p.reviewer IS NULL) THEN PERFORM forbidden(); END IF;
 UPDATE evidence_cluster_pairs SET reviewer=CASE WHEN p_confirm THEN actor() END,reviewed_at=CASE WHEN p_confirm THEN clock_timestamp() END WHERE id=p_id;
 PERFORM record_audit(CASE WHEN p_confirm THEN 'cluster.confirmed' ELSE 'cluster.reopened' END,p_id);
END $$;

CREATE FUNCTION cluster_review_queue(p_country text,p_period date) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN QUERY SELECT jsonb_build_object('id',p.id,'left',p.left_revision,'right',p.right_revision,'method',p.method,'profile',p.profile,
  'verdict',p.verdict,'reason',p.reason,'confirmed',p.reviewer IS NOT NULL,'model',u.model,
  'projection',data.value->'projection')
 FROM evidence_cluster_pairs p JOIN evidence_contributions e ON e.id=p.left_revision LEFT JOIN ai_usage u ON u.id=p.usage_id
 CROSS JOIN LATERAL (SELECT cluster_pair_data(p.left_revision,p.right_revision) AS value) data
 WHERE e.country=p_country AND e.period=p_period AND p.verdict IN ('equivalent','related','insufficient_evidence')
 AND (p.reviewer IS NOT NULL OR NOT EXISTS(SELECT 1 FROM evidence_cluster_pairs newer
  WHERE newer.left_revision=p.left_revision AND newer.right_revision=p.right_revision
  AND (newer.reviewer IS NOT NULL OR ((newer.created_at,newer.id)>(p.created_at,p.id)
   AND (newer.verdict IS NOT NULL OR newer.dispatched_at IS NOT NULL)))))
 AND data.value IS NOT NULL AND NOT (data.value->>'conflict')::boolean ORDER BY p.created_at DESC,p.id LIMIT 100;
END $$;

CREATE FUNCTION cluster_projection_queue(p_country text,p_period date) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN QUERY SELECT jsonb_build_object('revision',e.id,'topic',e.topic,'kind',t.kind,'category',t.category,
  'purpose',c.purpose,'requirement',c.requirement,'self',e.contributor_id=actor())
 FROM evidence_cluster_consent c JOIN evidence_contributions e ON e.id=c.contribution JOIN evidence_topics t ON t.code=e.topic
 WHERE e.country=p_country AND e.period=p_period AND c.revoked_at IS NULL AND c.reviewed_at IS NULL AND evidence_live(e)
 ORDER BY c.granted_at,e.id LIMIT 100;
END $$;

REVOKE ALL ON FUNCTION cluster_lock_sources(uuid[]),cluster_projection(uuid),cluster_pair_data(uuid,uuid),
 cluster_consent(uuid,boolean,text,text),cluster_review_projection(uuid),cluster_plan(text,date),
 cluster_book(uuid,uuid,text,text,text,integer,integer,numeric,numeric,numeric),cluster_prepare(uuid),
 cluster_settle(uuid,integer,integer,text,text),cluster_review(uuid,boolean),cluster_review_queue(text,date),cluster_projection_queue(text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cluster_consent(uuid,boolean,text,text),cluster_review_projection(uuid),cluster_plan(text,date),
 cluster_book(uuid,uuid,text,text,text,integer,integer,numeric,numeric,numeric),cluster_prepare(uuid),
 cluster_settle(uuid,integer,integer,text,text),cluster_review(uuid,boolean),cluster_review_queue(text,date),cluster_projection_queue(text,date) TO wakaply_runtime;
