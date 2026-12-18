SET LOCAL search_path=wakaply,pg_catalog;

-- Reuse the administrative case queue and immutable consent/audit ledgers.
ALTER TABLE moderation_cases DROP CONSTRAINT moderation_cases_kind_check,
 ADD CONSTRAINT moderation_cases_kind_check CHECK(kind IN ('submission','duplicate','suspicious','aggregate')),
 DROP CONSTRAINT moderation_cases_state_check,
 ADD CONSTRAINT moderation_cases_state_check CHECK(state IN ('pending','approved','rejected','closed','requires_changes','withdrawn','suspended','superseded'));
ALTER TABLE consent_events DROP CONSTRAINT consent_events_purpose_check,
 ADD CONSTRAINT consent_events_purpose_check CHECK(purpose IN ('processing','public_sharing','anonymized_analysis','device_import','public_aggregation'));

CREATE TABLE evidence_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
 min_contributors integer NOT NULL DEFAULT 5 CHECK(min_contributors BETWEEN 5 AND 1000),
 min_geo integer NOT NULL DEFAULT 5 CHECK(min_geo BETWEEN 5 AND 1000),
 min_budget integer NOT NULL DEFAULT 5 CHECK(min_budget BETWEEN 5 AND 1000),
 submissions_per_window integer NOT NULL DEFAULT 3 CHECK(submissions_per_window BETWEEN 1 AND 10)
);
INSERT INTO evidence_policy DEFAULT VALUES;
CREATE TABLE evidence_topics (code text PRIMARY KEY, kind text NOT NULL, category text NOT NULL);
INSERT INTO evidence_topics VALUES ('food-storage','product','food'),('food-container','item','food'),('food-delivery','service','food'),
 ('transport-equipment','product','mobility'),('local-transport','service','mobility'),('home-repair','service','home'),
 ('household-supplies','item','home'),('work-equipment','product','work'),('skills-training','service','work'),('general-supplies','item','other');
CREATE TABLE evidence_countries(code text PRIMARY KEY CHECK(code ~ '^[A-Z]{2}$'));
-- Canonical country codes shared with the project's country directory. No arbitrary geography strings.
INSERT INTO evidence_countries SELECT unnest(string_to_array('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW',' '));
CREATE TABLE evidence_blocks (contributor_id uuid PRIMARY KEY REFERENCES profiles(id), at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE evidence_contributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES demand_signals(id),
 case_id uuid NOT NULL UNIQUE REFERENCES moderation_cases(id), contributor_id uuid NOT NULL REFERENCES profiles(id),
 topic text NOT NULL REFERENCES evidence_topics(code), country text NOT NULL REFERENCES evidence_countries(code),
 period date NOT NULL, language text NOT NULL, quantity numeric(15,4), quantity_unit text,
 budget numeric(15,4), currency text NOT NULL, basis text NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL, revoked_at timestamptz,
 CHECK(quantity IS NULL OR quantity>0), CHECK(budget IS NULL OR budget>0), CHECK(currency ~ '^[A-Z]{3}$'),
 CHECK(basis IN ('total','unit','hour','day'))
);
CREATE INDEX evidence_source_review ON evidence_contributions(source_id,granted_at DESC,id);
CREATE INDEX evidence_person_period ON evidence_contributions(contributor_id,period,granted_at);
CREATE INDEX evidence_bucket ON evidence_contributions(period,country,topic);
CREATE TABLE evidence_findings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 topic text NOT NULL REFERENCES evidence_topics(code), country text NOT NULL REFERENCES evidence_countries(code), period date NOT NULL,
 state text NOT NULL DEFAULT 'published' CHECK(state IN ('published','suspended')), calculation text NOT NULL DEFAULT 'exact-country-quarter-v1',
 payload jsonb NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(topic,country,period)
);
CREATE TABLE evidence_finding_members (
 finding_id uuid NOT NULL REFERENCES evidence_findings(id), contribution_id uuid NOT NULL REFERENCES evidence_contributions(id),
 contributor_id uuid NOT NULL REFERENCES profiles(id), period date NOT NULL,
 PRIMARY KEY(finding_id,contribution_id), UNIQUE(contributor_id,period)
);
ALTER TABLE evidence_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_finding_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON evidence_policy,evidence_topics,evidence_countries,evidence_blocks,evidence_contributions,evidence_findings,evidence_finding_members FROM PUBLIC,wakaply_runtime;

