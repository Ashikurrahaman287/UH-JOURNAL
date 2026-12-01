ALTER TABLE public.profiles
  ADD COLUMN student_id_number text,
  ADD COLUMN verification_document_path text,
  ADD COLUMN verification_status text NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
  ADD COLUMN verification_submitted_at timestamptz,
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN verified_by uuid,
  ADD COLUMN verification_note text;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_student_id_number_length
    CHECK (student_id_number IS NULL OR length(btrim(student_id_number)) BETWEEN 4 AND 80),
  ADD CONSTRAINT profiles_verification_note_length
    CHECK (verification_note IS NULL OR length(btrim(verification_note)) <= 2000);

CREATE TABLE public.member_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  posts_blocked boolean NOT NULL DEFAULT false,
  comments_blocked boolean NOT NULL DEFAULT false,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 2000),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  released_at timestamptz,
  released_by uuid,
  created_by uuid NOT NULL,
  CHECK (posts_blocked OR comments_blocked),
  CHECK (expires_at IS NULL OR expires_at > starts_at),
  CHECK (released_at IS NULL OR released_at >= starts_at)
);

CREATE INDEX member_restrictions_active_member_idx
  ON public.member_restrictions (member_id, expires_at DESC)
  WHERE released_at IS NULL;
ALTER TABLE public.member_restrictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_restrictions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.member_restrictions TO authenticated;
CREATE POLICY member_restrictions_admin_read
  ON public.member_restrictions FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));

CREATE TABLE public.admin_auth_sessions (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.admin_auth_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_auth_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_auth_sessions TO service_role;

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
        OR lower(auth_user.email) IN ('ashik@undergraduatehub.com', 'jannat@undergraduatehub.com')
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
REVOKE ALL ON FUNCTION app_private.has_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.has_role(uuid, text) TO anon, authenticated;

CREATE FUNCTION public.is_journal_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND app_private.has_role(auth.uid(), 'admin');
$function$;
REVOKE ALL ON FUNCTION public.is_journal_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_journal_admin() TO authenticated;

CREATE FUNCTION public.activate_admin_session(_session_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM auth.users AS auth_user
    JOIN app_private.user_roles AS user_role ON user_role.user_id = auth_user.id
    WHERE auth_user.id = _user_id
      AND user_role.role = 'admin'
      AND lower(auth_user.email) IN ('ashik@undergraduatehub.com', 'jannat@undergraduatehub.com')
  ) THEN
    RETURN false;
  END IF;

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

CREATE FUNCTION app_private.validate_profile_verification_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  admin_review boolean := COALESCE(
    pg_catalog.current_setting('app.journal_profile_review', true) = 'on',
    false
  );
  auth_contact_sync boolean := COALESCE(
    pg_catalog.current_setting('app.journal_auth_contact_sync', true) = 'on',
    false
  );
  verification_fields_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.verification_status := 'unverified';
    NEW.verification_submitted_at := NULL;
    NEW.verified_at := NULL;
    NEW.verified_by := NULL;
    NEW.verification_note := NULL;
    RETURN NEW;
  END IF;

  IF NOT admin_review AND auth.uid() IS NOT NULL THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.verification_submitted_at IS DISTINCT FROM OLD.verification_submitted_at
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verification_note IS DISTINCT FROM OLD.verification_note THEN
      RAISE EXCEPTION 'Verification decisions can only be made by an administrator';
    END IF;

    verification_fields_changed :=
      NEW.full_name IS DISTINCT FROM OLD.full_name
      OR NEW.phone_number IS DISTINCT FROM OLD.phone_number
      OR NEW.student_id_number IS DISTINCT FROM OLD.student_id_number
      OR NEW.verification_document_path IS DISTINCT FROM OLD.verification_document_path
      OR NEW.username IS DISTINCT FROM OLD.username
      OR NEW.university_college IS DISTINCT FROM OLD.university_college
      OR NEW.department IS DISTINCT FROM OLD.department
      OR NEW.favorite_categories IS DISTINCT FROM OLD.favorite_categories
      OR NEW.avatar_path IS DISTINCT FROM OLD.avatar_path;

    IF OLD.verification_status = 'verified' AND verification_fields_changed THEN
      RAISE EXCEPTION 'Verified profile details can only be changed by an administrator';
    END IF;

    IF NEW.verification_document_path IS NOT NULL THEN
      IF split_part(NEW.verification_document_path, '/', 1) <> NEW.id::text
         OR array_length(string_to_array(NEW.verification_document_path, '/'), 1) <> 2
         OR split_part(NEW.verification_document_path, '/', 2) !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$'
         OR position('..' IN split_part(NEW.verification_document_path, '/', 2)) > 0 THEN
        RAISE EXCEPTION 'Verification document path must be a safe file path within the member folder';
      END IF;
    END IF;

    IF NEW.student_id_number IS DISTINCT FROM OLD.student_id_number
       OR NEW.verification_document_path IS DISTINCT FROM OLD.verification_document_path THEN
      IF NEW.student_id_number IS NOT NULL AND NEW.verification_document_path IS NOT NULL THEN
        NEW.verification_status := 'pending';
        NEW.verification_submitted_at := clock_timestamp();
      ELSE
        NEW.verification_status := 'unverified';
        NEW.verification_submitted_at := NULL;
      END IF;
      NEW.verification_note := NULL;
    END IF;
  END IF;

  IF NOT admin_review AND auth_contact_sync THEN
    NEW.email := OLD.email;
    NEW.email_verified := OLD.email_verified;
    NEW.phone_number := OLD.phone_number;
    NEW.phone_verified := OLD.phone_verified;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_profile_verification_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER profiles_enforce_verification
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.validate_profile_verification_write();

CREATE FUNCTION public.member_access_status()
RETURNS TABLE (
  verification_status text,
  posting_blocked boolean,
  commenting_blocked boolean,
  restriction_expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    COALESCE(profile.verification_status, 'unverified'),
    EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.posts_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    ),
    EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.comments_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    ),
    (
      SELECT max(restriction.expires_at)
      FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    )
  FROM (SELECT 1) AS singleton
  LEFT JOIN public.profiles AS profile ON profile.id = auth.uid()
  WHERE auth.uid() IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION public.member_access_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.member_access_status() TO authenticated;

