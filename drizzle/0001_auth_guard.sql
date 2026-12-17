-- Custom migration (hand-written; drizzle-kit does not generate this).
-- 1. Allowlist guard: a Supabase "Before User Created" auth hook that rejects every email
--    except the one stored in private.app_config. Enable it in
--    Dashboard > Authentication > Hooks > Before User Created > Postgres function public.hook_allowlist_signup.
-- 2. Lock the anon role out of every table (RLS already denies it; this removes table grants too).

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.app_config (
  key text PRIMARY KEY,
  value text NOT NULL
);

-- Set the real value once: INSERT INTO private.app_config VALUES ('allowed_email', 'you@example.com')
--   ON CONFLICT (key) DO UPDATE SET value = excluded.value;
-- scripts/create-owner.ts does this for you from ALLOWED_EMAIL.

CREATE OR REPLACE FUNCTION public.hook_allowlist_signup(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  allowed text;
  incoming text;
BEGIN
  SELECT value INTO allowed FROM private.app_config WHERE key = 'allowed_email';
  incoming := lower(trim(event->'user'->>'email'));

  IF allowed IS NULL OR incoming IS NULL OR incoming <> lower(trim(allowed)) THEN
    RETURN jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups are closed.')
    );
  END IF;

  RETURN '{}'::jsonb;
END;
$$;

GRANT USAGE ON SCHEMA private TO supabase_auth_admin;
GRANT SELECT ON private.app_config TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.hook_allowlist_signup(jsonb) TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.hook_allowlist_signup(jsonb) FROM PUBLIC, anon, authenticated;

-- The anon key must never read app data.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
