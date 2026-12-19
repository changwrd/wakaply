SET LOCAL search_path=wakaply,pg_catalog;

-- Deliberately unrelated to demand_signals, evidence_contributions, AI usage,
-- or any public projection. There are no runtime table privileges.
CREATE TABLE external_sources (
 code text PRIMARY KEY CHECK(code ~ '^[a-z][a-z0-9-]{1,30}$'),
 private_ingest boolean NOT NULL DEFAULT false,
 last_success timestamptz, next_attempt timestamptz NOT NULL DEFAULT '-infinity'
);
INSERT INTO external_sources(code,private_ingest) VALUES ('ted',true);

CREATE TABLE external_sync_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source text NOT NULL REFERENCES external_sources,
 actor uuid NOT NULL,
 day date NOT NULL,
 begun timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished timestamptz,
 state text NOT NULL DEFAULT 'running' CHECK(state IN ('running','completed','bounded','rate_limited','timeout','unavailable','malformed')),
 imported int NOT NULL DEFAULT 0 CHECK(imported BETWEEN 0 AND 12),
 duplicates int NOT NULL DEFAULT 0 CHECK(duplicates BETWEEN 0 AND 100),
 excluded int NOT NULL DEFAULT 0 CHECK(excluded BETWEEN 0 AND 100)
);
CREATE UNIQUE INDEX external_sync_single ON external_sync_runs(source) WHERE finished IS NULL;
CREATE INDEX external_sync_history ON external_sync_runs(source,begun DESC);

CREATE TABLE external_notices (
 source text NOT NULL REFERENCES external_sources,
 publication text NOT NULL CHECK(publication ~ '^[1-9][0-9]{0,7}-20[0-9]{2}$'),
 identifier uuid NOT NULL, version int NOT NULL CHECK(version BETWEEN 1 AND 99),
 procedure_id uuid NOT NULL, published date NOT NULL,
 language text NOT NULL CHECK(language ~ '^[A-Z]{3}$'),
 kind text NOT NULL CHECK(kind IN ('competition','result')),
 replaces text CHECK(replaces ~ '^([1-9][0-9]{0,7}-20[0-9]{2}|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}-[0-9]{2})$'),
 run uuid NOT NULL REFERENCES external_sync_runs,
 PRIMARY KEY(source,publication), UNIQUE(source,identifier,version),
 CHECK(replaces IS DISTINCT FROM publication AND replaces IS DISTINCT FROM identifier::text||'-'||lpad(version::text,2,'0'))
);
CREATE INDEX external_notice_procedure ON external_notices(source,procedure_id,published);

CREATE TABLE external_lots (
 source text NOT NULL, publication text NOT NULL, lot text NOT NULL CHECK(lot='' OR lot ~ '^LOT-[0-9]{4}$'),
 outcome text NOT NULL CHECK(outcome IN ('request','no_submissions','unsuccessful','awarded','pending','cancelled','unclear')),
 reason text CHECK(reason IN ('no-rece','all-rej','chan-need','ins-fund','no-signed','one-admis','other','rev-body','rev-buyer','tch-pr-error','cancel','cancel-intent','susp-review')),
 cpv text CHECK(cpv ~ '^[0-9]{8}$'), country text CHECK(country ~ '^[A-Z]{3}$'),
 region text CHECK(region ~ '^[A-Z]{2}[A-Z0-9]{1,3}$'), deadline date,
 estimate numeric(26,8) CHECK(estimate>=0), currency text CHECK(currency ~ '^[A-Z]{3}$'),
 CHECK((estimate IS NULL)=(currency IS NULL)),
 CHECK(outcome<>'no_submissions' OR reason IS NOT DISTINCT FROM 'no-rece'),
 PRIMARY KEY(source,publication,lot), FOREIGN KEY(source,publication) REFERENCES external_notices
);
ALTER TABLE external_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_lots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON external_sources,external_sync_runs,external_notices,external_lots FROM PUBLIC,wakaply_runtime;