CREATE FUNCTION public.admin_review_member_verification(
  _member_id uuid,
  _decision text,
  _note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Unsupported verification decision';
  END IF;
  IF _decision = 'rejected' AND (_note IS NULL OR length(btrim(_note)) NOT BETWEEN 3 AND 2000) THEN
    RAISE EXCEPTION 'A rejection note between 3 and 2000 characters is required';
  END IF;

  PERFORM pg_catalog.set_config('app.journal_profile_review', 'on', true);
  UPDATE public.profiles
  SET verification_status = _decision,
      verified_at = CASE WHEN _decision = 'verified' THEN clock_timestamp() ELSE NULL END,
      verified_by = CASE WHEN _decision = 'verified' THEN auth.uid() ELSE NULL END,
      verification_note = CASE WHEN _decision = 'rejected' THEN btrim(_note) ELSE NULL END
  WHERE id = _member_id
    AND verification_status IN ('pending', 'rejected')
    AND (_decision <> 'verified' OR (student_id_number IS NOT NULL AND verification_document_path IS NOT NULL));

  IF NOT FOUND THEN
    PERFORM pg_catalog.set_config('app.journal_profile_review', 'off', true);
    RAISE EXCEPTION 'Member is not eligible for this verification decision';
  END IF;
  PERFORM pg_catalog.set_config('app.journal_profile_review', 'off', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_review_member_verification(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_member_verification(uuid, text, text) TO authenticated;

CREATE FUNCTION public.admin_set_member_restriction(
  _member_id uuid,
  _posts_blocked boolean,
  _comments_blocked boolean,
  _duration_minutes integer,
  _reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  restriction_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _member_id = auth.uid() OR NOT (_posts_blocked OR _comments_blocked) THEN
    RAISE EXCEPTION 'Choose a different member and at least one restriction';
  END IF;
  IF _duration_minutes IS NULL OR _duration_minutes NOT BETWEEN 1 AND 525600 THEN
    RAISE EXCEPTION 'Restriction duration must be between 1 minute and 1 year';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'A restriction reason between 3 and 2000 characters is required';
  END IF;

  INSERT INTO public.member_restrictions (
    member_id, posts_blocked, comments_blocked, reason, expires_at, created_by
  ) VALUES (
    _member_id, _posts_blocked, _comments_blocked, btrim(_reason),
    clock_timestamp() + make_interval(mins => _duration_minutes), auth.uid()
  )
  RETURNING id INTO restriction_id;
  RETURN restriction_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_set_member_restriction(uuid, boolean, boolean, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_member_restriction(uuid, boolean, boolean, integer, text) TO authenticated;

CREATE FUNCTION public.admin_release_member_restriction(_restriction_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  UPDATE public.member_restrictions
  SET released_at = clock_timestamp(), released_by = auth.uid()
  WHERE id = _restriction_id AND released_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active restriction not found';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_release_member_restriction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_member_restriction(uuid) TO authenticated;

CREATE FUNCTION app_private.enforce_verified_article_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  profile_verified boolean;
  active_restriction boolean;
BEGIN
  IF auth.uid() IS NULL OR NEW.author_id IS DISTINCT FROM auth.uid() THEN
    IF app_private.has_role(auth.uid(), 'admin') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Authenticated member identity required';
  END IF;

  SELECT profile.verification_status = 'verified'
  INTO profile_verified
  FROM public.profiles AS profile
  WHERE profile.id = auth.uid();
  IF NOT COALESCE(profile_verified, false) THEN
    RAISE EXCEPTION 'Complete administrator profile verification before writing or publishing articles';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.member_restrictions AS restriction
    WHERE restriction.member_id = auth.uid()
      AND restriction.posts_blocked
      AND restriction.released_at IS NULL
      AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
  ) INTO active_restriction;
  IF active_restriction THEN
    RAISE EXCEPTION 'Article creation and publishing are temporarily restricted';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.enforce_verified_article_access() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER articles_enforce_verified_access
BEFORE INSERT OR UPDATE ON public.articles
FOR EACH ROW EXECUTE FUNCTION app_private.enforce_verified_article_access();

DROP POLICY article_reports_insert_published ON public.article_reports;
CREATE POLICY article_reports_insert_verified
  ON public.article_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
    AND EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = article_id AND article.status = 'published'
    )
  );

CREATE POLICY profiles_read_admin
  ON public.profiles FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));
GRANT UPDATE (full_name, username, phone_number, university_college, department, favorite_categories, avatar_path, student_id_number, verification_document_path)
  ON public.profiles TO authenticated;

DROP POLICY articles_delete_own ON public.articles;
CREATE POLICY articles_delete_verified_own
  ON public.articles FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.posts_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    )
  );

