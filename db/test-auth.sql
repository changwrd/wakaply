BEGIN;
DO $$ BEGIN IF current_database() NOT IN ('wakaply_dev','wakaply_test') THEN RAISE EXCEPTION 'Dedicated Wakaply test database required'; END IF; END $$;
CREATE SCHEMA IF NOT EXISTS wakaply_test_auth;
REVOKE ALL ON SCHEMA wakaply_test_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA wakaply_test_auth TO wakaply_runtime;
CREATE TABLE IF NOT EXISTS wakaply_test_auth.accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text UNIQUE NOT NULL,password_hash text NOT NULL,
 verified boolean NOT NULL DEFAULT false,version int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS wakaply_test_auth.tokens (digest text PRIMARY KEY,account_id uuid NOT NULL REFERENCES wakaply_test_auth.accounts(id),
 purpose text NOT NULL CHECK(purpose IN ('verify','reset')),expires_at timestamptz NOT NULL DEFAULT (now()+interval '15 minutes'));
REVOKE ALL ON ALL TABLES IN SCHEMA wakaply_test_auth FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON wakaply_test_auth.accounts TO wakaply_runtime;
GRANT SELECT,INSERT,DELETE ON wakaply_test_auth.tokens TO wakaply_runtime;
COMMIT;