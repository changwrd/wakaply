SET LOCAL search_path=wakaply,pg_catalog;

-- Existing histories have no snapshot counters. Leave those values NULL.
ALTER TABLE insight_runs ADD COLUMN records_considered integer CHECK(records_considered BETWEEN 0 AND 24),
 ADD COLUMN records_excluded integer CHECK(records_excluded>=0), ADD COLUMN records_outside_window integer CHECK(records_outside_window>=0);
CREATE INDEX insight_consent_history ON audit_logs(subject_id,created_at DESC,id DESC) WHERE event='insights.external_consent';

CREATE OR REPLACE FUNCTION insight_source(m missed_sales,d demand_signals) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT jsonb_build_object('id',m.id,'rev',m.insight_revision,'description',d.description,'reasonUnavailable',m.reason,'kind',d.kind,'category',d.category,
  'language',d.original_language,'country',d.country,'location',d.location,'date',m.sale_date,'quantity',d.quantity::text,
  'budget',d.budget::text,'currency',d.currency,'budgetUnit',d.budget_unit,'purpose',m.external_purpose,'feature',m.external_feature,
  'own',d.contributor_id=actor(),'anonymized',m.anonymized_analysis AND d.processing_consent,'consent',m.external_ai_at IS NOT NULL,
  'consentState',CASE WHEN m.external_ai_at IS NOT NULL THEN 'granted' WHEN (
   SELECT log.meta->>'granted' FROM audit_logs log WHERE log.subject_id=m.id AND log.event='insights.external_consent'
   AND log.meta->>'organization'=m.organization_id::text ORDER BY log.created_at DESC,log.id DESC LIMIT 1
  )='false' THEN 'revoked' ELSE 'notGranted' END) $$;

-- New callers snapshot selection and eligibility together, not from mutable counts after inference.
CREATE FUNCTION insight_capture(p_org uuid,p_run uuid) RETURNS SETOF jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 PERFORM insight_active_run(p_org,p_run);
 RETURN QUERY WITH active AS MATERIALIZED (
  SELECT m.id,m.sale_date,insight_eligible(m,d) AS eligible, m AS sale,d AS signal FROM missed_sales m
  JOIN demand_signals d ON d.id=m.signal_id WHERE m.organization_id=p_org AND m.deleted_at IS NULL AND d.status NOT IN ('withdrawn','fulfilled','rejected')
 ), selected AS MATERIALIZED (SELECT * FROM active WHERE eligible ORDER BY sale_date DESC,id LIMIT 24), stats AS (
  UPDATE insight_runs SET records_considered=(SELECT count(*) FROM selected),records_excluded=(SELECT count(*) FROM active WHERE NOT eligible),
    records_outside_window=(SELECT count(*) FROM active WHERE eligible)-(SELECT count(*) FROM selected)
  WHERE id=p_run AND records_considered IS NULL RETURNING id
 ) SELECT insight_source(s.sale,s.signal) FROM selected s CROSS JOIN stats ORDER BY s.sale_date DESC,s.id;
END $$;