DROP POLICY avatars_insert_own ON storage.objects;
CREATE POLICY avatars_insert_unverified_owner
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
DROP POLICY avatars_update_own ON storage.objects;
CREATE POLICY avatars_update_unverified_owner
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
DROP POLICY avatars_delete_own ON storage.objects;
CREATE POLICY avatars_delete_unverified_owner
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
  );

DROP POLICY article_images_insert_own ON storage.objects;
CREATE POLICY article_images_insert_verified_owner
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.posts_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    )
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
DROP POLICY article_images_update_own ON storage.objects;
CREATE POLICY article_images_update_verified_owner
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
  )
  WITH CHECK (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
DROP POLICY article_images_delete_own ON storage.objects;
CREATE POLICY article_images_delete_verified_owner
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
  );
CREATE POLICY article_images_read_admin
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'article-images'
    AND app_private.has_role(auth.uid(), 'admin')
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'identity-documents',
  'identity-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'identity-documents'
      AND name = 'identity-documents'
      AND public IS FALSE
      AND file_size_limit = 10485760
      AND allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
  ) THEN
    RAISE EXCEPTION 'Existing identity-documents bucket has unexpected settings; review it before applying this migration';
  END IF;
END;
$block$;

CREATE POLICY identity_documents_insert_unverified_owner
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'identity-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
    AND COALESCE(metadata ->> 'mimetype', '') IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  );
CREATE POLICY identity_documents_read_admin
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'identity-documents'
    AND app_private.has_role(auth.uid(), 'admin')
  );
CREATE POLICY identity_documents_update_unverified_owner
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'identity-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
  )
  WITH CHECK (
    bucket_id = 'identity-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  );
CREATE POLICY identity_documents_delete_unverified_owner
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'identity-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status <> 'verified'
    )
  );

CREATE TABLE public.admin_auth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  otp_hmac text NOT NULL,
  encrypted_session text NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX admin_auth_challenges_email_created_idx
  ON public.admin_auth_challenges (email, created_at DESC);
ALTER TABLE public.admin_auth_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_auth_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_auth_challenges TO service_role;

CREATE FUNCTION public.admin_update_auth_challenge(_challenge_id uuid, _otp_valid boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  updated_id uuid;
BEGIN
  IF _otp_valid THEN
    UPDATE public.admin_auth_challenges
    SET consumed_at = clock_timestamp()
    WHERE id = _challenge_id
      AND consumed_at IS NULL
      AND expires_at > clock_timestamp()
      AND attempts < 5
    RETURNING id INTO updated_id;
    RETURN updated_id IS NOT NULL;
  END IF;

  UPDATE public.admin_auth_challenges
  SET attempts = LEAST(attempts + 1, 5)
  WHERE id = _challenge_id
    AND consumed_at IS NULL
    AND expires_at > clock_timestamp()
    AND attempts < 5;
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_update_auth_challenge(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_auth_challenge(uuid, boolean) TO service_role;

CREATE TABLE public.article_views (
  article_id uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  viewer_key uuid NOT NULL,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (article_id, viewer_key)
);
CREATE INDEX article_views_viewed_at_idx ON public.article_views (viewed_at DESC);
ALTER TABLE public.article_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.article_views FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.article_views TO authenticated;
CREATE POLICY article_views_read_author_or_admin
  ON public.article_views FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = article_id
        AND (article.author_id = auth.uid() OR app_private.has_role(auth.uid(), 'admin'))
    )
  );

