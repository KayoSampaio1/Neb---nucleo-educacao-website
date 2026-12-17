-- Expected ownership: a dedicated migration owner applies this file.
-- neb_backend is the runtime role and must not own the table or execute DDL.
-- FORCE ROW LEVEL SECURITY keeps policies active even for the table owner.

DO $$
DECLARE
  column_count integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neb_backend') THEN
    RAISE EXCEPTION 'Required database role neb_backend does not exist';
  END IF;

  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'Required table public.users does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'id'
      AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Required column public.users.id must have type uuid';
  END IF;

  IF to_regclass('public.auth_sessions') IS NULL THEN
    CREATE TABLE public.auth_sessions (
      jti text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      issued_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz NULL,
      CONSTRAINT auth_sessions_expiry_after_issue CHECK (expires_at > issued_at)
    );
  ELSE
    SELECT count(*) INTO column_count
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'auth_sessions';

    IF column_count <> 5 THEN
      RAISE EXCEPTION 'public.auth_sessions has an incompatible column count';
    END IF;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('jti', 'text', 'NO'),
      ('user_id', 'uuid', 'NO'),
      ('issued_at', 'timestamp with time zone', 'NO'),
      ('expires_at', 'timestamp with time zone', 'NO'),
      ('revoked_at', 'timestamp with time zone', 'YES')
    ) AS expected(column_name, data_type, is_nullable)
    LEFT JOIN information_schema.columns actual
      ON actual.table_schema = 'public'
     AND actual.table_name = 'auth_sessions'
     AND actual.column_name = expected.column_name
    WHERE actual.column_name IS NULL
       OR actual.data_type <> expected.data_type
       OR actual.is_nullable <> expected.is_nullable
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions has incompatible columns or nullability';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auth_sessions'
      AND column_name = 'jti'
      AND column_default IS NOT NULL
  ) OR EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auth_sessions'
      AND column_name IN ('user_id', 'expires_at', 'revoked_at')
      AND column_default IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auth_sessions'
      AND column_name = 'issued_at'
      AND column_default LIKE '%now()%'
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions has incompatible column defaults';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_constraint
    WHERE conrelid = 'public.auth_sessions'::regclass AND contype = 'p'
  ) <> 1 OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.auth_sessions'::regclass
      AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (jti)'
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions must have PRIMARY KEY (jti)';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.auth_sessions'::regclass
      AND confrelid = 'public.users'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) = 'FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE'
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions.user_id must reference public.users(id) ON DELETE CASCADE';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.auth_sessions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%expires_at > issued_at%'
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions must validate expires_at after issued_at';
  END IF;
END
$$;

DO $$
DECLARE
  index_definition text;
  index_predicate text;
BEGIN
  IF to_regclass('public.auth_sessions_user_active_idx') IS NULL THEN
    CREATE INDEX auth_sessions_user_active_idx
      ON public.auth_sessions (user_id, expires_at)
      WHERE revoked_at IS NULL;
  ELSE
    SELECT pg_get_indexdef(i.indexrelid), pg_get_expr(i.indpred, i.indrelid)
      INTO index_definition, index_predicate
    FROM pg_index i
    WHERE i.indexrelid = 'public.auth_sessions_user_active_idx'::regclass;

    IF index_definition IS NULL
       OR index_definition NOT LIKE '%(user_id, expires_at)%'
       OR index_predicate IS DISTINCT FROM '(revoked_at IS NULL)' THEN
      RAISE EXCEPTION 'auth_sessions_user_active_idx has an incompatible definition';
    END IF;
  END IF;
END
$$;

ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_sessions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.auth_sessions FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO neb_backend;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auth_sessions TO neb_backend;

DO $$
DECLARE
  policy_record record;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'auth_sessions'
      AND policyname NOT IN (
        'neb_backend_auth_sessions_select',
        'neb_backend_auth_sessions_insert',
        'neb_backend_auth_sessions_update'
      )
  ) THEN
    RAISE EXCEPTION 'public.auth_sessions contains an unexpected RLS policy';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_select') THEN
    CREATE POLICY neb_backend_auth_sessions_select ON public.auth_sessions FOR SELECT TO neb_backend USING (true);
  ELSE
    SELECT * INTO policy_record FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_select';
    IF policy_record.cmd <> 'SELECT' OR policy_record.roles::text <> '{neb_backend}' OR policy_record.qual <> 'true' OR policy_record.with_check IS NOT NULL THEN
      RAISE EXCEPTION 'neb_backend_auth_sessions_select has an incompatible definition';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_insert') THEN
    CREATE POLICY neb_backend_auth_sessions_insert ON public.auth_sessions FOR INSERT TO neb_backend WITH CHECK (true);
  ELSE
    SELECT * INTO policy_record FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_insert';
    IF policy_record.cmd <> 'INSERT' OR policy_record.roles::text <> '{neb_backend}' OR policy_record.qual IS NOT NULL OR policy_record.with_check <> 'true' THEN
      RAISE EXCEPTION 'neb_backend_auth_sessions_insert has an incompatible definition';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_update') THEN
    CREATE POLICY neb_backend_auth_sessions_update ON public.auth_sessions FOR UPDATE TO neb_backend USING (true) WITH CHECK (true);
  ELSE
    SELECT * INTO policy_record FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions' AND policyname = 'neb_backend_auth_sessions_update';
    IF policy_record.cmd <> 'UPDATE' OR policy_record.roles::text <> '{neb_backend}' OR policy_record.qual <> 'true' OR policy_record.with_check <> 'true' THEN
      RAISE EXCEPTION 'neb_backend_auth_sessions_update has an incompatible definition';
    END IF;
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'auth_sessions') <> 3 THEN
    RAISE EXCEPTION 'public.auth_sessions must contain exactly three approved RLS policies';
  END IF;
END
$$;

COMMENT ON TABLE public.auth_sessions IS
  'Runtime JWT sessions. Owned by the migration owner; neb_backend is runtime-only. FORCE RLS remains enabled.';
