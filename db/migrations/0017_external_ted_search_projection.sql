SET LOCAL search_path=wakaply,pg_catalog;

ALTER TABLE external_notices
 ALTER COLUMN identifier DROP NOT NULL,
 ALTER COLUMN version DROP NOT NULL,
 ALTER COLUMN procedure_id DROP NOT NULL,
 ALTER COLUMN language DROP NOT NULL,
 DROP CONSTRAINT external_notices_check,
 ADD CONSTRAINT external_notice_not_self_replacing CHECK(replaces IS NULL OR
  (replaces IS DISTINCT FROM publication AND replaces IS DISTINCT FROM identifier::text||'-'||lpad(version::text,2,'0'))),
 ADD CONSTRAINT external_notice_projection_identity CHECK(
  (identifier IS NOT NULL AND version IS NOT NULL AND procedure_id IS NOT NULL AND language IS NOT NULL)
  OR (source='ted' AND identifier IS NULL AND version IS NULL AND procedure_id IS NULL AND language IS NULL AND replaces IS NULL)
 );

-- Keep detailed revisions and their existing conflict checks unchanged.
ALTER FUNCTION external_import(uuid,jsonb) RENAME TO external_import_detailed;
REVOKE ALL ON FUNCTION external_import_detailed(uuid,jsonb) FROM PUBLIC,wakaply_runtime;

CREATE FUNCTION external_import(p_run uuid,n jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE r external_sync_runs; x external_notices; l jsonb;
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 IF n->>'identifier' IS NOT NULL THEN RETURN external_import_detailed(p_run,n); END IF;
 SELECT * INTO r FROM external_sync_runs WHERE id=p_run AND actor=actor() AND finished IS NULL
  AND begun>clock_timestamp()-interval '2 minutes' FOR UPDATE;
 IF NOT FOUND OR r.source<>'ted' OR NOT EXISTS(SELECT 1 FROM external_sources WHERE code=r.source AND private_ingest) THEN
  PERFORM forbidden();
 END IF;
 IF n->>'published' IS DISTINCT FROM r.day::text OR n->>'version' IS NOT NULL OR n->>'procedure' IS NOT NULL
  OR n->>'language' IS NOT NULL OR n->>'replaces' IS NOT NULL OR jsonb_typeof(n->'lots') IS DISTINCT FROM 'array'
  OR jsonb_array_length(n->'lots')<>1 OR r.imported>=12 THEN
  RAISE EXCEPTION 'invalid TED search projection' USING ERRCODE='22023';
 END IF;
 l:=n->'lots'->0;
 IF l->>'lot' IS NOT NULL OR l->>'region' IS NOT NULL OR l->>'deadline' IS NOT NULL
  OR l->>'estimate' IS NOT NULL OR l->>'currency' IS NOT NULL OR NOT (
   (n->>'kind' IS NOT DISTINCT FROM 'competition' AND l->>'outcome' IS NOT DISTINCT FROM 'request' AND l->>'reason' IS NULL)
   OR (n->>'kind' IS NOT DISTINCT FROM 'result' AND l->>'outcome' IS NOT DISTINCT FROM 'unclear')
  ) THEN RAISE EXCEPTION 'invalid TED notice-level observation' USING ERRCODE='22023'; END IF;

 SELECT * INTO x FROM external_notices WHERE source=r.source AND publication=n->>'publication';
 IF FOUND THEN
  -- Search metadata cannot supersede or overwrite a detailed import.
  IF x.published<>r.day OR x.kind IS DISTINCT FROM n->>'kind' OR (x.identifier IS NULL AND NOT EXISTS (
   SELECT 1 FROM external_lots a WHERE a.source=x.source AND a.publication=x.publication AND a.lot=''
    AND ROW(a.outcome,a.reason,a.cpv,a.country) IS NOT DISTINCT FROM ROW(l->>'outcome',l->>'reason',l->>'cpv',l->>'country')
  )) THEN RAISE EXCEPTION 'external revision conflict' USING ERRCODE='22023'; END IF;
  RETURN false;
 END IF;
 INSERT INTO external_notices(source,publication,published,kind,run)
  VALUES(r.source,n->>'publication',r.day,n->>'kind',r.id);
 INSERT INTO external_lots(source,publication,lot,outcome,reason,cpv,country)
  VALUES(r.source,n->>'publication','',l->>'outcome',l->>'reason',l->>'cpv',l->>'country');
 UPDATE external_sync_runs SET imported=imported+1 WHERE id=r.id;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION external_import(uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION external_import(uuid,jsonb) TO wakaply_runtime;