CREATE TABLE public.profile_views (
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  viewer_key uuid NOT NULL,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, viewer_key)
);
CREATE INDEX profile_views_viewed_at_idx ON public.profile_views (viewed_at DESC);
ALTER TABLE public.profile_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_views FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profile_views TO authenticated;
CREATE POLICY profile_views_read_owner_or_admin
  ON public.profile_views FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR app_private.has_role(auth.uid(), 'admin'));

CREATE FUNCTION public.record_article_view(_article_id uuid, _viewer_key uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF _viewer_key IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.articles AS article
    WHERE article.id = _article_id
      AND article.status = 'published'
      AND article.author_id IS DISTINCT FROM auth.uid()
  ) THEN
    RETURN;
  END IF;
  INSERT INTO public.article_views (article_id, viewer_key)
  VALUES (_article_id, _viewer_key)
  ON CONFLICT (article_id, viewer_key) DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_article_view(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_article_view(uuid, uuid) TO anon, authenticated;

CREATE FUNCTION public.record_profile_view(_profile_id uuid, _viewer_key uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF _viewer_key IS NULL OR _profile_id = auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.public_author_profiles AS author
    WHERE author.id = _profile_id
  ) THEN
    RETURN;
  END IF;
  INSERT INTO public.profile_views (profile_id, viewer_key)
  VALUES (_profile_id, _viewer_key)
  ON CONFLICT (profile_id, viewer_key) DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_profile_view(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_profile_view(uuid, uuid) TO anon, authenticated;

ALTER TABLE public.moderation_actions
  ADD COLUMN subject_member_id uuid;
ALTER TABLE public.moderation_actions
  DROP CONSTRAINT moderation_actions_action_check,
  ADD CONSTRAINT moderation_actions_action_check CHECK (
    action IN (
      'hide_article', 'restore_article', 'review_report', 'dismiss_report',
      'mute_member', 'release_member', 'edit_profile', 'edit_article', 'delete_article'
    )
  );
ALTER TABLE public.moderation_actions
  DROP CONSTRAINT moderation_actions_check,
  ADD CONSTRAINT moderation_actions_subject_check
    CHECK (article_id IS NOT NULL OR report_id IS NOT NULL OR subject_member_id IS NOT NULL);
CREATE INDEX moderation_actions_member_created_idx
  ON public.moderation_actions (subject_member_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.admin_set_member_restriction(
  _member_id uuid,
  _posts_blocked boolean,
  _comments_blocked boolean,
  _duration_minutes integer,
  _reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  restriction_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _member_id = auth.uid() OR NOT (_posts_blocked OR _comments_blocked) THEN
    RAISE EXCEPTION 'Choose a different member and at least one restriction';
  END IF;
  IF _duration_minutes IS NULL OR _duration_minutes NOT BETWEEN 1 AND 525600 THEN
    RAISE EXCEPTION 'Restriction duration must be between 1 minute and 1 year';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'A restriction reason between 3 and 2000 characters is required';
  END IF;

  INSERT INTO public.member_restrictions (
    member_id, posts_blocked, comments_blocked, reason, expires_at, created_by
  ) VALUES (
    _member_id, _posts_blocked, _comments_blocked, btrim(_reason),
    clock_timestamp() + make_interval(mins => _duration_minutes), auth.uid()
  )
  RETURNING id INTO restriction_id;

  INSERT INTO public.moderation_actions (actor_id, subject_member_id, action, reason)
  VALUES (auth.uid(), _member_id, 'mute_member', btrim(_reason));
  RETURN restriction_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_release_member_restriction(_restriction_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  affected_member uuid;
  restriction_reason text;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  UPDATE public.member_restrictions
  SET released_at = clock_timestamp(), released_by = auth.uid()
  WHERE id = _restriction_id AND released_at IS NULL
  RETURNING member_id, reason INTO affected_member, restriction_reason;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active restriction not found';
  END IF;
  INSERT INTO public.moderation_actions (actor_id, subject_member_id, action, reason)
  VALUES (auth.uid(), affected_member, 'release_member', restriction_reason);
END;
$function$;

CREATE FUNCTION public.admin_update_member_profile(
  _member_id uuid,
  _full_name text,
  _username text,
  _phone_number text,
  _university_college text,
  _department text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF length(btrim(_full_name)) NOT BETWEEN 2 AND 120
     OR _username !~ '^[a-z0-9_]{3,30}$'
     OR _phone_number !~ '^\+[1-9][0-9]{7,14}$'
     OR length(btrim(COALESCE(_university_college, ''))) > 160
     OR length(btrim(COALESCE(_department, ''))) > 160 THEN
    RAISE EXCEPTION 'Member profile details are invalid';
  END IF;

  PERFORM pg_catalog.set_config('app.journal_profile_review', 'on', true);
  UPDATE public.profiles
  SET full_name = btrim(_full_name),
      username = lower(btrim(_username)),
      phone_number = _phone_number,
      university_college = NULLIF(btrim(_university_college), ''),
      department = NULLIF(btrim(_department), '')
  WHERE id = _member_id;
  IF NOT FOUND THEN
    PERFORM pg_catalog.set_config('app.journal_profile_review', 'off', true);
    RAISE EXCEPTION 'Member profile not found';
  END IF;
  PERFORM pg_catalog.set_config('app.journal_profile_review', 'off', true);

  INSERT INTO public.moderation_actions (actor_id, subject_member_id, action, reason)
  VALUES (auth.uid(), _member_id, 'edit_profile', 'Administrator updated member profile details.');
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_update_member_profile(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_member_profile(uuid, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.validate_article_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  filename text;
  moderation_rpc boolean := COALESCE(
    pg_catalog.current_setting('app.journal_moderation', true) = 'on',
    false
  );
  admin_content_edit boolean := COALESCE(
    pg_catalog.current_setting('app.journal_admin_content_edit', true) = 'on',
    false
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR NEW.author_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Articles must be created under the authenticated member identity';
    END IF;
    IF NEW.status = 'hidden' THEN
      RAISE EXCEPTION 'New articles cannot be created as hidden';
    END IF;
    IF NEW.category_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.categories AS category
      WHERE category.id = NEW.category_id AND category.is_active
    ) THEN
      RAISE EXCEPTION 'Article category is not active';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN
      RAISE EXCEPTION 'Article identity and ownership cannot be changed';
    END IF;

    IF OLD.status = 'hidden' OR NEW.status = 'hidden' THEN
      IF NOT moderation_rpc OR NOT app_private.has_role(auth.uid(), 'admin') THEN
        RAISE EXCEPTION 'Only the authorized moderation operation can hide or restore an article';
      END IF;
    END IF;

    IF OLD.author_id IS DISTINCT FROM auth.uid() THEN
      IF NOT moderation_rpc OR NOT app_private.has_role(auth.uid(), 'admin') THEN
        RAISE EXCEPTION 'Members may edit only their own articles';
      END IF;
      IF NOT admin_content_edit AND (
        NEW.title IS DISTINCT FROM OLD.title
        OR NEW.slug IS DISTINCT FROM OLD.slug
        OR NEW.excerpt IS DISTINCT FROM OLD.excerpt
        OR NEW.content IS DISTINCT FROM OLD.content
        OR NEW.cover_image_path IS DISTINCT FROM OLD.cover_image_path
        OR NEW.category_id IS DISTINCT FROM OLD.category_id
      ) THEN
        RAISE EXCEPTION 'Moderation may change article visibility, not article ownership or content';
      END IF;
    END IF;

    IF NEW.category_id IS DISTINCT FROM OLD.category_id
       AND NEW.category_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.categories AS category
         WHERE category.id = NEW.category_id AND category.is_active
       ) THEN
      RAISE EXCEPTION 'Article category is not active';
    END IF;
  END IF;

  IF NEW.cover_image_path IS NOT NULL THEN
    filename := split_part(NEW.cover_image_path, '/', 2);
    IF split_part(NEW.cover_image_path, '/', 1) <> NEW.author_id::text
       OR array_length(string_to_array(NEW.cover_image_path, '/'), 1) <> 2
       OR filename !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$'
       OR position('..' IN filename) > 0 THEN
      RAISE EXCEPTION 'Cover image path must be a safe file path within the author folder';
    END IF;
  END IF;

  IF NEW.status = 'draft' THEN
    NEW.published_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.published_at := clock_timestamp();
  ELSIF OLD.status <> 'published' THEN
    NEW.published_at := clock_timestamp();
  ELSE
    NEW.published_at := OLD.published_at;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := clock_timestamp();
  ELSE
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.admin_update_article(
  _article_id uuid,
  _title text,
  _slug text,
  _excerpt text,
  _content jsonb,
  _cover_image_path text,
  _category_id uuid,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'An edit reason between 3 and 2000 characters is required';
  END IF;

  PERFORM pg_catalog.set_config('app.journal_moderation', 'on', true);
  PERFORM pg_catalog.set_config('app.journal_admin_content_edit', 'on', true);
  UPDATE public.articles
  SET title = _title,
      slug = _slug,
      excerpt = _excerpt,
      content = _content,
      cover_image_path = _cover_image_path,
      category_id = _category_id
  WHERE id = _article_id;
  IF NOT FOUND THEN
    PERFORM pg_catalog.set_config('app.journal_moderation', 'off', true);
    PERFORM pg_catalog.set_config('app.journal_admin_content_edit', 'off', true);
    RAISE EXCEPTION 'Article not found';
  END IF;
  PERFORM pg_catalog.set_config('app.journal_moderation', 'off', true);
  PERFORM pg_catalog.set_config('app.journal_admin_content_edit', 'off', true);

  INSERT INTO public.moderation_actions (actor_id, article_id, action, reason)
  VALUES (auth.uid(), _article_id, 'edit_article', btrim(_reason));
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_update_article(uuid, text, text, text, jsonb, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_article(uuid, text, text, text, jsonb, text, uuid, text) TO authenticated;

CREATE FUNCTION public.admin_delete_article(_article_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'A deletion reason between 3 and 2000 characters is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.articles WHERE id = _article_id) THEN
    RAISE EXCEPTION 'Article not found';
  END IF;
  INSERT INTO public.moderation_actions (actor_id, article_id, action, reason)
  VALUES (auth.uid(), _article_id, 'delete_article', btrim(_reason));
  DELETE FROM public.articles WHERE id = _article_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_delete_article(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_article(uuid, text) TO authenticated;

CREATE TABLE public.article_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  content text NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 3000),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX article_comments_article_created_idx
  ON public.article_comments (article_id, created_at);
CREATE INDEX article_comments_author_created_idx
  ON public.article_comments (author_id, created_at DESC);
ALTER TABLE public.article_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.article_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.article_comments TO anon, authenticated;
GRANT INSERT (article_id, author_id, content) ON public.article_comments TO authenticated;
GRANT UPDATE (content) ON public.article_comments TO authenticated;
GRANT DELETE ON public.article_comments TO authenticated;

CREATE FUNCTION app_private.validate_article_comment_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  moderation boolean := COALESCE(
    pg_catalog.current_setting('app.journal_comment_moderation', true) = 'on',
    false
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR NEW.author_id IS DISTINCT FROM auth.uid() OR NEW.status <> 'visible' THEN
      RAISE EXCEPTION 'Comments must be created by the authenticated member';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    ) THEN
      RAISE EXCEPTION 'Verify your profile before commenting';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.comments_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'Commenting is temporarily restricted';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = NEW.article_id AND article.status = 'published'
    ) THEN
      RAISE EXCEPTION 'Comments are only available on published articles';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.article_id IS DISTINCT FROM OLD.article_id
       OR NEW.author_id IS DISTINCT FROM OLD.author_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Comment identity and ownership cannot be changed';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT moderation OR NOT app_private.has_role(auth.uid(), 'admin') THEN
        RAISE EXCEPTION 'Only an administrator can moderate a comment';
      END IF;
    ELSIF auth.uid() IS DISTINCT FROM OLD.author_id THEN
      RAISE EXCEPTION 'Members may edit only their own comments';
    END IF;
    IF auth.uid() = OLD.author_id AND NEW.content IS DISTINCT FROM OLD.content THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.profiles AS profile
        WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
      ) OR EXISTS (
        SELECT 1 FROM public.member_restrictions AS restriction
        WHERE restriction.member_id = auth.uid()
          AND restriction.comments_blocked
          AND restriction.released_at IS NULL
          AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
      ) THEN
        RAISE EXCEPTION 'Comment editing is unavailable for this account';
      END IF;
    END IF;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_article_comment_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER article_comments_validate_write
BEFORE INSERT OR UPDATE ON public.article_comments
FOR EACH ROW EXECUTE FUNCTION app_private.validate_article_comment_write();

CREATE POLICY article_comments_read_visible_owner_or_admin
  ON public.article_comments FOR SELECT TO anon, authenticated
  USING (
    (status = 'visible' AND EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = article_id AND article.status = 'published'
    ))
    OR author_id = auth.uid()
    OR app_private.has_role(auth.uid(), 'admin')
  );
CREATE POLICY article_comments_insert_verified_member
  ON public.article_comments FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND status = 'visible'
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
  );
CREATE POLICY article_comments_update_own
  ON public.article_comments FOR UPDATE TO authenticated
  USING (author_id = auth.uid() AND status = 'visible')
  WITH CHECK (author_id = auth.uid() AND status = 'visible');
CREATE POLICY article_comments_delete_own
  ON public.article_comments FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    AND status = 'visible'
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.comments_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    )
  );

CREATE FUNCTION public.admin_moderate_comment(_comment_id uuid, _action text, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  next_status text;
  related_article uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _action NOT IN ('hide_comment', 'restore_comment') THEN
    RAISE EXCEPTION 'Unsupported comment moderation action';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'A moderation reason between 3 and 2000 characters is required';
  END IF;
  next_status := CASE _action WHEN 'hide_comment' THEN 'hidden' ELSE 'visible' END;
  PERFORM pg_catalog.set_config('app.journal_comment_moderation', 'on', true);
  UPDATE public.article_comments
  SET status = next_status
  WHERE id = _comment_id
    AND ((_action = 'hide_comment' AND status = 'visible')
      OR (_action = 'restore_comment' AND status = 'hidden'))
  RETURNING article_id INTO related_article;
  IF NOT FOUND THEN
    PERFORM pg_catalog.set_config('app.journal_comment_moderation', 'off', true);
    RAISE EXCEPTION 'Comment not found or not in a state that supports this action';
  END IF;
  PERFORM pg_catalog.set_config('app.journal_comment_moderation', 'off', true);
  INSERT INTO public.moderation_actions (actor_id, article_id, comment_id, action, reason)
  VALUES (auth.uid(), related_article, _comment_id, _action, btrim(_reason));
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_moderate_comment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_moderate_comment(uuid, text, text) TO authenticated;

CREATE TABLE public.comment_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.article_comments (id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reason public.article_report_reason NOT NULL,
  explanation text CHECK (explanation IS NULL OR length(explanation) <= 2000),
  status public.article_report_status NOT NULL DEFAULT 'open',
  moderation_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comment_id, reporter_id)
);
CREATE INDEX comment_reports_status_created_idx ON public.comment_reports (status, created_at DESC);
ALTER TABLE public.comment_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comment_reports FROM PUBLIC, anon, authenticated;
GRANT INSERT (comment_id, reporter_id, reason, explanation) ON public.comment_reports TO authenticated;
GRANT SELECT, UPDATE ON public.comment_reports TO authenticated;

CREATE FUNCTION app_private.validate_comment_report_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    ) OR EXISTS (
      SELECT 1 FROM public.member_restrictions AS restriction
      WHERE restriction.member_id = auth.uid()
        AND restriction.comments_blocked
        AND restriction.released_at IS NULL
        AND (restriction.expires_at IS NULL OR restriction.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'Verified member access is required to report a comment';
    END IF;
    NEW.reporter_id := auth.uid();
    NEW.status := 'open';
    NEW.moderation_note := NULL;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.comment_id IS DISTINCT FROM OLD.comment_id
     OR NEW.reporter_id IS DISTINCT FROM OLD.reporter_id
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.explanation IS DISTINCT FROM OLD.explanation
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Report identity and reporter-provided details are immutable';
  END IF;
  IF NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required to review reports';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status NOT IN ('reviewed', 'dismissed')
       OR NEW.moderation_note IS NULL
       OR length(btrim(NEW.moderation_note)) NOT BETWEEN 3 AND 2000 THEN
      RAISE EXCEPTION 'A valid moderation decision and note are required';
    END IF;
  ELSIF NEW.moderation_note IS DISTINCT FROM OLD.moderation_note THEN
    RAISE EXCEPTION 'A moderation note can only change with a status decision';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_comment_report_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER comment_reports_validate_write
BEFORE INSERT OR UPDATE ON public.comment_reports
FOR EACH ROW EXECUTE FUNCTION app_private.validate_comment_report_write();

CREATE POLICY comment_reports_insert_published_verified
  ON public.comment_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.article_comments AS comment
      JOIN public.articles AS article ON article.id = comment.article_id
      WHERE comment.id = comment_id AND comment.status = 'visible' AND article.status = 'published'
    )
  );
CREATE POLICY comment_reports_admin_read
  ON public.comment_reports FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY comment_reports_admin_update
  ON public.comment_reports FOR UPDATE TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'))
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));

CREATE FUNCTION app_private.audit_comment_report_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  related_article uuid;
  action_name text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT article_id INTO related_article
    FROM public.article_comments
    WHERE id = NEW.comment_id;
    action_name := CASE NEW.status
      WHEN 'reviewed' THEN 'review_comment_report'
      WHEN 'dismissed' THEN 'dismiss_comment_report'
    END;
    INSERT INTO public.moderation_actions (actor_id, article_id, comment_id, comment_report_id, action, reason)
    VALUES (auth.uid(), related_article, NEW.comment_id, NEW.id, action_name, btrim(NEW.moderation_note));
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.audit_comment_report_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER comment_reports_audit_update
AFTER UPDATE ON public.comment_reports
FOR EACH ROW EXECUTE FUNCTION app_private.audit_comment_report_update();

CREATE TABLE public.member_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reason public.article_report_reason NOT NULL,
  explanation text CHECK (explanation IS NULL OR length(explanation) <= 2000),
  status public.article_report_status NOT NULL DEFAULT 'open',
  moderation_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (member_id, reporter_id),
  CHECK (member_id <> reporter_id)
);
CREATE INDEX member_reports_status_created_idx ON public.member_reports (status, created_at DESC);
ALTER TABLE public.member_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_reports FROM PUBLIC, anon, authenticated;
GRANT INSERT (member_id, reporter_id, reason, explanation) ON public.member_reports TO authenticated;
GRANT SELECT, UPDATE ON public.member_reports TO authenticated;

