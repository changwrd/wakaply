SET LOCAL search_path=wakaply,pg_catalog;

ALTER TABLE evidence_cluster_pairs ADD COLUMN rejected_at timestamptz, ADD COLUMN reviewed_non_equivalent_at timestamptz;
CREATE TABLE evidence_cluster_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 country text NOT NULL REFERENCES evidence_countries(code), period date NOT NULL,
 members uuid[] NOT NULL UNIQUE CHECK(cardinality(members) BETWEEN 3 AND 8),
 proofs jsonb NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','confirmed','rejected')),
 invalidated boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE evidence_cluster_groups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON evidence_cluster_groups FROM PUBLIC,wakaply_runtime;

-- A group is a clique of explicit direct comparisons, never the union of paths.
-- Exact proofs are computed independently across every pair. Semantic proofs
-- must be the current validated, non-rejected equivalent candidate.
CREATE FUNCTION cluster_group_proofs(ids uuid[]) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE a uuid; b uuid; d jsonb; p evidence_cluster_pairs; result jsonb:='[]';
BEGIN
 IF ids IS NULL OR cardinality(ids) NOT BETWEEN 3 AND 8 THEN RETURN NULL; END IF;
 FOR a,b IN SELECT x,y FROM unnest(ids) x CROSS JOIN unnest(ids) y WHERE x<y ORDER BY x,y LOOP
  d:=cluster_pair_data(a,b);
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

CREATE FUNCTION cluster_group_live(g evidence_cluster_groups) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT NOT g.invalidated AND coalesce(cluster_group_proofs(g.members)=g.proofs,false)
$$;

CREATE FUNCTION cluster_pair_group_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NEW.reviewer IS NOT NULL AND OLD.reviewer IS DISTINCT FROM NEW.reviewer AND
  EXISTS(SELECT 1 FROM evidence_cluster_groups g WHERE g.state='confirmed' AND g.members&&ARRAY[NEW.left_revision,NEW.right_revision]
    AND cluster_group_live(g)) THEN PERFORM forbidden(); END IF;
 IF NEW.rejected_at IS NOT NULL AND OLD.rejected_at IS NULL THEN
  UPDATE evidence_cluster_groups SET invalidated=true,version=version+1
   WHERE members @> ARRAY[NEW.left_revision,NEW.right_revision] AND NOT invalidated;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cluster_pair_group_guard BEFORE UPDATE OF reviewer,rejected_at ON evidence_cluster_pairs
 FOR EACH ROW EXECUTE FUNCTION cluster_pair_group_guard();

