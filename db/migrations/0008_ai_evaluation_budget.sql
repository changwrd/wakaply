SET LOCAL search_path=wakaply,pg_catalog;

-- Aggregate operator preflight only; no roles, IDs, records, prompts, or cache contents are returned.
CREATE FUNCTION ai_evaluation_budget(p_cap numeric)
 RETURNS TABLE(metered_usd text,held_usd text,committed_usd text,remaining_usd text,halted boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF actor() IS NOT NULL THEN PERFORM forbidden(); END IF;
 IF p_cap IS NULL OR NOT (p_cap>0 AND p_cap<=0.25) THEN RAISE EXCEPTION 'Invalid AI cap' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT totals.metered::text,totals.held::text,b.committed_usd::text,
  (CASE WHEN b.halted THEN 0 ELSE greatest(p_cap-b.committed_usd,0) END)::text,b.halted
 FROM ai_budget b CROSS JOIN (
  SELECT coalesce(sum(u.estimated_usd),0) AS metered,
   coalesce(sum(u.reserved_usd) FILTER (WHERE u.state IN ('pending','unknown')),0) AS held FROM ai_usage u
 ) totals WHERE b.singleton;
END $$;
REVOKE ALL ON FUNCTION ai_evaluation_budget(numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_evaluation_budget(numeric) TO wakaply_runtime;