CREATE FUNCTION app_private.validate_member_report_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    ) THEN
      RAISE EXCEPTION 'Verified member access is required to report a member';
    END IF;
    NEW.reporter_id := auth.uid();
    NEW.status := 'open';
    NEW.moderation_note := NULL;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.reporter_id IS DISTINCT FROM OLD.reporter_id
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.explanation IS DISTINCT FROM OLD.explanation
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Report identity and reporter-provided details are immutable';
  END IF;
  IF NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required to review reports';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status NOT IN ('reviewed', 'dismissed')
       OR NEW.moderation_note IS NULL
       OR length(btrim(NEW.moderation_note)) NOT BETWEEN 3 AND 2000 THEN
      RAISE EXCEPTION 'A valid moderation decision and note are required';
    END IF;
  ELSIF NEW.moderation_note IS DISTINCT FROM OLD.moderation_note THEN
    RAISE EXCEPTION 'A moderation note can only change with a status decision';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_member_report_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER member_reports_validate_write
BEFORE INSERT OR UPDATE ON public.member_reports
FOR EACH ROW EXECUTE FUNCTION app_private.validate_member_report_write();

CREATE POLICY member_reports_insert_verified
  ON public.member_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND member_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = auth.uid() AND profile.verification_status = 'verified'
    )
  );