CREATE FUNCTION evidence_sensitive(v text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT has_contact(coalesce(v,'')) OR normalize(coalesce(v,''),NFKC) ~* '(@|https?[:/]|[+-]?[0-9]{1,3}[.,][0-9]{4,}[[:space:]]*[,;][[:space:]]*[+-]?[0-9]{1,3}[.,][0-9]{4,}|[0-9]{1,6}[[:space:]]+[^[:space:]]+([[:space:]]+[^[:space:]]+){0,2}[[:space:]]+(street|avenue|road|lane|rue|calle|strasse|street[.]|ave[.]|rd[.])\y)' $$;
CREATE FUNCTION evidence_reason(d demand_signals) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT CASE
  WHEN d.id IS NULL OR d.organization_id IS NOT NULL OR d.visibility<>'private' OR d.status<>'draft'
   OR NOT EXISTS(SELECT 1 FROM data_sources s WHERE s.id=d.source_id AND s.code='direct')
   OR EXISTS(SELECT 1 FROM missed_sales m WHERE m.signal_id=d.id) THEN 'scope'
  WHEN NOT d.processing_consent THEN 'internal'
  WHEN EXISTS(SELECT 1 FROM evidence_blocks x WHERE x.contributor_id=d.contributor_id) THEN 'blocked'
  WHEN NOT EXISTS(SELECT 1 FROM evidence_countries c WHERE c.code=d.country) THEN 'geography'
  WHEN evidence_sensitive(d.description) OR evidence_sensitive(d.location) THEN 'privacy'
  WHEN NOT EXISTS(SELECT 1 FROM evidence_topics t WHERE t.kind=d.kind AND t.category=d.category) THEN 'classification'
  ELSE 'eligible' END $$;
CREATE FUNCTION evidence_period(t timestamptz) RETURNS date LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT date_trunc('quarter',t AT TIME ZONE 'UTC')::date $$;

CREATE FUNCTION evidence_submit(p_source uuid,p_topic text,p_opt_in boolean) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE d demand_signals; existing uuid; cid uuid; revision uuid; epoch date;
BEGIN
 IF actor() IS NULL OR p_opt_in IS DISTINCT FROM true THEN PERFORM forbidden(); END IF;
 -- The same lock order is used for contributor blocking and consent acquisition.
 PERFORM id FROM profiles WHERE id=actor() FOR UPDATE;
 SELECT * INTO d FROM demand_signals WHERE id=p_source AND contributor_id=actor() FOR UPDATE;
 IF evidence_reason(d) IS DISTINCT FROM 'eligible' THEN PERFORM forbidden(); END IF;
 IF NOT EXISTS(SELECT 1 FROM evidence_topics WHERE code=p_topic AND kind=d.kind AND category=d.category) THEN PERFORM forbidden(); END IF;
 SELECT e.id INTO existing FROM evidence_contributions e JOIN moderation_cases m ON m.id=e.case_id
  WHERE e.source_id=p_source AND e.topic=p_topic AND e.revoked_at IS NULL AND e.expires_at>statement_timestamp() AND m.state IN ('pending','approved');
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 IF EXISTS(SELECT 1 FROM evidence_contributions e JOIN moderation_cases m ON m.id=e.case_id WHERE e.source_id=p_source AND
  e.revoked_at IS NULL AND e.expires_at>statement_timestamp() AND m.state IN ('pending','approved','suspended')) THEN PERFORM forbidden(); END IF;
 epoch:=evidence_period(d.created_at);
 IF (SELECT count(*) FROM evidence_contributions e WHERE e.contributor_id=actor() AND e.period=epoch)>=
  (SELECT submissions_per_window FROM evidence_policy WHERE singleton) OR NOT hit_rate('evidence:'||actor()::text,4,300)
  THEN RAISE EXCEPTION 'evidence contribution limit' USING ERRCODE='22023'; END IF;
 UPDATE moderation_cases SET state='superseded',resolved_at=clock_timestamp() WHERE signal_id=p_source AND kind='aggregate' AND state='requires_changes';
 INSERT INTO moderation_cases(signal_id,state,kind) VALUES(p_source,'pending','aggregate') RETURNING id INTO cid;
 INSERT INTO evidence_contributions(source_id,case_id,contributor_id,topic,country,period,language,quantity,budget,currency,basis,expires_at)
  VALUES(p_source,cid,actor(),p_topic,d.country,epoch,d.original_language,d.quantity,d.budget,d.currency,d.budget_unit,clock_timestamp()+interval '400 days') RETURNING id INTO revision;
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(p_source,actor(),'public_aggregation',true);
 PERFORM record_audit('evidence.submitted',revision,jsonb_build_object('case',cid));
 RETURN revision;
END $$;
CREATE FUNCTION evidence_withdraw(p_source uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE e evidence_contributions;
BEGIN
 PERFORM id FROM demand_signals WHERE id=p_source AND contributor_id=actor() FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 FOR e IN UPDATE evidence_contributions SET revoked_at=clock_timestamp() WHERE source_id=p_source AND revoked_at IS NULL RETURNING * LOOP
  UPDATE moderation_cases SET state='withdrawn',resolved_at=clock_timestamp() WHERE id=e.case_id AND state IN ('approved','pending','requires_changes','suspended');
  PERFORM record_audit('evidence.withdrawn',e.id,'{}');
 END LOOP;
 INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(p_source,actor(),'public_aggregation',false);
END $$;

CREATE FUNCTION evidence_invalidate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE e evidence_contributions; next_state text;
BEGIN
 IF (NEW.description,NEW.kind,NEW.category,NEW.country,NEW.location,NEW.quantity,NEW.budget,NEW.currency,NEW.budget_unit,NEW.original_language,
  NEW.visibility,NEW.status,NEW.processing_consent,NEW.source_id,NEW.organization_id,NEW.contributor_id,NEW.created_at,NEW.urgency)
 IS NOT DISTINCT FROM (OLD.description,OLD.kind,OLD.category,OLD.country,OLD.location,OLD.quantity,OLD.budget,OLD.currency,OLD.budget_unit,OLD.original_language,
  OLD.visibility,OLD.status,OLD.processing_consent,OLD.source_id,OLD.organization_id,OLD.contributor_id,OLD.created_at,OLD.urgency) THEN RETURN NEW; END IF;
 next_state:=CASE WHEN NEW.status IN ('withdrawn','fulfilled','rejected') THEN 'withdrawn' ELSE 'superseded' END;
 FOR e IN UPDATE evidence_contributions SET revoked_at=clock_timestamp() WHERE source_id=OLD.id AND revoked_at IS NULL RETURNING * LOOP
  UPDATE moderation_cases SET state=next_state,resolved_at=clock_timestamp() WHERE id=e.case_id AND state IN ('approved','pending','requires_changes','suspended');
  INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(OLD.id,OLD.contributor_id,'public_aggregation',false);
  PERFORM record_audit('evidence.invalidated',e.id,jsonb_build_object('state',next_state));
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER evidence_source_changed AFTER UPDATE ON demand_signals FOR EACH ROW EXECUTE FUNCTION evidence_invalidate();

CREATE FUNCTION evidence_review(p_case uuid,p_state text,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE e evidence_contributions; d demand_signals; old_state text;
BEGIN
 IF NOT admin() OR p_state IS NULL OR p_state NOT IN ('approved','rejected','requires_changes','suspended') OR p_reason IS NULL OR
 p_reason NOT IN ('verified','privacy','duplicate','classification','incomplete','policy') OR (p_state='approved')<>(p_reason='verified') THEN PERFORM forbidden(); END IF;
 SELECT * INTO e FROM evidence_contributions WHERE case_id=p_case;
 IF NOT FOUND OR e.contributor_id=actor() THEN PERFORM forbidden(); END IF;
 SELECT * INTO d FROM demand_signals WHERE id=e.source_id FOR UPDATE;
 SELECT * INTO STRICT e FROM evidence_contributions WHERE case_id=p_case FOR UPDATE;
 SELECT state INTO old_state FROM moderation_cases WHERE id=p_case AND kind='aggregate' FOR UPDATE;
 IF e.revoked_at IS NOT NULL OR old_state IS NULL OR (p_state='suspended' AND old_state<>'approved')
  OR (p_state<>'suspended' AND old_state<>'pending') OR (p_state='approved' AND (e.expires_at<=statement_timestamp() OR evidence_reason(d)<>'eligible')) THEN PERFORM forbidden(); END IF;
 UPDATE moderation_cases SET state=p_state,reason=p_reason,reviewer_id=actor(),resolved_at=clock_timestamp() WHERE id=p_case;
 PERFORM record_audit('evidence.reviewed',e.id,jsonb_build_object('from',old_state,'to',p_state,'reason',p_reason));
END $$;

CREATE FUNCTION evidence_live(e evidence_contributions) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT e.revoked_at IS NULL AND e.expires_at>statement_timestamp() AND EXISTS(
  SELECT 1 FROM demand_signals d JOIN moderation_cases m ON m.id=e.case_id AND m.signal_id=d.id
  WHERE d.id=e.source_id AND d.contributor_id=e.contributor_id AND m.kind='aggregate' AND m.state='approved' AND evidence_reason(d)='eligible') $$;
CREATE FUNCTION evidence_candidates() RETURNS SETOF evidence_contributions LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT DISTINCT ON (e.period,e.contributor_id) e.* FROM evidence_contributions e
 WHERE evidence_live(e) AND NOT EXISTS(SELECT 1 FROM evidence_finding_members f WHERE f.period=e.period AND f.contributor_id=e.contributor_id)
 ORDER BY e.period,e.contributor_id,e.granted_at,e.id $$;

-- Exact decimal median including even-sized samples. No float-based percentile functions.
CREATE FUNCTION evidence_median(a numeric[]) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN cardinality(a)>0 THEN (a[(cardinality(a)+1)/2]+a[(cardinality(a)+2)/2])/2 END $$;
CREATE FUNCTION evidence_stats(ids uuid[]) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 WITH grouped_budget AS (
  SELECT currency,basis,count(*) AS n,evidence_median(array_agg(budget ORDER BY budget)) AS median
  FROM evidence_contributions WHERE id=ANY(ids) AND budget IS NOT NULL GROUP BY currency,basis
 ), grouped_quantity AS (
  SELECT quantity_unit AS unit,count(*) AS n,sum(quantity) AS quantity FROM evidence_contributions
  WHERE id=ANY(ids) AND quantity IS NOT NULL GROUP BY quantity_unit
 ) SELECT jsonb_build_object('budgets',coalesce((SELECT jsonb_agg(jsonb_build_object('currency',currency,'basis',basis,'observations',n,'median',median::text)
  ORDER BY currency,basis) FROM grouped_budget),'[]'), 'quantities',coalesce((SELECT jsonb_agg(jsonb_build_object('unit',unit,'observations',n,
  'total',CASE WHEN unit IS NOT NULL THEN quantity::text END)) FROM grouped_quantity),'[]'),
  'missingBudget',(SELECT count(*) FROM evidence_contributions WHERE id=ANY(ids) AND budget IS NULL),
  'languages',(SELECT jsonb_agg(DISTINCT language ORDER BY language) FROM evidence_contributions WHERE id=ANY(ids))) $$;

CREATE FUNCTION evidence_publish(p_topic text,p_country text,p_period date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE config evidence_policy; members uuid[]; support integer; fid uuid; pid uuid; typical jsonb;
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
 -- No individual extremes, exact small-cell counts, overlapping drill-downs, missing-coverage counts or other budget cells.
 SELECT jsonb_build_object('currency',g.currency,'basis',g.basis,'bandLow',floor(g.median/100)*100,'bandHigh',floor(g.median/100)*100+100)
 INTO typical FROM (
  SELECT currency,basis,count(*) AS n,evidence_median(array_agg(budget ORDER BY budget)) AS median FROM evidence_contributions
  WHERE id=ANY(members) AND budget BETWEEN 1 AND 1000000 GROUP BY currency,basis HAVING count(*)>=config.min_budget
 ) g ORDER BY g.n DESC,g.currency,g.basis LIMIT 1;
 INSERT INTO evidence_findings(topic,country,period,payload) VALUES(p_topic,p_country,p_period,
  jsonb_build_object('topic',p_topic,'country',p_country,'windowStart',p_period,'windowEnd',(p_period+interval '3 months')::date,
   'coverage',CASE WHEN support<10 THEN '5-9' WHEN support<20 THEN '10-19' ELSE '20+' END,
   'budget',typical,'reviewedOn',(statement_timestamp() AT TIME ZONE 'UTC')::date,'source','first_party','calculation','exact-country-quarter-v1'))
 RETURNING id,public_id INTO fid,pid;
 INSERT INTO evidence_finding_members(finding_id,contribution_id,contributor_id,period)
 SELECT fid,e.id,e.contributor_id,e.period FROM evidence_contributions e WHERE e.id=ANY(members);
 PERFORM record_audit('evidence.published',fid,'{}');
 RETURN pid;
END $$;
CREATE FUNCTION evidence_suspend_finding(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 UPDATE evidence_findings SET state='suspended' WHERE id=p_id AND state='published';
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 PERFORM record_audit('evidence.publication_suspended',p_id,'{}');
END $$;
CREATE FUNCTION evidence_restrict(p_case uuid,p_block boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE target uuid; entry evidence_contributions;
BEGIN
 IF NOT admin() OR p_block IS NULL THEN PERFORM forbidden(); END IF;
 SELECT contributor_id INTO target FROM evidence_contributions WHERE case_id=p_case;
 IF target IS NULL OR target=actor() THEN PERFORM forbidden(); END IF;
 PERFORM id FROM profiles WHERE id=target FOR UPDATE;
 IF p_block THEN
  INSERT INTO evidence_blocks(contributor_id) VALUES(target) ON CONFLICT DO NOTHING;
  FOR entry IN UPDATE evidence_contributions SET revoked_at=clock_timestamp() WHERE contributor_id=target AND revoked_at IS NULL RETURNING * LOOP
   UPDATE moderation_cases SET state='suspended',reason='policy',reviewer_id=actor(),resolved_at=clock_timestamp()
    WHERE id=entry.case_id AND state IN ('pending','approved','requires_changes');
   INSERT INTO consent_events(signal_id,actor_id,purpose,granted) VALUES(entry.source_id,entry.contributor_id,'public_aggregation',false);
   PERFORM record_audit('evidence.invalidated',entry.id,jsonb_build_object('reason','policy'));
  END LOOP;
 ELSE DELETE FROM evidence_blocks WHERE contributor_id=target;
 END IF;
 PERFORM record_audit('evidence.contributor_policy',p_case,jsonb_build_object('blocked',p_block));
END $$;

CREATE FUNCTION evidence_visible(f evidence_findings) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT f.state='published' AND EXISTS(SELECT 1 FROM evidence_policy p WHERE p.singleton AND p.enabled AND
  (SELECT count(*) FROM evidence_finding_members x WHERE x.finding_id=f.id)>=greatest(p.min_contributors,p.min_geo)
  AND NOT EXISTS(SELECT 1 FROM evidence_finding_members x JOIN evidence_contributions e ON e.id=x.contribution_id
   WHERE x.finding_id=f.id AND NOT evidence_live(e))) $$;
CREATE FUNCTION evidence_public() RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 -- Explicit response field list: never publish arbitrary content appended to the snapshot.
 SELECT jsonb_build_object('id',f.public_id,'topic',f.topic,'country',f.country,'windowStart',f.period,
  'windowEnd',(f.period+interval '3 months')::date,'coverage',f.payload->>'coverage','reviewedOn',(f.reviewed_at AT TIME ZONE 'UTC')::date,
  'source','first_party','calculation',f.calculation,'limitation','stated_requests_not_transactions',
  'budget',CASE WHEN (SELECT min_budget FROM evidence_policy WHERE singleton)<=(SELECT count(*) FROM evidence_finding_members m
    JOIN evidence_contributions e ON e.id=m.contribution_id WHERE m.finding_id=f.id AND e.budget BETWEEN 1 AND 1000000
      AND e.currency=f.payload->'budget'->>'currency' AND e.basis=f.payload->'budget'->>'basis')
   AND jsonb_typeof(f.payload->'budget')='object' THEN jsonb_build_object('currency',f.payload->'budget'->>'currency','basis',f.payload->'budget'->>'basis',
   'bandLow',f.payload->'budget'->'bandLow','bandHigh',f.payload->'budget'->'bandHigh') END)
 FROM evidence_findings f WHERE evidence_visible(f) ORDER BY f.period DESC,f.public_id LIMIT 100 $$;

CREATE FUNCTION evidence_owner(p_source uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE d demand_signals;
BEGIN
 SELECT * INTO d FROM demand_signals WHERE id=p_source AND contributor_id=actor();
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 RETURN jsonb_build_object('eligibility',evidence_reason(d),'country',CASE WHEN EXISTS(SELECT 1 FROM evidence_countries WHERE code=d.country) THEN d.country END,
 'topics',coalesce((SELECT jsonb_agg(code ORDER BY code) FROM evidence_topics WHERE kind=d.kind AND category=d.category),'[]'),
 'history',coalesce((SELECT jsonb_agg(jsonb_build_object('topic',r.topic,'state',r.state,'reason',r.reason,'at',r.granted_at) ORDER BY r.granted_at DESC) FROM (
  SELECT e.topic,CASE WHEN e.expires_at<=statement_timestamp() AND m.state IN ('pending','approved') THEN 'expired' ELSE m.state END AS state,m.reason,e.granted_at
   FROM evidence_contributions e JOIN moderation_cases m ON m.id=e.case_id WHERE e.source_id=p_source ORDER BY e.granted_at DESC LIMIT 12) r),'[]'));
END $$;
CREATE FUNCTION evidence_admin(p_status text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF NOT admin() THEN PERFORM forbidden(); END IF;
 RETURN (WITH grouped AS (
  SELECT e.topic,e.country,e.period,count(*) AS n,array_agg(e.id) AS ids FROM evidence_candidates() e GROUP BY e.topic,e.country,e.period
 ), queue AS (
  SELECT e.*,m.state,m.reason,status.reason_now FROM evidence_contributions e JOIN moderation_cases m ON m.id=e.case_id
  JOIN demand_signals d ON d.id=e.source_id CROSS JOIN LATERAL(SELECT CASE WHEN e.revoked_at IS NOT NULL THEN 'withdrawn'
   WHEN e.expires_at<=statement_timestamp() THEN 'expired' ELSE evidence_reason(d) END AS reason_now) status
  WHERE p_status='all' OR m.state=p_status ORDER BY e.granted_at DESC,e.id LIMIT 50
 ) SELECT jsonb_build_object('enabled',(SELECT enabled FROM evidence_policy WHERE singleton),
  'queue',coalesce((SELECT jsonb_agg(jsonb_build_object('caseId',q.case_id,'revision',q.id,'topic',q.topic,'country',q.country,'period',q.period,
   'state',q.state,'reason',q.reason,'eligibility',q.reason_now,'budgetPresent',q.budget IS NOT NULL,'quantityPresent',q.quantity IS NOT NULL,
   'history',coalesce((SELECT jsonb_agg(jsonb_build_object('revision',h.id,'topic',h.topic,'state',h.state,'reason',h.reason,'at',h.granted_at) ORDER BY h.granted_at DESC,h.id)
    FROM (SELECT e.id,e.topic,e.granted_at,c.state,c.reason FROM evidence_contributions e JOIN moderation_cases c ON c.id=e.case_id
     WHERE e.source_id=q.source_id AND e.id<>q.id ORDER BY e.granted_at DESC,e.id LIMIT 5) h),'[]'),
   'self',q.contributor_id=actor(),'blocked',EXISTS(SELECT 1 FROM evidence_blocks b WHERE b.contributor_id=q.contributor_id)) ORDER BY q.granted_at DESC) FROM queue q),'[]'),
  'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('topic',g.topic,'country',g.country,'period',g.period,'records',g.n,'contributors',g.n,
   'ready',g.n>=greatest(p.min_contributors,p.min_geo) AND (g.period+interval '3 months')::date<=(statement_timestamp() AT TIME ZONE 'UTC')::date
     AND NOT EXISTS(SELECT 1 FROM evidence_findings f WHERE f.topic=g.topic AND f.country=g.country AND f.period=g.period),
   'statistics',evidence_stats(g.ids))) FROM (SELECT * FROM grouped ORDER BY period DESC,topic,country LIMIT 50) g CROSS JOIN evidence_policy p),'[]'),
  'published',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'topic',f.topic,'country',f.country,'period',f.period,'state',f.state,'visible',evidence_visible(f)) ORDER BY f.reviewed_at DESC)
   FROM (SELECT * FROM evidence_findings ORDER BY reviewed_at DESC LIMIT 50) f),'[]'),
  'audit',coalesce((SELECT jsonb_agg(jsonb_build_object('event',a.event,'at',a.created_at,'reason',a.meta->>'reason','state',coalesce(a.meta->>'to',a.meta->>'state')) ORDER BY a.created_at DESC,a.id DESC)
   FROM (SELECT * FROM audit_logs WHERE event LIKE 'evidence.%' ORDER BY created_at DESC,id DESC LIMIT 30) a),'[]')));
END $$;

REVOKE ALL ON FUNCTION evidence_sensitive(text),evidence_reason(demand_signals),evidence_period(timestamptz),evidence_invalidate(),
 evidence_live(evidence_contributions),evidence_candidates(),evidence_median(numeric[]),evidence_stats(uuid[]),evidence_visible(evidence_findings),
 evidence_submit(uuid,text,boolean),evidence_withdraw(uuid),evidence_review(uuid,text,text),evidence_publish(text,text,date),
 evidence_suspend_finding(uuid),evidence_restrict(uuid,boolean),evidence_public(),evidence_owner(uuid),evidence_admin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION evidence_submit(uuid,text,boolean),evidence_withdraw(uuid),evidence_review(uuid,text,text),evidence_publish(text,text,date),
 evidence_suspend_finding(uuid),evidence_restrict(uuid,boolean),evidence_public(),evidence_owner(uuid),evidence_admin(text) TO wakaply_runtime;
