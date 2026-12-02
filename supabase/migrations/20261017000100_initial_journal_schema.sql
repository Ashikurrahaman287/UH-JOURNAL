-- Undergraduate Hub Journal initial database foundation.
-- Apply this migration only to the dedicated Journal Supabase project.

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO anon, authenticated;

CREATE TYPE public.article_status AS ENUM ('draft', 'published', 'hidden');
CREATE TYPE public.article_report_reason AS ENUM (
  'spam_or_advertising',
  'scam_or_phishing',
  'harassment_or_abusive_content',
  'hate_or_threatening_content',
  'copyright_concern',
  'misleading_information',
  'other'
);
CREATE TYPE public.article_report_status AS ENUM ('open', 'reviewed', 'dismissed');

CREATE TABLE app_private.user_roles (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);
ALTER TABLE app_private.user_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.user_roles FROM PUBLIC, anon, authenticated;
CREATE POLICY user_roles_deny_api_access
  ON app_private.user_roles FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE FUNCTION app_private.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM app_private.user_roles AS user_role
    WHERE user_role.user_id = _user_id
      AND user_role.role = _role
      AND _user_id = auth.uid()
  );
$function$;
REVOKE ALL ON FUNCTION app_private.has_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.has_role(uuid, text) TO anon, authenticated;

CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text CHECK (description IS NULL OR length(description) <= 500),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.categories (name, slug, description) VALUES
  ('Stories', 'stories', 'Narrative nonfiction and community stories.'),
  ('Personal Experiences', 'personal-experiences', 'Reflections on life, learning, and growing.'),
  ('Campus Life', 'campus-life', 'People, places, and moments from campus.'),
  ('Opinions', 'opinions', 'Ideas and perspectives from the community.'),
  ('Poetry', 'poetry', 'Poems and other forms of verse.'),
  ('Fiction', 'fiction', 'Original short fiction and imaginative writing.'),
  ('Education', 'education', 'Learning, teaching, and academic life.'),
  ('Technology', 'technology', 'Technology and its effects on our lives.')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE public.favorite_book_categories (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  is_active boolean NOT NULL DEFAULT true,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.favorite_book_categories (slug, name, sort_order) VALUES
  ('novel', 'Novel', 1),
  ('sci_fi', 'Sci-Fi', 2),
  ('psychology', 'Psychology', 3),
  ('philosophy', 'Philosophy', 4),
  ('religion', 'Religion', 5),
  ('other', 'Other', 6)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text CHECK (full_name IS NULL OR length(btrim(full_name)) BETWEEN 1 AND 120),
  username text CHECK (username IS NULL OR username ~ '^[a-z0-9_]{3,30}$'),
  phone_number text CHECK (
    phone_number IS NULL
    OR (left(phone_number, 1) = '+' AND substring(phone_number FROM 2) ~ '^[1-9][0-9]{7,14}$')
  ),
  email text,
  university_college text CHECK (university_college IS NULL OR length(btrim(university_college)) <= 160),
  department text CHECK (department IS NULL OR length(btrim(department)) <= 160),
  favorite_categories text[] NOT NULL DEFAULT '{}',
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_favorite_categories_one_dimensional
    CHECK (array_ndims(favorite_categories) IS NULL OR array_ndims(favorite_categories) = 1),
  CONSTRAINT profiles_favorite_categories_no_nulls
    CHECK (array_position(favorite_categories, NULL) IS NULL)
);

CREATE UNIQUE INDEX profiles_username_lower_unique_idx
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

COMMENT ON COLUMN public.profiles.email IS
  'Private mirror of the verified Supabase Auth email; synchronized by an auth.users trigger.';
COMMENT ON COLUMN public.profiles.phone_number IS
  'Private mirror of the Supabase Auth phone; synchronized after Auth verification.';
COMMENT ON COLUMN public.profiles.favorite_categories IS
  'Array of slugs from favorite_book_categories; distinct from article categories.';

CREATE FUNCTION app_private.create_profile_for_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.profiles (id, email, phone_number)
  VALUES (NEW.id, NEW.email, NEW.phone)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.create_profile_for_auth_user() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app_private.sync_profile_auth_contact()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM pg_catalog.set_config('app.journal_auth_contact_sync', 'on', true);
  INSERT INTO public.profiles (id, email, phone_number)
  VALUES (NEW.id, NEW.email, NEW.phone)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        phone_number = EXCLUDED.phone_number;
  PERFORM pg_catalog.set_config('app.journal_auth_contact_sync', 'off', true);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.sync_profile_auth_contact() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app_private.validate_profile_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  has_invalid_favorite boolean;
  filename text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Profile ownership cannot be changed';
    END IF;

     IF auth.uid() IS NOT NULL
       AND COALESCE(pg_catalog.current_setting('app.journal_auth_contact_sync', true) = 'on', false) = false
       AND (NEW.email IS DISTINCT FROM OLD.email OR NEW.phone_number IS DISTINCT FROM OLD.phone_number) THEN
      RAISE EXCEPTION 'Email and phone changes must be made through verified Supabase Auth';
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

