SET LOCAL search_path=wakaply,pg_catalog;
CREATE FUNCTION member_directory(org uuid) RETURNS TABLE(user_id uuid,display_name text,role member_role)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT m.user_id,p.display_name,m.role FROM organization_members m JOIN profiles p ON p.id=m.user_id
 WHERE m.organization_id=org AND role_in(org) IS NOT NULL ORDER BY m.created_at $$;
REVOKE ALL ON FUNCTION member_directory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION member_directory(uuid) TO wakaply_runtime;
CREATE FUNCTION audit_admin_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
BEGIN
 IF new.platform_admin IS DISTINCT FROM old.platform_admin THEN PERFORM record_audit('platform.role_changed',new.id,jsonb_build_object('administrator',new.platform_admin)); END IF;
 RETURN new;
END $$;
CREATE TRIGGER platform_role_audit AFTER UPDATE OF platform_admin ON profiles FOR EACH ROW EXECUTE FUNCTION audit_admin_role();
REVOKE ALL ON FUNCTION audit_admin_role() FROM PUBLIC;