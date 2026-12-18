SET LOCAL search_path=wakaply,pg_catalog;

CREATE TABLE ai_budget (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 committed_usd numeric(24,12) NOT NULL DEFAULT 0 CHECK(committed_usd>=0),
 halted boolean NOT NULL DEFAULT false
);
INSERT INTO ai_budget DEFAULT VALUES;
CREATE TABLE ai_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid REFERENCES organizations(id), sale_id uuid REFERENCES missed_sales(id), actor_id uuid REFERENCES profiles(id),
 model text NOT NULL, prompt_version text NOT NULL, category text NOT NULL,
 input_limit integer NOT NULL, output_limit integer NOT NULL,
 input_rate numeric(10,6) NOT NULL, output_rate numeric(10,6) NOT NULL,
 reserved_usd numeric(24,12) NOT NULL,
 input_tokens integer, output_tokens integer, estimated_usd numeric(24,12),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','succeeded','failed','unknown','over_limit')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
 CHECK((organization_id IS NULL)=(sale_id IS NULL)), CHECK((sale_id IS NULL)=(actor_id IS NULL))
);
CREATE INDEX ai_usage_lookup ON ai_usage(organization_id,sale_id,model,prompt_version,category,input_limit,output_limit,created_at DESC)
 WHERE state IN ('pending','succeeded');
ALTER TABLE ai_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_budget,ai_usage FROM PUBLIC,wakaply_runtime;

-- A closed projection: no descriptions, reasons, identifiers, locations or user text in its return value.
CREATE FUNCTION ai_category(p_org uuid,p_sale uuid) RETURNS text
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE value text;
BEGIN
 IF p_org IS NULL AND p_sale IS NULL AND actor() IS NULL THEN RETURN 'food'; END IF;
 IF p_org IS NULL OR p_sale IS NULL OR NOT coalesce(role_in(p_org) IN ('owner','manager'),false) THEN PERFORM forbidden(); END IF;
 SELECT d.category INTO value FROM missed_sales m JOIN demand_signals d ON d.id=m.signal_id AND d.organization_id=m.organization_id
 WHERE m.organization_id=p_org AND m.id=p_sale AND m.deleted_at IS NULL AND m.anonymized_analysis
 AND d.visibility='organization' AND d.processing_consent AND d.status NOT IN ('withdrawn','fulfilled','rejected');
 IF value IS NULL THEN PERFORM forbidden(); END IF;
 RETURN value;
END $$;

CREATE FUNCTION ai_reserve(p_org uuid,p_sale uuid,p_model text,p_version text,p_category text,
 p_input integer,p_output integer,p_in_rate numeric,p_out_rate numeric,p_cap numeric)
 RETURNS TABLE(outcome text,reservation uuid) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE balance ai_budget%ROWTYPE; previous text; ticket uuid; amount numeric;
BEGIN
 IF p_model IS NULL OR p_model !~ '^accounts/fireworks/models/[a-z0-9][a-z0-9-]{0,95}$'
 OR p_version IS DISTINCT FROM 'category-echo-v1' OR p_input IS NULL OR p_input NOT BETWEEN 128 AND 4096
 OR p_output IS NULL OR p_output NOT BETWEEN 16 AND 1024 OR p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25)
 OR p_in_rate IS NULL OR p_out_rate IS NULL OR NOT (p_in_rate BETWEEN 0.000001 AND 9999.999999 AND p_out_rate BETWEEN 0.000001 AND 9999.999999)
 OR p_in_rate<>round(p_in_rate,6) OR p_out_rate<>round(p_out_rate,6) THEN RAISE EXCEPTION 'Invalid AI limits' USING ERRCODE='22023'; END IF;
 amount:=(p_input*p_in_rate+p_output*p_out_rate)/1000000;
 -- Both reservation and settlement serialize on this row, not on an app-process lock.
 SELECT * INTO STRICT balance FROM ai_budget WHERE singleton FOR UPDATE;
 IF ai_category(p_org,p_sale) IS DISTINCT FROM p_category THEN PERFORM forbidden(); END IF;
 SELECT u.state INTO previous FROM ai_usage u WHERE u.organization_id IS NOT DISTINCT FROM p_org AND u.sale_id IS NOT DISTINCT FROM p_sale
 AND u.model=p_model AND u.prompt_version=p_version AND u.category=p_category AND u.input_limit=p_input AND u.output_limit=p_output
 AND (u.state='pending' OR (u.state='succeeded' AND u.finished_at>clock_timestamp()-interval '24 hours'))
 ORDER BY u.created_at DESC LIMIT 1;
 IF previous='succeeded' THEN RETURN QUERY SELECT 'cached'::text,NULL::uuid; RETURN; END IF;
 IF previous='pending' THEN RETURN QUERY SELECT 'busy'::text,NULL::uuid; RETURN; END IF;
 IF balance.halted OR balance.committed_usd+amount>p_cap THEN RETURN QUERY SELECT 'budget'::text,NULL::uuid; RETURN; END IF;
 UPDATE ai_budget SET committed_usd=committed_usd+amount WHERE singleton;
 INSERT INTO ai_usage(organization_id,sale_id,actor_id,model,prompt_version,category,input_limit,output_limit,input_rate,output_rate,reserved_usd)
 VALUES(p_org,p_sale,actor(),p_model,p_version,p_category,p_input,p_output,p_in_rate,p_out_rate,amount) RETURNING id INTO ticket;
 RETURN QUERY SELECT 'reserved'::text,ticket;
END $$;

CREATE FUNCTION ai_settle(p_id uuid,p_input integer,p_output integer,p_valid boolean) RETURNS void
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE entry ai_usage%ROWTYPE; actual numeric; over_limit boolean;
BEGIN
 PERFORM singleton FROM ai_budget WHERE singleton FOR UPDATE;
 SELECT * INTO entry FROM ai_usage WHERE id=p_id AND actor_id IS NOT DISTINCT FROM actor() AND state='pending' FOR UPDATE;
 IF NOT FOUND THEN PERFORM forbidden(); END IF;
 IF p_input IS NULL OR p_output IS NULL THEN
  -- Unknown billing is not free. Keep the full hold; do not cache the failure.
  UPDATE ai_usage SET state='unknown',finished_at=clock_timestamp() WHERE id=p_id;
  RETURN;
 END IF;
 IF p_input<=0 OR p_output<0 THEN RAISE EXCEPTION 'Invalid AI usage' USING ERRCODE='22023'; END IF;
 actual:=(p_input*entry.input_rate+p_output*entry.output_rate)/1000000;
 over_limit:=p_input>entry.input_limit OR p_output>entry.output_limit;
 UPDATE ai_budget SET committed_usd=committed_usd-entry.reserved_usd+actual,halted=halted OR over_limit WHERE singleton;
 UPDATE ai_usage SET input_tokens=p_input,output_tokens=p_output,estimated_usd=actual,finished_at=clock_timestamp(),
 state=CASE WHEN over_limit THEN 'over_limit' WHEN p_valid THEN 'succeeded' ELSE 'failed' END WHERE id=p_id;
END $$;
REVOKE ALL ON FUNCTION ai_category(uuid,uuid),ai_reserve(uuid,uuid,text,text,text,integer,integer,numeric,numeric,numeric),ai_settle(uuid,integer,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_category(uuid,uuid),ai_reserve(uuid,uuid,text,text,text,integer,integer,numeric,numeric,numeric),ai_settle(uuid,integer,integer,boolean) TO wakaply_runtime;