CREATE FUNCTION cluster_decide_pair(p_id uuid,p_action text,p_expected text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE p evidence_cluster_pairs; status text; d jsonb;
BEGIN
 IF NOT admin() OR p_action IS NULL OR p_action NOT IN ('confirm','reject','reopen') THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO p FROM evidence_cluster_pairs WHERE id=p_id AND verdict IN ('equivalent','related','insufficient_evidence');
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM cluster_lock_sources(ARRAY[p.left_revision,p.right_revision]);
 d:=cluster_pair_data(p.left_revision,p.right_revision);
 status:=CASE WHEN p.rejected_at IS NOT NULL THEN 'rejected' WHEN p.reviewer IS NOT NULL THEN 'confirmed'
  WHEN p.reviewed_non_equivalent_at IS NOT NULL THEN 'reviewed' ELSE 'pending' END;
 IF d IS NULL OR (d->>'conflict')::boolean OR p_expected IS DISTINCT FROM status OR
  EXISTS(SELECT 1 FROM evidence_contributions WHERE id IN (p.left_revision,p.right_revision) AND contributor_id=actor())
  OR EXISTS(SELECT 1 FROM evidence_cluster_pairs x WHERE x.left_revision=p.left_revision AND x.right_revision=p.right_revision
   AND (x.created_at,x.id)>(p.created_at,p.id) AND (x.verdict IS NOT NULL OR x.dispatched_at IS NOT NULL)) THEN PERFORM forbidden(); END IF;
 IF p_action='confirm' AND status='pending' AND p.verdict='equivalent' THEN PERFORM cluster_review(p_id,true);
 ELSIF p_action='confirm' AND status='pending' AND p.verdict IN ('related','insufficient_evidence') THEN
  UPDATE evidence_cluster_pairs SET reviewed_non_equivalent_at=clock_timestamp() WHERE id=p_id;
  PERFORM record_audit('cluster.non_equivalent_reviewed',p_id);
 ELSIF p_action='reject' AND status='pending' THEN
  UPDATE evidence_cluster_pairs SET rejected_at=clock_timestamp() WHERE id=p_id;
  PERFORM record_audit('cluster.pair_rejected',p_id);
 ELSIF p_action='reopen' AND status='confirmed' THEN PERFORM cluster_review(p_id,false);
 ELSIF p_action='reopen' AND status='rejected' THEN
  UPDATE evidence_cluster_pairs SET rejected_at=NULL WHERE id=p_id;
  PERFORM record_audit('cluster.reopened',p_id);
 ELSIF p_action='reopen' AND status='reviewed' THEN
  UPDATE evidence_cluster_pairs SET reviewed_non_equivalent_at=NULL WHERE id=p_id;
  PERFORM record_audit('cluster.reopened',p_id);
 ELSE PERFORM forbidden(); END IF;
END $$;

-- Guard every existing caller of the 0013 legacy pair confirmation function.
CREATE FUNCTION cluster_pair_rejection_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NEW.reviewer IS NOT NULL AND NEW.rejected_at IS NOT NULL THEN PERFORM forbidden(); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cluster_pair_rejection_guard BEFORE UPDATE OF reviewer,rejected_at ON evidence_cluster_pairs
 FOR EACH ROW EXECUTE FUNCTION cluster_pair_rejection_guard();

CREATE FUNCTION cluster_group_create(p_members uuid[]) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE ids uuid[]; proofs jsonb; g uuid; e evidence_contributions;
BEGIN
 IF NOT admin() OR p_members IS NULL OR cardinality(p_members) NOT BETWEEN 3 AND 8 THEN PERFORM forbidden(); END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO ids FROM unnest(p_members) x WHERE x IS NOT NULL;
 IF cardinality(ids) IS DISTINCT FROM cardinality(p_members) THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 PERFORM cluster_lock_sources(ids);
 IF EXISTS(SELECT 1 FROM evidence_contributions WHERE id=ANY(ids) AND contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 proofs:=cluster_group_proofs(ids);
 IF proofs IS NULL THEN RAISE EXCEPTION 'cluster_incomplete' USING ERRCODE='22023'; END IF;
 SELECT * INTO STRICT e FROM evidence_contributions WHERE id=ids[1];
 INSERT INTO evidence_cluster_groups(country,period,members,proofs) VALUES(e.country,e.period,ids,proofs)
 ON CONFLICT(members) DO NOTHING RETURNING id INTO g;
 IF FOUND THEN PERFORM record_audit('cluster.group_created',g);
 ELSE
  SELECT id INTO g FROM evidence_cluster_groups x WHERE x.members=ids AND cluster_group_live(x);
  IF NOT FOUND THEN RAISE EXCEPTION 'cluster_incomplete' USING ERRCODE='22023'; END IF;
 END IF;
 RETURN g;
END $$;

CREATE FUNCTION cluster_group_decide(p_id uuid,p_action text,p_version int) RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE g evidence_cluster_groups; next_state text;
BEGIN
 IF NOT admin() OR p_action IS NULL OR p_action NOT IN ('confirm','reject','reopen') THEN PERFORM forbidden(); END IF;
 PERFORM pg_advisory_xact_lock(657404120);
 SELECT * INTO g FROM evidence_cluster_groups WHERE id=p_id AND version=p_version;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM cluster_lock_sources(g.members);
 IF NOT cluster_group_live(g) OR EXISTS(SELECT 1 FROM evidence_contributions
 WHERE id=ANY(g.members) AND contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 IF p_action='confirm' AND g.state='pending' THEN
  IF EXISTS(SELECT 1 FROM evidence_cluster_groups x WHERE x.id<>g.id AND x.state='confirmed' AND x.members&&g.members AND cluster_group_live(x))
   OR EXISTS(SELECT 1 FROM evidence_cluster_pairs p WHERE p.reviewer IS NOT NULL AND
    (p.left_revision=ANY(g.members) OR p.right_revision=ANY(g.members)) AND cluster_pair_data(p.left_revision,p.right_revision) IS NOT NULL)
    THEN PERFORM forbidden(); END IF;
  next_state:='confirmed';
 ELSIF p_action='reject' AND g.state='pending' THEN next_state:='rejected';
 ELSIF p_action='reopen' AND g.state IN ('confirmed','rejected') THEN next_state:='pending';
 ELSE PERFORM forbidden(); END IF;
 UPDATE evidence_cluster_groups SET state=next_state,version=version+1 WHERE id=p_id;
 PERFORM record_audit(CASE p_action WHEN 'confirm' THEN 'cluster.group_confirmed'
  WHEN 'reject' THEN 'cluster.group_rejected' ELSE 'cluster.group_reopened' END,p_id);
END $$;

CREATE FUNCTION cluster_target(p_country text,p_period date,a uuid,b uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() OR EXISTS(SELECT 1 FROM evidence_contributions WHERE id IN (a,b) AND contributor_id=actor()) THEN PERFORM forbidden(); END IF;
 IF NOT EXISTS(SELECT 1 FROM evidence_contributions WHERE id=a AND country=p_country AND period=p_period) THEN RETURN NULL; END IF;
 RETURN cluster_pair_data(least(a,b),greatest(a,b));
END $$;

CREATE FUNCTION cluster_workbench(p_country text,p_period date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN jsonb_build_object(
 'sources',coalesce((SELECT jsonb_agg(s.item) FROM (
  SELECT jsonb_build_object('revision',e.id,'topic',e.topic,'kind',t.kind,'language',e.language,'self',e.contributor_id=actor(),
   'descriptor',cluster_projection(e.id),'consent',CASE WHEN c.revoked_at IS NOT NULL THEN 'revoked' WHEN c.reviewed_at IS NOT NULL THEN 'approved'
   WHEN c.contribution IS NOT NULL THEN 'pending' ELSE 'missing' END) AS item
  FROM evidence_contributions e JOIN evidence_topics t ON t.code=e.topic LEFT JOIN evidence_cluster_consent c ON c.contribution=e.id
  WHERE e.country=p_country AND e.period=p_period AND evidence_live(e) ORDER BY e.granted_at,e.id LIMIT 100
 ) s),'[]'),
 'pairs',coalesce((SELECT jsonb_agg(item.data||jsonb_build_object('rejected',p.rejected_at IS NOT NULL,
 'reviewed',p.reviewed_non_equivalent_at IS NOT NULL))
 FROM cluster_review_queue(p_country,p_period) item(data)
 JOIN evidence_cluster_pairs p ON p.id=(item.data->>'id')::uuid),'[]'),
 'groups',coalesce((SELECT jsonb_agg(g.item) FROM (
   SELECT jsonb_build_object('id',x.id,'state',x.state,'version',x.version,'members',x.members,'live',cluster_group_live(x),
    'ai', (SELECT count(*) FROM jsonb_array_elements(x.proofs) proof WHERE proof->>'method'='ai')) AS item
   FROM evidence_cluster_groups x WHERE x.country=p_country AND x.period=p_period ORDER BY x.created_at DESC,x.id LIMIT 50
 ) g),'[]'),
 'threshold',(SELECT greatest(min_contributors,min_geo) FROM evidence_policy WHERE singleton),
 'audit',coalesce((SELECT jsonb_agg(jsonb_build_object('event',a.event,'at',a.created_at) ORDER BY a.created_at DESC,a.id DESC)
  FROM (SELECT id,event,created_at FROM audit_logs WHERE event IN ('cluster.consent_granted','cluster.consent_revoked','cluster.projection_approved',
   'cluster.confirmed','cluster.reopened','cluster.pair_rejected','cluster.non_equivalent_reviewed',
   'cluster.group_created','cluster.group_confirmed','cluster.group_rejected','cluster.group_reopened')
   ORDER BY created_at DESC,id DESC LIMIT 30) a),'[]'));
END $$;

CREATE FUNCTION cluster_owner_consent(p_source uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('revision',e.id,'state',CASE WHEN c.revoked_at IS NOT NULL THEN 'revoked'
 WHEN c.reviewed_at IS NOT NULL THEN 'approved' WHEN c.contribution IS NOT NULL THEN 'pending' ELSE 'missing' END)
 FROM evidence_contributions e LEFT JOIN evidence_cluster_consent c ON c.contribution=e.id
 WHERE e.source_id=p_source AND e.contributor_id=actor() AND evidence_live(e)
 ORDER BY e.granted_at DESC,e.id LIMIT 1
$$;

REVOKE ALL ON FUNCTION cluster_group_proofs(uuid[]),cluster_group_live(evidence_cluster_groups),cluster_pair_group_guard(),
 cluster_pair_rejection_guard(),cluster_decide_pair(uuid,text,text),cluster_group_create(uuid[]),cluster_group_decide(uuid,text,int),
 cluster_target(text,date,uuid,uuid),cluster_workbench(text,date),cluster_owner_consent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cluster_decide_pair(uuid,text,text),cluster_group_create(uuid[]),cluster_group_decide(uuid,text,int),
 cluster_target(text,date,uuid,uuid),cluster_workbench(text,date),cluster_owner_consent(uuid) TO wakaply_runtime;
