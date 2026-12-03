CREATE OR REPLACE FUNCTION app_private.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM app_private.user_roles AS user_role
    JOIN auth.users AS auth_user ON auth_user.id = user_role.user_id
    WHERE user_role.user_id = _user_id
      AND user_role.role = _role
      AND _user_id = auth.uid()
      AND (
        _role <> 'admin'
        OR lower(auth_user.email) IN (
          'ashik@undergraduatehub.com',
          'jannat@undergraduatehub.com',
          'nishuthetomlover@gmail.com'
        )
        AND EXISTS (
          SELECT 1
          FROM public.admin_auth_sessions AS admin_session
          WHERE admin_session.session_id = CASE
            WHEN COALESCE(auth.jwt() ->> 'session_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN (auth.jwt() ->> 'session_id')::uuid
            ELSE NULL
          END
            AND admin_session.user_id = _user_id
            AND admin_session.expires_at > clock_timestamp()
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.activate_admin_session(_session_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  admin_email text;
BEGIN
  SELECT lower(auth_user.email)
  INTO admin_email
  FROM auth.users AS auth_user
  WHERE auth_user.id = _user_id
    AND auth_user.email_confirmed_at IS NOT NULL;

  IF admin_email IS NULL OR admin_email NOT IN (
    'ashik@undergraduatehub.com',
    'jannat@undergraduatehub.com',
    'nishuthetomlover@gmail.com'
  ) THEN
    RETURN false;
  END IF;

  INSERT INTO app_private.user_roles (user_id, role)
  VALUES (_user_id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.admin_auth_sessions (session_id, user_id, expires_at)
  VALUES (_session_id, _user_id, clock_timestamp() + interval '8 hours')
  ON CONFLICT (session_id) DO UPDATE
  SET user_id = EXCLUDED.user_id,
      expires_at = EXCLUDED.expires_at;
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.activate_admin_session(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_admin_session(uuid, uuid) TO service_role;

ALTER TABLE public.admin_auth_challenges
  DROP CONSTRAINT IF EXISTS admin_auth_challenges_authorized_email_check;
ALTER TABLE public.admin_auth_challenges
  ADD CONSTRAINT admin_auth_challenges_authorized_email_check
  CHECK (lower(email) IN (
    'ashik@undergraduatehub.com',
    'jannat@undergraduatehub.com',
    'nishuthetomlover@gmail.com'
  ));