CREATE TRIGGER auth_user_created_profile
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION app_private.create_profile_for_auth_user();

CREATE TRIGGER auth_user_contact_sync
AFTER UPDATE OF email, phone ON auth.users
FOR EACH ROW EXECUTE FUNCTION app_private.sync_profile_auth_contact();

CREATE TRIGGER profiles_validate_write
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.validate_profile_write();

CREATE VIEW public.public_author_profiles
WITH (security_barrier = true)
AS
SELECT
  profile.id,
  profile.username,
  COALESCE(NULLIF(profile.full_name, ''), profile.username) AS display_name,
  profile.university_college,
  profile.department,
  profile.avatar_path
FROM public.profiles AS profile
WHERE profile.username IS NOT NULL;

COMMENT ON VIEW public.public_author_profiles IS
  'Intentional public projection. It omits email, phone number, and reading preferences.';

CREATE TABLE public.articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 180),
  excerpt text CHECK (excerpt IS NULL OR length(excerpt) <= 500),
  content jsonb NOT NULL DEFAULT '{"type":"doc","content":[]}'::jsonb
    CHECK (jsonb_typeof(content) = 'object'),
  cover_image_path text,
  category_id uuid REFERENCES public.categories (id) ON DELETE RESTRICT,
  status public.article_status NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT articles_publication_timestamp_consistent CHECK (
    (status = 'draft' AND published_at IS NULL)
    OR (status IN ('published', 'hidden') AND published_at IS NOT NULL)
  )
);

CREATE INDEX articles_published_at_idx
  ON public.articles (published_at DESC)
  WHERE status = 'published';
CREATE INDEX articles_author_updated_at_idx
  ON public.articles (author_id, updated_at DESC);
CREATE INDEX articles_category_published_idx
  ON public.articles (category_id, published_at DESC)
  WHERE status = 'published';

CREATE FUNCTION app_private.validate_article_write()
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
      IF NEW.title IS DISTINCT FROM OLD.title
         OR NEW.slug IS DISTINCT FROM OLD.slug
         OR NEW.excerpt IS DISTINCT FROM OLD.excerpt
         OR NEW.content IS DISTINCT FROM OLD.content
         OR NEW.cover_image_path IS DISTINCT FROM OLD.cover_image_path
         OR NEW.category_id IS DISTINCT FROM OLD.category_id THEN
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
REVOKE ALL ON FUNCTION app_private.validate_article_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER articles_validate_write
BEFORE INSERT OR UPDATE ON public.articles
FOR EACH ROW EXECUTE FUNCTION app_private.validate_article_write();