CREATE FUNCTION external_begin(p_source text,p_day date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE s external_sources; r uuid;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN (now() AT TIME ZONE 'UTC')::date-30 AND (now() AT TIME ZONE 'UTC')::date THEN
  RAISE EXCEPTION 'invalid sync day' USING ERRCODE='22023';
 END IF;
 SELECT * INTO s FROM external_sources WHERE code=p_source FOR UPDATE;
 IF NOT FOUND OR NOT s.private_ingest THEN PERFORM forbidden(); END IF;
 UPDATE external_sync_runs SET finished=clock_timestamp(),state='timeout'
  WHERE source=s.code AND finished IS NULL AND begun<clock_timestamp()-interval '2 minutes';
 IF s.next_attempt>clock_timestamp() OR EXISTS(SELECT 1 FROM external_sync_runs WHERE source=s.code AND finished IS NULL) THEN RETURN NULL; END IF;
 UPDATE external_sources SET next_attempt=clock_timestamp()+interval '1 minute' WHERE code=s.code;
 INSERT INTO external_sync_runs(source,actor,day) VALUES(s.code,actor(),p_day) RETURNING id INTO r;
 RETURN r;
END $$;

CREATE FUNCTION external_import(p_run uuid,n jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE r external_sync_runs; x external_notices; l jsonb;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 SELECT * INTO r FROM external_sync_runs WHERE id=p_run AND actor=actor() AND finished IS NULL
  AND begun>clock_timestamp()-interval '2 minutes' FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM external_sources WHERE code=r.source AND private_ingest) THEN PERFORM forbidden(); END IF;
 IF n->>'published' IS DISTINCT FROM r.day::text OR jsonb_typeof(n->'lots') IS DISTINCT FROM 'array'
  OR jsonb_array_length(n->'lots') NOT BETWEEN 1 AND 100 OR r.imported>=12 THEN
  RAISE EXCEPTION 'invalid external projection' USING ERRCODE='22023';
 END IF;
 SELECT * INTO x FROM external_notices WHERE source=r.source AND
  (publication=n->>'publication' OR (identifier=(n->>'identifier')::uuid AND version=(n->>'version')::int));
 IF FOUND THEN
  -- Compare normalized projections: a changed notice must carry a new
  -- official revision, not silently overwrite the previous observation.
  IF x.publication<>n->>'publication' OR x.identifier<>(n->>'identifier')::uuid OR x.version<>(n->>'version')::int OR
     x.published<>r.day OR x.procedure_id<>(n->>'procedure')::uuid OR x.language<>n->>'language' OR x.kind<>n->>'kind' OR x.replaces IS DISTINCT FROM n->>'replaces'
     OR (SELECT count(*) FROM external_lots WHERE source=x.source AND publication=x.publication)<>jsonb_array_length(n->'lots')
  THEN RAISE EXCEPTION 'external revision conflict' USING ERRCODE='22023'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(n->'lots') LOOP
   IF NOT EXISTS(SELECT 1 FROM external_lots a WHERE a.source=x.source AND a.publication=x.publication AND a.lot=coalesce(l->>'lot','') AND
    ROW(a.outcome,a.reason,a.cpv,a.country,a.region,a.deadline,a.estimate,a.currency) IS NOT DISTINCT FROM
    ROW(l->>'outcome',l->>'reason',l->>'cpv',l->>'country',l->>'region',(l->>'deadline')::date,(l->>'estimate')::numeric,l->>'currency'))
   THEN RAISE EXCEPTION 'external lot revision conflict' USING ERRCODE='22023'; END IF;
  END LOOP;
  RETURN false;
 END IF;
 INSERT INTO external_notices(source,publication,identifier,version,procedure_id,published,language,kind,replaces,run)
  VALUES(r.source,n->>'publication',(n->>'identifier')::uuid,(n->>'version')::int,(n->>'procedure')::uuid,
   r.day,n->>'language',n->>'kind',n->>'replaces',r.id);
 FOR l IN SELECT * FROM jsonb_array_elements(n->'lots') LOOP
  INSERT INTO external_lots(source,publication,lot,outcome,reason,cpv,country,region,deadline,estimate,currency)
   VALUES(r.source,n->>'publication',coalesce(l->>'lot',''),l->>'outcome',l->>'reason',l->>'cpv',l->>'country',l->>'region',
    (l->>'deadline')::date,(l->>'estimate')::numeric,l->>'currency');
 END LOOP;
 UPDATE external_sync_runs SET imported=imported+1 WHERE id=r.id;
 RETURN true;
END $$;

CREATE FUNCTION external_finish(p_run uuid,p_state text,p_duplicates int,p_excluded int,p_wait int) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE src text;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 IF p_state IS NULL OR p_state='running' THEN RAISE EXCEPTION 'invalid sync outcome' USING ERRCODE='22023'; END IF;
 -- Always acquire the source row before changing the run (same as begin).
 SELECT s.code INTO src FROM external_sources s JOIN external_sync_runs r ON r.source=s.code
  WHERE r.id=p_run AND r.actor=actor() AND r.finished IS NULL FOR UPDATE OF s;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 UPDATE external_sync_runs SET finished=clock_timestamp(),state=p_state,duplicates=p_duplicates,excluded=p_excluded
  WHERE id=p_run AND actor=actor() AND finished IS NULL;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 UPDATE external_sources SET last_success=CASE WHEN p_state IN ('completed','bounded') THEN clock_timestamp() ELSE last_success END,
  next_attempt=greatest(next_attempt,clock_timestamp()+make_interval(secs=>least(86400,greatest(0,p_wait)))) WHERE code=src;
END $$;

CREATE FUNCTION external_inspect(p_source text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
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
   ORDER BY n.published DESC,n.publication DESC,l.lot LIMIT 50) d),'[]'::jsonb))
 FROM external_sources s WHERE s.code=p_source);
END $$;

REVOKE ALL ON FUNCTION external_begin(text,date),external_import(uuid,jsonb),external_finish(uuid,text,int,int,int),external_inspect(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION external_begin(text,date),external_import(uuid,jsonb),external_finish(uuid,text,int,int,int),external_inspect(text) TO wakaply_runtime;