CREATE POLICY member_reports_admin_read
  ON public.member_reports FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY member_reports_admin_update
  ON public.member_reports FOR UPDATE TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'))
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));

CREATE FUNCTION app_private.audit_member_report_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  action_name text;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    action_name := CASE NEW.status
      WHEN 'reviewed' THEN 'review_member_report'
      WHEN 'dismissed' THEN 'dismiss_member_report'
    END;
    INSERT INTO public.moderation_actions (actor_id, subject_member_id, member_report_id, action, reason)
    VALUES (auth.uid(), NEW.member_id, NEW.id, action_name, btrim(NEW.moderation_note));
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.audit_member_report_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER member_reports_audit_update
AFTER UPDATE ON public.member_reports
FOR EACH ROW EXECUTE FUNCTION app_private.audit_member_report_update();

ALTER TABLE public.moderation_actions
  ADD COLUMN comment_id uuid,
  ADD COLUMN comment_report_id uuid REFERENCES public.comment_reports (id) ON DELETE SET NULL,
  ADD COLUMN member_report_id uuid REFERENCES public.member_reports (id) ON DELETE SET NULL;
ALTER TABLE public.moderation_actions
  DROP CONSTRAINT moderation_actions_action_check,
  ADD CONSTRAINT moderation_actions_action_check CHECK (
    action IN (
      'hide_article', 'restore_article', 'review_report', 'dismiss_report',
      'mute_member', 'release_member', 'edit_profile', 'edit_article', 'delete_article',
      'hide_comment', 'restore_comment', 'review_comment_report', 'dismiss_comment_report',
      'review_member_report', 'dismiss_member_report', 'verify_member', 'reject_member'
    )
  );