CREATE FUNCTION public.moderate_article(_article_id uuid, _action text, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  changed_rows integer;
  next_status public.article_status;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator role required';
  END IF;
  IF _action NOT IN ('hide_article', 'restore_article') THEN
    RAISE EXCEPTION 'Unsupported article moderation action';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'A moderation reason between 3 and 2000 characters is required';
  END IF;

  next_status := CASE _action
    WHEN 'hide_article' THEN 'hidden'::public.article_status
    ELSE 'published'::public.article_status
  END;

  PERFORM pg_catalog.set_config('app.journal_moderation', 'on', true);
  UPDATE public.articles
  SET status = next_status
  WHERE id = _article_id
    AND ((_action = 'hide_article' AND status = 'published')
      OR (_action = 'restore_article' AND status = 'hidden'));
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'Article not found or not in a state that supports this action';
  END IF;

  INSERT INTO public.moderation_actions (actor_id, article_id, action, reason)
  VALUES (auth.uid(), _article_id, _action, btrim(_reason));
  PERFORM pg_catalog.set_config('app.journal_moderation', 'off', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.moderate_article(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderate_article(uuid, text, text) TO authenticated;

CREATE TABLE public.article_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reason public.article_report_reason NOT NULL,
  explanation text CHECK (explanation IS NULL OR length(explanation) <= 2000),
  status public.article_report_status NOT NULL DEFAULT 'open',
  moderation_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (article_id, reporter_id)
);

CREATE INDEX article_reports_status_created_idx
  ON public.article_reports (status, created_at DESC);
CREATE INDEX article_reports_article_created_idx
  ON public.article_reports (article_id, created_at DESC);

CREATE FUNCTION app_private.validate_article_report_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to report an article';
  END IF;
  NEW.reporter_id := auth.uid();
  NEW.status := 'open';
  NEW.moderation_note := NULL;
  NEW.created_at := clock_timestamp();
  NEW.updated_at := NEW.created_at;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_article_report_insert() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app_private.validate_article_report_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.article_id IS DISTINCT FROM OLD.article_id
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
    IF NEW.status NOT IN ('reviewed', 'dismissed') THEN
      RAISE EXCEPTION 'Reports can only be marked reviewed or dismissed';
    END IF;
    IF NEW.moderation_note IS NULL OR length(btrim(NEW.moderation_note)) NOT BETWEEN 3 AND 2000 THEN
      RAISE EXCEPTION 'A moderation note between 3 and 2000 characters is required';
    END IF;
  ELSIF NEW.moderation_note IS DISTINCT FROM OLD.moderation_note THEN
    RAISE EXCEPTION 'A moderation note can only change with a status decision';
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_article_report_update() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  article_id uuid,
  report_id uuid REFERENCES public.article_reports (id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('hide_article', 'restore_article', 'review_report', 'dismiss_report')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (article_id IS NOT NULL OR report_id IS NOT NULL)
);

COMMENT ON COLUMN public.moderation_actions.actor_id IS
  'Auth user UUID snapshot; intentionally has no cascading FK so the audit identity survives account deletion.';
COMMENT ON COLUMN public.moderation_actions.article_id IS
  'Article UUID snapshot; intentionally has no FK so deleting an article does not erase or block its audit history.';

CREATE INDEX moderation_actions_article_created_idx
  ON public.moderation_actions (article_id, created_at DESC);
CREATE INDEX moderation_actions_report_created_idx
  ON public.moderation_actions (report_id, created_at DESC);

CREATE FUNCTION app_private.audit_article_report_update()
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
      WHEN 'reviewed' THEN 'review_report'
      WHEN 'dismissed' THEN 'dismiss_report'
    END;
    INSERT INTO public.moderation_actions (actor_id, article_id, report_id, action, reason)
    VALUES (auth.uid(), NEW.article_id, NEW.id, action_name, btrim(NEW.moderation_note));
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.audit_article_report_update() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER article_reports_validate_insert
BEFORE INSERT ON public.article_reports
FOR EACH ROW EXECUTE FUNCTION app_private.validate_article_report_insert();

CREATE TRIGGER article_reports_validate_update
BEFORE UPDATE ON public.article_reports
FOR EACH ROW EXECUTE FUNCTION app_private.validate_article_report_update();

CREATE TRIGGER article_reports_audit_update
AFTER UPDATE ON public.article_reports
FOR EACH ROW EXECUTE FUNCTION app_private.audit_article_report_update();

CREATE TABLE public.article_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id uuid REFERENCES public.articles (id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  object_path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (split_part(object_path, '/', 1) = owner_id::text),
  CHECK (array_length(string_to_array(object_path, '/'), 1) = 2),
  CHECK (split_part(object_path, '/', 2) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$'),
  CHECK (position('..' IN split_part(object_path, '/', 2)) = 0)
);

CREATE INDEX article_media_article_idx ON public.article_media (article_id);

CREATE FUNCTION app_private.validate_article_media_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authentication is required to add article media';
    END IF;
    NEW.owner_id := auth.uid();
    IF NEW.article_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = NEW.article_id AND article.author_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Media can only be attached to the member own article';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.object_path IS DISTINCT FROM OLD.object_path
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Article media identity and storage path are immutable';
    END IF;
    IF NEW.article_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = NEW.article_id AND article.author_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Media can only be attached to the member own article';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.validate_article_media_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER article_media_validate_write
BEFORE INSERT OR UPDATE ON public.article_media
FOR EACH ROW EXECUTE FUNCTION app_private.validate_article_media_write();

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorite_book_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.article_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.article_media ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.categories,
  public.favorite_book_categories,
  public.profiles,
  public.articles,
  public.article_reports,
  public.moderation_actions,
  public.article_media
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.categories, public.favorite_book_categories TO anon, authenticated;
GRANT INSERT, UPDATE ON public.categories, public.favorite_book_categories TO authenticated;

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, username, university_college, department, favorite_categories, avatar_path)
  ON public.profiles TO authenticated;

GRANT SELECT (
  id, author_id, title, slug, excerpt, content, cover_image_path,
  category_id, status, published_at, created_at, updated_at
) ON public.articles TO anon, authenticated;
GRANT INSERT (author_id, title, slug, excerpt, content, cover_image_path, category_id, status)
  ON public.articles TO authenticated;
GRANT UPDATE (title, slug, excerpt, content, cover_image_path, category_id, status)
  ON public.articles TO authenticated;
GRANT DELETE ON public.articles TO authenticated;

GRANT INSERT (article_id, reason, explanation) ON public.article_reports TO authenticated;
GRANT SELECT ON public.article_reports TO authenticated;
GRANT UPDATE (status, moderation_note) ON public.article_reports TO authenticated;

GRANT SELECT ON public.moderation_actions TO authenticated;

GRANT SELECT ON public.article_media TO anon, authenticated;
GRANT INSERT (article_id, object_path) ON public.article_media TO authenticated;
GRANT UPDATE (article_id) ON public.article_media TO authenticated;
GRANT DELETE ON public.article_media TO authenticated;

REVOKE ALL ON public.public_author_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_author_profiles TO anon, authenticated;

CREATE POLICY categories_read_active_or_admin
  ON public.categories FOR SELECT TO anon, authenticated
  USING (is_active OR app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY categories_admin_insert
  ON public.categories FOR INSERT TO authenticated
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY categories_admin_update
  ON public.categories FOR UPDATE TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'))
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY favorite_book_categories_read_active_or_admin
  ON public.favorite_book_categories FOR SELECT TO anon, authenticated
  USING (is_active OR app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY favorite_book_categories_admin_insert
  ON public.favorite_book_categories FOR INSERT TO authenticated
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY favorite_book_categories_admin_update
  ON public.favorite_book_categories FOR UPDATE TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'))
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY profiles_read_own
  ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid());
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY articles_read_published_owner_or_admin
  ON public.articles FOR SELECT TO anon, authenticated
  USING (
    status = 'published'
    OR author_id = auth.uid()
    OR app_private.has_role(auth.uid(), 'admin')
  );
CREATE POLICY articles_insert_own
  ON public.articles FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid() AND status IN ('draft', 'published'));
CREATE POLICY articles_update_own
  ON public.articles FOR UPDATE TO authenticated
  USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid() AND status IN ('draft', 'published'));
CREATE POLICY articles_delete_own
  ON public.articles FOR DELETE TO authenticated
  USING (author_id = auth.uid());

CREATE POLICY article_reports_insert_published
  ON public.article_reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = article_id AND article.status = 'published'
    )
  );
