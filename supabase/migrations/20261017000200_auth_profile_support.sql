-- Auth signup/profile support. This extends the existing Task 02 schema.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS phone_verified boolean NOT NULL DEFAULT false;

SELECT pg_catalog.set_config('app.journal_auth_contact_sync', 'on', true);
UPDATE public.profiles AS profile
SET email = auth_user.email,
    email_verified = auth_user.email_confirmed_at IS NOT NULL,
    phone_number = COALESCE(NULLIF(auth_user.phone, ''), profile.phone_number),
    phone_verified = auth_user.phone_confirmed_at IS NOT NULL
FROM auth.users AS auth_user
WHERE auth_user.id = profile.id;
SELECT pg_catalog.set_config('app.journal_auth_contact_sync', 'off', true);

CREATE OR REPLACE FUNCTION app_private.ensure_profile_from_auth(
  _user_id uuid,
  _email text,
  _email_verified boolean,
  _phone text,
  _phone_verified boolean,
  _user_metadata jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    username,
    phone_number,
    phone_verified,
    email,
    email_verified
  )
  VALUES (
    _user_id,
    NULLIF(btrim(_user_metadata ->> 'full_name'), ''),
    NULLIF(lower(btrim(_user_metadata ->> 'username')), ''),
    COALESCE(NULLIF(_phone, ''), NULLIF(btrim(_user_metadata ->> 'phone_number'), '')),
    _phone IS NOT NULL AND _phone <> '' AND _phone_verified,
    _email,
    _email IS NOT NULL AND _email_verified
  )
  ON CONFLICT (id) DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.ensure_profile_from_auth(uuid, text, boolean, text, boolean, jsonb)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.create_profile_for_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM app_private.ensure_profile_from_auth(
    NEW.id,
    NEW.email,
    NEW.email_confirmed_at IS NOT NULL,
    NEW.phone,
    NEW.phone_confirmed_at IS NOT NULL,
    NEW.raw_user_meta_data
  );
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.create_profile_for_auth_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.validate_profile_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  has_invalid_favorite boolean;
  filename text;
  auth_contact_sync boolean := COALESCE(
    pg_catalog.current_setting('app.journal_auth_contact_sync', true) = 'on',
    false
  );
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Profile ownership cannot be changed';
    END IF;

    IF auth.uid() IS NOT NULL
       AND NOT auth_contact_sync
       AND NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Email changes must be made through verified Supabase Auth';
    END IF;

    IF NOT auth_contact_sync AND NEW.phone_number IS DISTINCT FROM OLD.phone_number THEN
      NEW.phone_verified := false;
    END IF;

    NEW.updated_at := clock_timestamp();
  END IF;

  IF cardinality(NEW.favorite_categories) <> (
    SELECT count(DISTINCT selected.slug)
    FROM unnest(NEW.favorite_categories) AS selected(slug)
  ) THEN
    RAISE EXCEPTION 'Favorite book categories must be unique and cannot contain null values';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT EXISTS (
      SELECT 1
      FROM unnest(NEW.favorite_categories) AS selected(slug)
      LEFT JOIN public.favorite_book_categories AS category ON category.slug = selected.slug
      WHERE category.slug IS NULL OR NOT category.is_active
    ) INTO has_invalid_favorite;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM unnest(NEW.favorite_categories) AS selected(slug)
      LEFT JOIN public.favorite_book_categories AS category ON category.slug = selected.slug
      WHERE category.slug IS NULL
         OR (NOT category.is_active AND NOT (selected.slug = ANY (OLD.favorite_categories)))
    ) INTO has_invalid_favorite;
  END IF;

  IF has_invalid_favorite THEN
    RAISE EXCEPTION 'Favorite book category is unknown or inactive';
  END IF;

  IF NEW.avatar_path IS NOT NULL THEN
    filename := split_part(NEW.avatar_path, '/', 2);
    IF split_part(NEW.avatar_path, '/', 1) <> NEW.id::text
       OR array_length(string_to_array(NEW.avatar_path, '/'), 1) <> 2
       OR filename !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$'
       OR position('..' IN filename) > 0 THEN
      RAISE EXCEPTION 'Avatar path must be a safe file path within the member folder';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_profile_write() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.sync_profile_auth_contact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  auth_phone_changed boolean := NEW.phone IS DISTINCT FROM OLD.phone
    OR NEW.phone_confirmed_at IS DISTINCT FROM OLD.phone_confirmed_at;
BEGIN
  PERFORM pg_catalog.set_config('app.journal_auth_contact_sync', 'on', true);

  INSERT INTO public.profiles (id, email, email_verified, phone_number, phone_verified)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.email IS NOT NULL AND NEW.email_confirmed_at IS NOT NULL,
    CASE WHEN auth_phone_changed THEN NULLIF(NEW.phone, '') END,
    auth_phone_changed AND NEW.phone IS NOT NULL AND NEW.phone_confirmed_at IS NOT NULL
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      email_verified = EXCLUDED.email_verified,
      phone_number = CASE
        WHEN auth_phone_changed THEN EXCLUDED.phone_number
        ELSE public.profiles.phone_number
      END,
      phone_verified = CASE
        WHEN auth_phone_changed THEN EXCLUDED.phone_verified
        ELSE public.profiles.phone_verified
      END;

  PERFORM pg_catalog.set_config('app.journal_auth_contact_sync', 'off', true);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.sync_profile_auth_contact() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auth_user_contact_sync ON auth.users;
CREATE TRIGGER auth_user_contact_sync
AFTER UPDATE OF email, email_confirmed_at, phone, phone_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION app_private.sync_profile_auth_contact();

GRANT UPDATE (phone_number) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.username_is_available(_username text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN _username IS NULL OR _username !~ '^[a-z0-9_]{3,30}$' THEN false
    ELSE NOT EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE lower(profile.username) = lower(_username)
    )
  END;
$function$;
REVOKE ALL ON FUNCTION public.username_is_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.username_is_available(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.ensure_my_profile()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_auth_user auth.users%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT * INTO current_auth_user
  FROM auth.users AS auth_user
  WHERE auth_user.id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user record was not found';
  END IF;

  PERFORM app_private.ensure_profile_from_auth(
    current_auth_user.id,
    current_auth_user.email,
    current_auth_user.email_confirmed_at IS NOT NULL,
    current_auth_user.phone,
    current_auth_user.phone_confirmed_at IS NOT NULL,
    current_auth_user.raw_user_meta_data
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.ensure_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_profile() TO authenticated;