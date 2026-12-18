SET LOCAL search_path=wakaply,pg_catalog;

-- Reuse the existing fictional ledger and shared cap. This column stores only a constrained decision, never prompts.
ALTER TABLE ai_usage ADD COLUMN match_result jsonb;

CREATE FUNCTION ai_reserve_match(p_model text,p_version text,p_digest text,
 p_input integer,p_output integer,p_in_rate numeric,p_out_rate numeric,p_cap numeric)
 RETURNS TABLE(outcome text,reservation uuid,cached jsonb)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
DECLARE balance ai_budget%ROWTYPE; previous ai_usage%ROWTYPE; ticket uuid; amount numeric;
BEGIN
 IF actor() IS NOT NULL THEN PERFORM forbidden(); END IF;
 IF p_model IS NULL OR p_model !~ '^accounts/fireworks/models/[a-z0-9][a-z0-9-]{0,95}$'
 OR p_version IS DISTINCT FROM 'semantic-fixture-v1' OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
 OR p_input IS NULL OR p_input NOT BETWEEN 128 AND 4096 OR p_output IS NULL OR p_output NOT BETWEEN 16 AND 1024
 OR p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25)
 OR p_in_rate IS NULL OR p_out_rate IS NULL OR NOT (p_in_rate BETWEEN 0.000001 AND 9999.999999 AND p_out_rate BETWEEN 0.000001 AND 9999.999999)
 OR p_in_rate<>round(p_in_rate,6) OR p_out_rate<>round(p_out_rate,6) THEN RAISE EXCEPTION 'Invalid AI limits' USING ERRCODE='22023'; END IF;
 amount:=(p_input*p_in_rate+p_output*p_out_rate)/1000000;
 SELECT * INTO STRICT balance FROM ai_budget WHERE singleton FOR UPDATE;
 SELECT * INTO previous FROM ai_usage u WHERE u.organization_id IS NULL AND u.sale_id IS NULL AND u.actor_id IS NULL
 AND u.model=p_model AND u.prompt_version=p_version AND u.category=p_digest AND u.input_limit=p_input AND u.output_limit=p_output
 AND (u.state='pending' OR (u.state='succeeded' AND u.match_result IS NOT NULL AND u.finished_at>clock_timestamp()-interval '24 hours'))
 ORDER BY u.created_at DESC LIMIT 1;
 IF previous.state='succeeded' THEN RETURN QUERY SELECT 'cached'::text,NULL::uuid,previous.match_result; RETURN; END IF;
 IF previous.state='pending' THEN RETURN QUERY SELECT 'busy'::text,NULL::uuid,NULL::jsonb; RETURN; END IF;
 IF balance.halted OR balance.committed_usd+amount>p_cap THEN RETURN QUERY SELECT 'budget'::text,NULL::uuid,NULL::jsonb; RETURN; END IF;
 UPDATE ai_budget SET committed_usd=committed_usd+amount WHERE singleton;
 INSERT INTO ai_usage(model,prompt_version,category,input_limit,output_limit,input_rate,output_rate,reserved_usd)
 VALUES(p_model,p_version,p_digest,p_input,p_output,p_in_rate,p_out_rate,amount) RETURNING id INTO ticket;
 RETURN QUERY SELECT 'reserved'::text,ticket,NULL::jsonb;
END $$;

CREATE FUNCTION ai_settle_match(p_id uuid,p_input integer,p_output integer,p_verdict text,p_reason text) RETURNS void
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF actor() IS NOT NULL THEN PERFORM forbidden(); END IF;
 PERFORM singleton FROM ai_budget WHERE singleton FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM ai_usage WHERE id=p_id AND prompt_version='semantic-fixture-v1' AND actor_id IS NULL
  AND organization_id IS NULL AND sale_id IS NULL AND state='pending') THEN PERFORM forbidden(); END IF;
 IF NOT ((p_verdict IS NULL AND p_reason IS NULL) OR coalesce(CASE p_verdict
  WHEN 'equivalent' THEN p_reason='same_requirements' WHEN 'related' THEN p_reason='alternative_not_interchangeable'
  WHEN 'distinct' THEN p_reason IN ('specification_conflict','negation_conflict','different_need')
  WHEN 'insufficient_evidence' THEN p_reason IN ('ambiguous_details','untrusted_instruction') ELSE false END,false)) THEN
  RAISE EXCEPTION 'Invalid match result' USING ERRCODE='22023'; END IF;
 PERFORM ai_settle(p_id,p_input,p_output,p_verdict IS NOT NULL);
 IF p_verdict IS NOT NULL THEN
  UPDATE ai_usage SET match_result=jsonb_build_object('verdict',p_verdict,'reason',p_reason) WHERE id=p_id AND state='succeeded';
 END IF;
END $$;
REVOKE ALL ON FUNCTION ai_reserve_match(text,text,text,integer,integer,numeric,numeric,numeric),ai_settle_match(uuid,integer,integer,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_reserve_match(text,text,text,integer,integer,numeric,numeric,numeric),ai_settle_match(uuid,integer,integer,text,text) TO wakaply_runtime;
