CREATE SCHEMA wakaply;
REVOKE ALL ON SCHEMA wakaply FROM PUBLIC;
SET LOCAL search_path = wakaply, pg_catalog;
CREATE TYPE member_role AS ENUM ('owner','manager','contributor','viewer');
CREATE TYPE signal_status AS ENUM ('draft','pending_review','published','rejected','fulfilled','withdrawn');
CREATE TYPE visibility AS ENUM ('private','organization','public');
CREATE TABLE profiles (
 id uuid PRIMARY KEY, email text NOT NULL, display_name text NOT NULL DEFAULT '' CHECK(length(display_name)<=100),
 locale text NOT NULL DEFAULT 'en' CHECK(locale IN ('en','zh','es','fr','ar','he','de','ko','ja')),
 platform_admin boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE organizations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=600),created_by uuid NOT NULL REFERENCES profiles(id), created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE organization_members (organization_id uuid NOT NULL REFERENCES organizations(id), user_id uuid NOT NULL REFERENCES profiles(id), role member_role NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(organization_id,user_id));
CREATE INDEX org_members_user ON organization_members(user_id,organization_id);
CREATE TABLE invitations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL REFERENCES organizations(id), email text NOT NULL,
 role member_role NOT NULL CHECK(role<>'owner'),token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64), invited_by uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL DEFAULT (now()+interval '7 days'),
 accepted_at timestamptz,accepted_by uuid REFERENCES profiles(id), CHECK((accepted_at IS NULL)=(accepted_by IS NULL)));
CREATE INDEX invitations_org ON invitations(organization_id,expires_at);
CREATE TABLE data_sources (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE,kind text NOT NULL CHECK(kind IN ('direct','merchant','import')), created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO data_sources(code,kind) VALUES ('direct','direct'),('merchant','merchant'),('device_import','import');
CREATE TABLE demand_signals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contributor_id uuid NOT NULL REFERENCES profiles(id),organization_id uuid REFERENCES organizations(id),
 source_id uuid NOT NULL REFERENCES data_sources(id),client_key uuid NOT NULL,description text NOT NULL CHECK(length(description) BETWEEN 10 AND 600),
 kind text NOT NULL CHECK(kind IN ('product','item','service','problem')),category text NOT NULL CHECK(category IN ('food','mobility','home','work','other')),
 country text NOT NULL CHECK(country ~ '^[A-Z]{2}$'), location text NOT NULL CHECK(length(location) BETWEEN 1 AND 120),quantity numeric(15,4) CHECK(quantity>0),
 budget numeric(15,4) CHECK(budget>0),currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),budget_unit text NOT NULL CHECK(budget_unit IN ('total','unit','hour','day')),
 urgency text NOT NULL CHECK(urgency IN ('soon','month','flexible')),original_language text NOT NULL CHECK(original_language IN ('en','zh','es','fr','ar','he','de','ko','ja')),
 visibility visibility NOT NULL DEFAULT 'private',status signal_status NOT NULL DEFAULT 'draft',processing_consent boolean NOT NULL DEFAULT false,
 sharing_consent boolean NOT NULL DEFAULT false,published_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(contributor_id,client_key),UNIQUE(id,organization_id),CHECK((visibility='organization')=(organization_id IS NOT NULL)),
 CHECK(visibility<>'public' OR (processing_consent AND sharing_consent)),
 CHECK(status NOT IN ('pending_review','published') OR visibility='public'), CHECK((status='published')=(published_at IS NOT NULL)));
CREATE INDEX signals_public ON demand_signals(created_at DESC) WHERE visibility='public' AND status='published';
CREATE INDEX signals_contributor ON demand_signals(contributor_id,created_at DESC);
CREATE INDEX signals_org ON demand_signals(organization_id,created_at DESC);
CREATE TABLE missed_sales (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),signal_id uuid NOT NULL UNIQUE,organization_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),sale_date date NOT NULL,anonymized_analysis boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(signal_id,organization_id) REFERENCES demand_signals(id,organization_id));
CREATE INDEX missed_sales_org ON missed_sales(organization_id,sale_date DESC);
CREATE TABLE consent_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), signal_id uuid NOT NULL REFERENCES demand_signals(id), actor_id uuid NOT NULL REFERENCES profiles(id),
 purpose text NOT NULL CHECK(purpose IN ('processing','public_sharing','anonymized_analysis','device_import')),granted boolean NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX consent_signal ON consent_events(signal_id,created_at DESC);
