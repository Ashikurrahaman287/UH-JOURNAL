-- Public search remains subject to the existing article RLS policies.

ALTER TABLE public.articles
  ADD COLUMN search_document tsvector GENERATED ALWAYS AS (
    to_tsvector('simple'::regconfig, coalesce(title, '') || ' ' || coalesce(excerpt, ''))
  ) STORED;

CREATE INDEX articles_published_search_document_idx
  ON public.articles USING gin (search_document)
  WHERE status = 'published';

GRANT SELECT (search_document) ON public.articles TO anon, authenticated;

CREATE FUNCTION public.search_published_articles(
  _query text DEFAULT NULL,
  _category_slug text DEFAULT NULL,
  _author_id uuid DEFAULT NULL,
  _exclude_slug text DEFAULT NULL,
  _offset integer DEFAULT 0,
  _limit integer DEFAULT 12
)
RETURNS TABLE (
  id uuid,
  author_id uuid,
  title text,
  slug text,
  excerpt text,
  cover_image_path text,
  category_id uuid,
  category_name text,
  category_slug text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    article.id,
    article.author_id,
    article.title,
    article.slug,
    article.excerpt,
    article.cover_image_path,
    article.category_id,
    category.name,
    category.slug,
    article.published_at
  FROM public.articles AS article
  LEFT JOIN public.categories AS category ON category.id = article.category_id
  WHERE article.status = 'published'
    AND (_category_slug IS NULL OR category.slug = _category_slug AND category.is_active)
    AND (_author_id IS NULL OR article.author_id = _author_id)
    AND (_exclude_slug IS NULL OR article.slug <> _exclude_slug)
    AND (
      NULLIF(btrim(_query), '') IS NULL
      OR article.search_document @@ websearch_to_tsquery('simple'::regconfig, btrim(_query))
    )
  ORDER BY article.published_at DESC, article.id DESC
  LIMIT LEAST(GREATEST(COALESCE(_limit, 12), 1), 25)
  OFFSET LEAST(GREATEST(COALESCE(_offset, 0), 0), 100000);
$function$;
REVOKE ALL ON FUNCTION public.search_published_articles(text, text, uuid, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_published_articles(text, text, uuid, text, integer, integer)
  TO anon, authenticated;

CREATE POLICY article_images_read_published_covers
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'article-images'
    AND EXISTS (
      SELECT 1
      FROM public.articles AS article
      WHERE article.cover_image_path = storage.objects.name
        AND article.status = 'published'
    )
  );