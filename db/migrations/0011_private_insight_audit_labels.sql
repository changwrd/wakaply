SET LOCAL search_path=wakaply,pg_catalog;

-- Audit IDs stay in the immutable ledger. Only current organization display names are presented.
CREATE FUNCTION insight_actor_label(p_org uuid,p_actor uuid) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT nullif(btrim(pr.display_name),'') FROM profiles pr JOIN organization_members om ON om.user_id=pr.id
 WHERE pr.id=p_actor AND om.organization_id=p_org AND strpos(pr.display_name,'@')=0
$$;
REVOKE ALL ON FUNCTION insight_actor_label(uuid,uuid) FROM PUBLIC,wakaply_runtime;

CREATE OR REPLACE FUNCTION insight_overview(p_org uuid,p_view text,p_sale uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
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
      (SELECT r.at,jsonb_build_object('reviewer',insight_actor_label(p_org,r.reviewer),'self',r.reviewer=actor(),
       'previous',r.previous,'decision',r.decision,'at',r.at) AS data FROM insight_reviews r
       WHERE r.pair_id=v.id ORDER BY r.at DESC LIMIT 12) h),'[]')) ORDER BY v.created_at DESC,v.id) FROM visible v),'[]'),
  'runs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'status',CASE WHEN x.status='running' AND x.created_at<clock_timestamp()-interval '5 minutes' THEN 'interrupted' ELSE x.status END,
    'at',x.created_at,'finished',x.finished_at,'suggestions',(SELECT count(*) FROM valid_pairs v WHERE v.run_id=x.id)) ORDER BY x.created_at DESC)
    FROM (SELECT * FROM insight_runs WHERE org=p_org ORDER BY created_at DESC LIMIT 12) x),'[]')));
END $$;

CREATE OR REPLACE FUNCTION insight_dashboard(p_org uuid,p_view text,p_sale uuid,p_pair uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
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
    SELECT q.at,jsonb_build_object('reviewer',insight_actor_label(p_org,q.reviewer),'self',q.reviewer=actor(),
     'previous',q.previous,'decision',q.decision,'at',q.at) AS entry
    FROM insight_reviews q WHERE q.pair_id=v.id ORDER BY q.at DESC LIMIT 12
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
    'at',x.created_at,'finished',x.finished_at,'by',CASE WHEN r IN ('owner','manager') OR x.started_by=actor() THEN insight_actor_label(p_org,x.started_by) END,'bySelf',x.started_by=actor(),'byVisible',(r IN ('owner','manager') OR x.started_by=actor()),
    'considered',x.records_considered,'excluded',x.records_excluded,'outsideWindow',x.records_outside_window,
    'suggestions',c.exact+c.ai,'exact',c.exact,'ai',c.ai) ORDER BY x.created_at DESC,x.id) FROM (
     SELECT * FROM insight_runs WHERE org=p_org ORDER BY created_at DESC,id LIMIT 12
    ) x CROSS JOIN LATERAL (
     SELECT count(*) FILTER(WHERE p.method='exact') AS exact,count(*) FILTER(WHERE p.method='ai') AS ai
     FROM insight_pairs p WHERE p.run_id=x.id AND p.org=p_org AND p.verdict<>'distinct'
    ) c),'[]')));
END $$;
