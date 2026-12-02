-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- 005_grants_and_profile_backfill.sql
-- Fixes PostgreSQL 403 "permission denied for table ..." by granting schema/table
-- privileges to authenticated/anon roles and backfilling profiles for any
-- auth.users created before triggers were installed.
-- ============================================================================

-- 1. Ensure schema usage and table/sequence/function privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_maintenance_status() TO anon, authenticated;

-- Ensure future tables/functions inherit privileges
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated;

-- 2. Backfill profiles for any existing auth.users without a profile row
INSERT INTO public.profiles (id, full_name, email, role, is_active)
SELECT
  u.id,
  COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)),
  COALESCE(u.email, ''),
  CASE
    WHEN ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
      AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin')
    THEN 'admin'
    ELSE 'staff'
  END,
  TRUE
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

-- If there are profiles but none is admin yet, promote the earliest created user
UPDATE public.profiles
SET role = 'admin'
WHERE id = (
  SELECT id FROM public.profiles ORDER BY created_at ASC LIMIT 1
)
AND NOT EXISTS (
  SELECT 1 FROM public.profiles WHERE role = 'admin'
);

-- 3. Self-healing RPC to ensure the signed-in user always has a profile row
CREATE OR REPLACE FUNCTION public.ensure_my_profile()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles;
  v_email TEXT;
  v_name TEXT;
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF FOUND THEN
    RETURN v_profile;
  END IF;

  SELECT email, COALESCE(NULLIF(raw_user_meta_data->>'full_name', ''), split_part(email, '@', 1))
  INTO v_email, v_name
  FROM auth.users
  WHERE id = v_uid;

  v_role := CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN 'admin' ELSE 'staff' END;

  INSERT INTO public.profiles (id, full_name, email, role, is_active)
  VALUES (v_uid, COALESCE(v_name, 'AWC User'), COALESCE(v_email, ''), v_role, TRUE)
  ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_my_profile() TO authenticated;