CREATE TABLE moderation_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),signal_id uuid NOT NULL REFERENCES demand_signals(id),
 state text NOT NULL CHECK(state IN ('pending','approved','rejected','closed')),kind text NOT NULL DEFAULT 'submission' CHECK(kind IN ('submission','duplicate','suspicious')),
 reason text CHECK(length(reason)<=500),reviewer_id uuid REFERENCES profiles(id),created_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz);
CREATE UNIQUE INDEX one_open_case ON moderation_cases(signal_id,kind) WHERE state='pending';
CREATE INDEX moderation_state ON moderation_cases(state,created_at);
CREATE TABLE audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid REFERENCES profiles(id),event text NOT NULL,subject_id uuid,
 meta jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_recent ON audit_logs(created_at DESC);
CREATE TABLE saved_reports (user_id uuid NOT NULL REFERENCES profiles(id),report_key text NOT NULL CHECK(length(report_key) BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,report_key));
CREATE TABLE processing_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),signal_id uuid REFERENCES demand_signals(id),kind text NOT NULL CHECK(length(kind)<=80),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','succeeded','failed','cancelled')),created_at timestamptz NOT NULL DEFAULT now(),available_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX jobs_queue ON processing_jobs(available_at) WHERE state='queued';
CREATE TABLE rate_limits (bucket text PRIMARY KEY,started_at timestamptz NOT NULL,hits integer NOT NULL CHECK(hits>0));
CREATE FUNCTION actor() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('wakaply.actor',true),'')::uuid $$;
CREATE FUNCTION admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT coalesce(current_setting('wakaply.aal',true)='aal2',false) AND EXISTS(SELECT 1 FROM profiles WHERE id=actor() AND platform_admin) $$;
CREATE FUNCTION role_in(org uuid) RETURNS member_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 SELECT role FROM organization_members WHERE organization_id=org AND user_id=actor() $$;
CREATE FUNCTION can_write(org uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,wakaply,pg_temp AS $$ SELECT coalesce(role_in(org) IN ('owner','manager','contributor'),false) $$;
CREATE FUNCTION forbidden() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END $$;
CREATE FUNCTION record_audit(event_name text,subject uuid,details jsonb DEFAULT '{}') RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,wakaply,pg_temp AS $$
 INSERT INTO audit_logs(actor_id,event,subject_id,meta) VALUES(actor(),event_name,subject,details) $$;
CREATE FUNCTION immutable_log() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'append-only ledger'; END $$;
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION immutable_log();
CREATE TRIGGER immutable_consent BEFORE UPDATE OR DELETE OR TRUNCATE ON consent_events FOR EACH STATEMENT EXECUTE FUNCTION immutable_log();
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE demand_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE missed_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE moderation_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY profile_read ON profiles FOR SELECT USING(id=actor() OR admin());
CREATE POLICY organization_read ON organizations FOR SELECT USING(role_in(id) IS NOT NULL);
CREATE POLICY member_read ON organization_members FOR SELECT USING(role_in(organization_id) IS NOT NULL);
CREATE POLICY invitation_read ON invitations FOR SELECT USING(role_in(organization_id) IN ('owner','manager'));
CREATE POLICY signal_read ON demand_signals FOR SELECT USING(contributor_id=actor() OR role_in(organization_id) IS NOT NULL OR (admin() AND visibility='public'));
CREATE POLICY sale_read ON missed_sales FOR SELECT USING(role_in(organization_id) IS NOT NULL);
CREATE POLICY source_read ON data_sources FOR SELECT USING(true);
CREATE POLICY consent_read ON consent_events FOR SELECT USING(actor_id=actor());
CREATE POLICY moderation_read ON moderation_cases FOR SELECT USING(admin() OR EXISTS(SELECT 1 FROM demand_signals d WHERE d.id=signal_id AND d.contributor_id=actor()));
CREATE POLICY audit_read ON audit_logs FOR SELECT USING(admin());
CREATE POLICY saved_read ON saved_reports FOR SELECT USING(user_id=actor());
CREATE POLICY jobs_read ON processing_jobs FOR SELECT USING(admin());