CREATE FUNCTION insight_dashboard(p_org uuid,p_view text,p_sale uuid,p_pair uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE r member_role; base jsonb;
BEGIN
 r:=insight_role(p_org,false);
 base:=insight_overview(p_org,CASE p_view WHEN 'confirmed' THEN 'confirmed' WHEN 'dismissed' THEN 'dismissed' ELSE 'suggested' END,p_sale);
 RETURN base || (WITH valid AS MATERIALIZED (
  SELECT p.id,p.org,p.a,p.b,p.state,p.verdict,p.method,p.review_version,p.created_at,ma AS sa,mb AS sb,d AS da,e AS db
  FROM insight_pairs p JOIN missed_sales ma ON ma.id=p.a AND ma.organization_id=p_org AND ma.insight_revision=p.ar
  JOIN missed_sales mb ON mb.id=p.b AND mb.organization_id=p_org AND mb.insight_revision=p.br
  JOIN demand_signals d ON d.id=ma.signal_id JOIN demand_signals e ON e.id=mb.signal_id
  WHERE p.org=p_org AND p.verdict<>'distinct' AND insight_eligible(ma,d) AND insight_eligible(mb,e)
 ), findings AS (
  SELECT * FROM valid WHERE state='confirmed' ORDER BY created_at DESC,id LIMIT 12
 ), targeted AS (
  SELECT jsonb_build_object('id',v.id,'method',v.method,'verdict',v.verdict,'state',v.state,'version',v.review_version,
   'left',insight_source(v.sa,v.da),'right',insight_source(v.sb,v.db),'history',coalesce((SELECT jsonb_agg(h.entry ORDER BY h.at DESC) FROM (
    SELECT q.at,jsonb_build_object('reviewer',coalesce(nullif(pr.display_name,''),left(q.reviewer::text,8)),
     'previous',q.previous,'decision',q.decision,'at',q.at) AS entry
    FROM insight_reviews q JOIN profiles pr ON pr.id=q.reviewer WHERE q.pair_id=v.id ORDER BY q.at DESC LIMIT 12
   ) h),'[]')) AS data FROM valid v WHERE p_pair IS NOT NULL AND v.id=p_pair
 ) SELECT jsonb_build_object(
  'confirmed',(SELECT count(*) FROM valid WHERE state='confirmed'),'related',(SELECT count(*) FROM valid WHERE state='related'),
  'lastCompleted',(SELECT max(finished_at) FROM insight_runs WHERE org=p_org AND status='completed'),
  'target', (SELECT data FROM targeted),
  'findings',CASE WHEN p_view IN ('overview','confirmed') THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
   'id',f.id,'left',insight_source(f.sa,f.da),'right',insight_source(f.sb,f.db),
   'overlap',EXISTS(SELECT 1 FROM valid v WHERE v.state='confirmed' AND v.id<>f.id AND (v.a IN (f.a,f.b) OR v.b IN (f.a,f.b))),
   'alternatives',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.source,'pairId',x.pair_id,'description',x.description) ORDER BY x.source) FROM (
    SELECT DISTINCT ON (source) source,pair_id,description FROM (
     SELECT CASE WHEN v.a IN (f.a,f.b) THEN v.b ELSE v.a END AS source,v.id AS pair_id,
      CASE WHEN v.a IN (f.a,f.b) THEN (v.db).description ELSE (v.da).description END AS description
     FROM valid v WHERE v.state='related' AND ((v.a IN (f.a,f.b))<>(v.b IN (f.a,f.b)))
    ) related ORDER BY source,pair_id LIMIT 8
   ) x),'[]')) ORDER BY f.created_at DESC,f.id) FROM findings f),'[]') ELSE '[]'::jsonb END,
  'runs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'status',CASE WHEN x.status='running' AND x.created_at<clock_timestamp()-interval '5 minutes' THEN 'interrupted' ELSE x.status END,
    'at',x.created_at,'finished',x.finished_at,'by',CASE WHEN r IN ('owner','manager') OR x.started_by=actor() THEN coalesce(nullif(pr.display_name,''),left(x.started_by::text,8)) END,
    'considered',x.records_considered,'excluded',x.records_excluded,'outsideWindow',x.records_outside_window,
    'suggestions',c.exact+c.ai,'exact',c.exact,'ai',c.ai) ORDER BY x.created_at DESC,x.id) FROM (
     SELECT * FROM insight_runs WHERE org=p_org ORDER BY created_at DESC,id LIMIT 12
    ) x JOIN profiles pr ON pr.id=x.started_by CROSS JOIN LATERAL (
     SELECT count(*) FILTER(WHERE p.method='exact') AS exact,count(*) FILTER(WHERE p.method='ai') AS ai
     FROM insight_pairs p WHERE p.run_id=x.id AND p.org=p_org AND p.verdict<>'distinct'
    ) c),'[]')));
END $$;
REVOKE ALL ON FUNCTION insight_capture(uuid,uuid),insight_dashboard(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION insight_capture(uuid,uuid),insight_dashboard(uuid,text,uuid,uuid) TO wakaply_runtime;

-- Use wall time for new consent events, including multiple decisions in one transaction.
CREATE FUNCTION insight_consent_audit_clock() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN NEW.created_at:=clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER insight_consent_audit_time BEFORE INSERT ON audit_logs FOR EACH ROW
 WHEN (NEW.event='insights.external_consent') EXECUTE FUNCTION insight_consent_audit_clock();
REVOKE ALL ON FUNCTION insight_consent_audit_clock() FROM PUBLIC;