CREATE POLICY article_reports_admin_read
  ON public.article_reports FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));
CREATE POLICY article_reports_admin_update
  ON public.article_reports FOR UPDATE TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'))
  WITH CHECK (app_private.has_role(auth.uid(), 'admin'));

CREATE POLICY moderation_actions_admin_read
  ON public.moderation_actions FOR SELECT TO authenticated
  USING (app_private.has_role(auth.uid(), 'admin'));

CREATE POLICY article_media_read_owner_published_or_admin
  ON public.article_media FOR SELECT TO anon, authenticated
  USING (
    owner_id = auth.uid()
    OR app_private.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.articles AS article
      WHERE article.id = article_id AND article.status = 'published'
    )
  );
CREATE POLICY article_media_insert_own
  ON public.article_media FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());
CREATE POLICY article_media_update_own
  ON public.article_media FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());
CREATE POLICY article_media_delete_own
  ON public.article_media FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
  ('article-images', 'article-images', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
ON CONFLICT (id) DO NOTHING;

DO $block$
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'avatars'
      AND (name <> 'avatars' OR public IS DISTINCT FROM false
        OR file_size_limit IS DISTINCT FROM 5242880
        OR allowed_mime_types IS DISTINCT FROM ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[])
  ) OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'avatars') THEN
    RAISE EXCEPTION 'Existing avatars bucket has unexpected settings; review it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'article-images'
      AND (name <> 'article-images' OR public IS DISTINCT FROM false
        OR file_size_limit IS DISTINCT FROM 10485760
        OR allowed_mime_types IS DISTINCT FROM ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[])
  ) OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'article-images') THEN
    RAISE EXCEPTION 'Existing article-images bucket has unexpected settings; review it before applying this migration';
  END IF;
END;
$block$;

-- Supabase Storage owns this table and provisions it with RLS enabled.
GRANT SELECT ON storage.objects TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON storage.objects TO authenticated;

CREATE POLICY avatars_read_own_or_public_profile
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR name IN (
        SELECT author_profile.avatar_path
        FROM public.public_author_profiles AS author_profile
        WHERE author_profile.avatar_path IS NOT NULL
      )
    )
  );
CREATE POLICY avatars_insert_own
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
CREATE POLICY avatars_update_own
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
CREATE POLICY avatars_delete_own
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY article_images_read_owner_published_or_admin
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'article-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR name IN (SELECT media.object_path FROM public.article_media AS media)
    )
  );
CREATE POLICY article_images_insert_own
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
CREATE POLICY article_images_update_own
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'article-images' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (
    bucket_id = 'article-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND COALESCE(metadata ->> 'mimetype', '') IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  );
CREATE POLICY article_images_delete_own
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'article-images' AND (storage.foldername(name))[1] = auth.uid()::text);