ALTER TABLE public.moderation_actions
  DROP CONSTRAINT moderation_actions_subject_check,
  ADD CONSTRAINT moderation_actions_subject_check CHECK (
    article_id IS NOT NULL OR report_id IS NOT NULL OR subject_member_id IS NOT NULL OR comment_id IS NOT NULL
  );
CREATE INDEX moderation_actions_comment_created_idx
  ON public.moderation_actions (comment_id, created_at DESC);
CREATE INDEX moderation_actions_comment_report_created_idx
  ON public.moderation_actions (comment_report_id, created_at DESC);
CREATE INDEX moderation_actions_member_report_created_idx
  ON public.moderation_actions (member_report_id, created_at DESC);

CREATE OR REPLACE FUNCTION app_private.audit_member_verification_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
     AND NEW.verification_status IN ('verified', 'rejected') THEN
    INSERT INTO public.moderation_actions (actor_id, subject_member_id, action, reason)
    VALUES (
      auth.uid(),
      NEW.id,
      CASE NEW.verification_status WHEN 'verified' THEN 'verify_member' ELSE 'reject_member' END,
      COALESCE(NEW.verification_note, 'Member identity verification approved.')
    );
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.audit_member_verification_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER profiles_audit_verification
AFTER UPDATE OF verification_status ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.audit_member_verification_update();
