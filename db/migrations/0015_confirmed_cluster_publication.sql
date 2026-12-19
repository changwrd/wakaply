SET LOCAL search_path=wakaply,pg_catalog;

ALTER TABLE evidence_findings ADD COLUMN cluster_group uuid UNIQUE REFERENCES evidence_cluster_groups(id),
 ADD COLUMN cluster_version int, ADD CONSTRAINT evidence_cluster_snapshot CHECK((cluster_group IS NULL)=(cluster_version IS NULL));

-- Frozen reads allow only the finding's own sealed members; planning keeps
-- the original contributor election and excludes all previously claimed members.
CREATE FUNCTION cluster_projection(p_revision uuid,p_finding uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('topic',e.topic,'kind',t.kind,'category',t.category,'purpose',c.purpose,'requirement',c.requirement)
 FROM evidence_contributions e JOIN evidence_topics t ON t.code=e.topic JOIN evidence_cluster_consent c ON c.contribution=e.id
 WHERE e.id=p_revision AND c.revoked_at IS NULL AND c.reviewed_at IS NOT NULL AND evidence_live(e)
 -- Use the same contributor election and sealed-membership rule as publication.
 AND ((p_finding IS NOT NULL AND EXISTS(SELECT 1 FROM evidence_finding_members m WHERE m.finding_id=p_finding AND m.contribution_id=e.id)) OR (p_finding IS NULL
 AND NOT EXISTS(SELECT 1 FROM evidence_finding_members f WHERE f.period=e.period AND f.contributor_id=e.contributor_id)
 AND NOT EXISTS(SELECT 1 FROM evidence_contributions earlier WHERE earlier.period=e.period AND earlier.contributor_id=e.contributor_id
 AND (earlier.granted_at,earlier.id)<(e.granted_at,e.id) AND evidence_live(earlier))))
$$;

CREATE FUNCTION cluster_pair_data(a uuid,b uuid,p_finding uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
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
 CROSS JOIN LATERAL (SELECT cluster_projection(a,p_finding) AS value) pa CROSS JOIN LATERAL (SELECT cluster_projection(b,p_finding) AS value) pb
 WHERE a<b AND x.id=a AND y.id=b AND x.source_id<>y.source_id AND x.contributor_id<>y.contributor_id
 AND pa.value IS NOT NULL AND pb.value IS NOT NULL AND pa.value->>'category'=pb.value->>'category'
$$;

CREATE FUNCTION cluster_group_proofs(ids uuid[],p_finding uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE a uuid; b uuid; d jsonb; p evidence_cluster_pairs; result jsonb:='[]';
BEGIN
 IF ids IS NULL OR cardinality(ids) NOT BETWEEN 3 AND 8 THEN RETURN NULL; END IF;
 FOR a,b IN SELECT x,y FROM unnest(ids) x CROSS JOIN unnest(ids) y WHERE x<y ORDER BY x,y LOOP
  d:=cluster_pair_data(a,b,p_finding);
  IF d IS NULL OR (d->>'conflict')::boolean THEN RETURN NULL; END IF;
  SELECT * INTO p FROM evidence_cluster_pairs WHERE left_revision=a AND right_revision=b
   AND (verdict IS NOT NULL OR dispatched_at IS NOT NULL) ORDER BY created_at DESC,id DESC LIMIT 1;
  IF FOUND AND (p.rejected_at IS NOT NULL OR p.verdict IS DISTINCT FROM 'equivalent') THEN RETURN NULL; END IF;
  IF (d->>'exact')::boolean THEN
   result:=result||jsonb_build_array(jsonb_build_object('left',a,'right',b,'method','exact'));
  ELSIF p.id IS NOT NULL AND p.verdict='equivalent' AND NOT (d->>'numericDetail')::boolean THEN
   result:=result||jsonb_build_array(jsonb_build_object('left',a,'right',b,'method','ai','pair',p.id));
  ELSE RETURN NULL;
  END IF;
 END LOOP;
 IF jsonb_array_length(result)<>cardinality(ids)*(cardinality(ids)-1)/2 THEN RETURN NULL; END IF;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION cluster_projection(p_revision uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT cluster_projection(p_revision,NULL)
$$;
CREATE OR REPLACE FUNCTION cluster_pair_data(a uuid,b uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT cluster_pair_data(a,b,NULL)
$$;
CREATE OR REPLACE FUNCTION cluster_group_proofs(ids uuid[]) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT cluster_group_proofs(ids,NULL)
$$;

-- Internal writer shared by both publication paths.
CREATE FUNCTION evidence_seal(p_topic text,p_country text,p_period date,members uuid[],min_budget int,
 p_calculation text,p_group uuid,p_version int) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE fid uuid; pid uuid; typical jsonb;
BEGIN
 -- No individual extremes, exact small-cell counts, overlapping drill-downs, missing-coverage counts or other budget cells.
 SELECT jsonb_build_object('currency',g.currency,'basis',g.basis,'bandLow',floor(g.median/100)*100,'bandHigh',floor(g.median/100)*100+100)
 INTO typical FROM (
  SELECT currency,basis,count(*) AS n,evidence_median(array_agg(budget ORDER BY budget)) AS median FROM evidence_contributions
  WHERE id=ANY(members) AND budget BETWEEN 1 AND 1000000 GROUP BY currency,basis HAVING count(*)>=min_budget
 ) g ORDER BY g.n DESC,g.currency,g.basis LIMIT 1;
 INSERT INTO evidence_findings(topic,country,period,payload,calculation,cluster_group,cluster_version) VALUES(p_topic,p_country,p_period,
  jsonb_build_object('topic',p_topic,'country',p_country,'windowStart',p_period,'windowEnd',(p_period+interval '3 months')::date,
   'coverage',CASE WHEN cardinality(members)<10 THEN '5-9' WHEN cardinality(members)<20 THEN '10-19' ELSE '20+' END,
   'budget',typical,'reviewedOn',(statement_timestamp() AT TIME ZONE 'UTC')::date,'source','first_party','calculation',p_calculation),p_calculation,p_group,p_version)
 RETURNING id,public_id INTO fid,pid;
 INSERT INTO evidence_finding_members(finding_id,contribution_id,contributor_id,period)
 SELECT fid,e.id,e.contributor_id,e.period FROM evidence_contributions e WHERE e.id=ANY(members);
 PERFORM record_audit('evidence.published',fid,'{}');
 RETURN pid;
END $$;

CREATE OR REPLACE FUNCTION evidence_publish(p_topic text,p_country text,p_period date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE config evidence_policy; members uuid[]; support integer;
BEGIN
 IF NOT admin() OR p_period IS NULL OR (p_period+interval '3 months')::date>(statement_timestamp() AT TIME ZONE 'UTC')::date
  OR p_period<>date_trunc('quarter',p_period::timestamp)::date THEN PERFORM forbidden(); END IF;
 -- Serialize claims across buckets and check eligibility again after acquiring source/approval locks.
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO STRICT config FROM evidence_policy WHERE singleton FOR SHARE;
 IF NOT config.enabled OR EXISTS(SELECT 1 FROM evidence_findings WHERE topic=p_topic AND country=p_country AND period=p_period) THEN PERFORM forbidden(); END IF;
 SELECT array_agg(c.id ORDER BY c.id) INTO members FROM evidence_candidates() c WHERE c.topic=p_topic AND c.country=p_country AND c.period=p_period;
 IF coalesce(cardinality(members),0)<greatest(config.min_contributors,config.min_geo) THEN PERFORM forbidden(); END IF;
 PERFORM d.id FROM demand_signals d JOIN evidence_contributions e ON e.source_id=d.id WHERE e.id=ANY(members) ORDER BY d.id FOR SHARE OF d;
 PERFORM m.id FROM moderation_cases m JOIN evidence_contributions e ON e.case_id=m.id WHERE e.id=ANY(members) ORDER BY m.id FOR SHARE OF m,e;
 SELECT count(*) INTO support FROM evidence_contributions e WHERE e.id=ANY(members) AND evidence_live(e);
 IF support<>cardinality(members) OR EXISTS(SELECT 1 FROM evidence_contributions e WHERE e.id=ANY(members) AND e.contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 RETURN evidence_seal(p_topic,p_country,p_period,members,config.min_budget,'exact-country-quarter-v1',NULL,NULL);
END $$;

CREATE OR REPLACE FUNCTION evidence_visible(f evidence_findings) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT f.state='published' AND (f.cluster_group IS NULL OR EXISTS(SELECT 1 FROM evidence_cluster_groups g
  WHERE g.id=f.cluster_group AND g.state='confirmed' AND g.version=f.cluster_version AND NOT g.invalidated
   AND coalesce(cluster_group_proofs(g.members,f.id)=g.proofs,false))) AND EXISTS(SELECT 1 FROM evidence_policy p WHERE p.singleton AND p.enabled AND
  (SELECT count(*) FROM evidence_finding_members x WHERE x.finding_id=f.id)>=greatest(p.min_contributors,p.min_geo)
  AND NOT EXISTS(SELECT 1 FROM evidence_finding_members x JOIN evidence_contributions e ON e.id=x.contribution_id
   WHERE x.finding_id=f.id AND NOT evidence_live(e))) $$;

CREATE FUNCTION cluster_publication_reason(g evidence_cluster_groups) RETURNS text LANGUAGE sql STABLE
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT CASE
  WHEN f.id IS NOT NULL THEN CASE WHEN evidence_visible(f) THEN 'published' ELSE 'withheld' END
  WHEN g.state<>'confirmed' THEN 'unconfirmed'
  WHEN cardinality(g.members)<greatest(5,p.min_contributors,p.min_geo) THEN 'threshold'
  WHEN g.period<>date_trunc('quarter',g.period::timestamp)::date OR
   (g.period+interval '3 months')::date>(statement_timestamp() AT TIME ZONE 'UTC')::date THEN 'openQuarter'
  WHEN EXISTS(SELECT 1 FROM evidence_contributions e JOIN evidence_finding_members m
   ON m.period=e.period AND m.contributor_id=e.contributor_id WHERE e.id=ANY(g.members)) THEN 'claimed'
  WHEN NOT cluster_group_live(g) THEN 'stale'
  WHEN (SELECT count(DISTINCT e.topic) FROM evidence_contributions e WHERE e.id=ANY(g.members))<>1 THEN 'mixedTopic'
  WHEN EXISTS(SELECT 1 FROM evidence_contributions e JOIN evidence_findings x
   ON (e.topic,e.country,e.period)=(x.topic,x.country,x.period) WHERE e.id=ANY(g.members)) THEN 'claimed'
  WHEN EXISTS(SELECT 1 FROM evidence_contributions e WHERE e.id=ANY(g.members) AND e.contributor_id=actor()) THEN 'self'
  WHEN NOT p.enabled THEN 'disabled'
  ELSE 'ready' END
 FROM evidence_policy p LEFT JOIN evidence_findings f ON f.cluster_group=g.id WHERE p.singleton
$$;

CREATE FUNCTION cluster_publication_readiness(p_country text,p_period date) RETURNS SETOF jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN QUERY SELECT jsonb_build_object('id',g.id,'reason',cluster_publication_reason(g),
  'statistics',CASE WHEN cluster_group_live(g) THEN evidence_stats(g.members) END,
  'reopen',g.state='confirmed' AND NOT EXISTS(SELECT 1 FROM evidence_contributions WHERE id=ANY(g.members) AND contributor_id=actor())
    AND EXISTS(SELECT 1 FROM evidence_findings WHERE cluster_group=g.id),
  'proofs',CASE WHEN EXISTS(SELECT 1 FROM evidence_findings f WHERE f.cluster_group=g.id AND evidence_visible(f)) THEN
   (SELECT jsonb_agg(jsonb_build_object('id',x.id,'left',x.left_revision,'right',x.right_revision)
    ORDER BY x.left_revision,x.right_revision) FROM evidence_cluster_pairs x
    WHERE x.rejected_at IS NULL AND x.reviewer IS NULL AND x.verdict='equivalent'
    AND NOT EXISTS(SELECT 1 FROM evidence_contributions e WHERE e.id IN (x.left_revision,x.right_revision) AND e.contributor_id=actor())
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(g.proofs) proof
     WHERE proof->>'left'=x.left_revision::text AND proof->>'right'=x.right_revision::text
      AND ((proof->>'method'='exact' AND x.method='exact') OR proof->>'pair'=x.id::text))) END)
 FROM evidence_cluster_groups g WHERE g.country=p_country AND g.period=p_period
 ORDER BY g.created_at DESC,g.id LIMIT 50;
END $$;

CREATE FUNCTION cluster_publish(p_group uuid,p_version int,p_country text,p_period date) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE g evidence_cluster_groups; topic_code text; minimum_budget int;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO g FROM evidence_cluster_groups WHERE id=p_group AND version=p_version AND country=p_country AND period=p_period;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 SELECT min_budget INTO STRICT minimum_budget FROM evidence_policy WHERE singleton FOR SHARE;
 PERFORM cluster_lock_sources(g.members);
 IF cluster_publication_reason(g) IS DISTINCT FROM 'ready' THEN PERFORM forbidden(); END IF;
 SELECT topic INTO STRICT topic_code FROM evidence_contributions WHERE id=g.members[1];
 RETURN evidence_seal(topic_code,g.country,g.period,g.members,minimum_budget,'confirmed-cluster-country-quarter-v1',g.id,g.version);
END $$;

-- Reopening a sealed confirmation never makes the old public release reusable.
-- The incremented confirmation version permanently breaks the frozen binding.
CREATE FUNCTION cluster_reopen_publication(p_group uuid,p_version int) RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE g evidence_cluster_groups;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO g FROM evidence_cluster_groups WHERE id=p_group AND version=p_version AND state='confirmed';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM evidence_findings WHERE cluster_group=p_group)
 OR EXISTS(SELECT 1 FROM evidence_contributions WHERE id=ANY(g.members) AND contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 UPDATE evidence_cluster_groups SET state='pending',version=version+1 WHERE id=p_group;
 PERFORM record_audit('cluster.group_reopened',p_group);
END $$;

-- After sealing, only an explicit rejection of a recorded supporting pair is
-- allowed here. The existing pair trigger marks every affected group invalid.
CREATE FUNCTION cluster_reject_sealed_proof(p_group uuid,p_pair uuid,p_version int) RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE g evidence_cluster_groups; p evidence_cluster_pairs; d jsonb; f uuid;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO g FROM evidence_cluster_groups WHERE id=p_group AND version=p_version AND state='confirmed';
 SELECT id INTO f FROM evidence_findings WHERE cluster_group=p_group AND cluster_version=p_version;
 SELECT * INTO p FROM evidence_cluster_pairs WHERE id=p_pair AND verdict='equivalent' AND rejected_at IS NULL AND reviewer IS NULL;
 IF p.id IS NULL OR g.id IS NULL OR f IS NULL OR NOT g.members @> ARRAY[p.left_revision,p.right_revision]
 OR EXISTS(SELECT 1 FROM evidence_contributions WHERE id IN (p.left_revision,p.right_revision) AND contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 PERFORM cluster_lock_sources(ARRAY[p.left_revision,p.right_revision]);
 d:=cluster_pair_data(p.left_revision,p.right_revision,f);
 IF d IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g.proofs) proof
  WHERE proof->>'left'=p.left_revision::text AND proof->>'right'=p.right_revision::text
    AND ((proof->>'method'='exact' AND p.method='exact') OR proof->>'pair'=p.id::text)) THEN PERFORM forbidden(); END IF;
 UPDATE evidence_cluster_pairs SET rejected_at=clock_timestamp() WHERE id=p.id;
 PERFORM record_audit('cluster.pair_rejected',p.id);
END $$;

REVOKE ALL ON FUNCTION cluster_projection(uuid,uuid),cluster_pair_data(uuid,uuid,uuid),
 cluster_group_proofs(uuid[],uuid),evidence_seal(text,text,date,uuid[],int,text,uuid,int),
 cluster_publication_reason(evidence_cluster_groups),cluster_publication_readiness(text,date),
 cluster_publish(uuid,int,text,date),cluster_reopen_publication(uuid,int),cluster_reject_sealed_proof(uuid,uuid,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cluster_publication_readiness(text,date),cluster_publish(uuid,int,text,date),
 cluster_reopen_publication(uuid,int),cluster_reject_sealed_proof(uuid,uuid,int) TO wakaply_runtime;
