import type { SupabaseClient } from "@supabase/supabase-js";

export type PublicAuthor = {
  id: string;
  username: string;
  display_name: string;
  university_college: string | null;
  department: string | null;
  avatar_path: string | null;
  avatar_url: string | null;
};

export type ArticleSummary = {
  id: string;
  author_id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  cover_image_path: string | null;
  cover_image_url: string | null;
  category_id: string | null;
  category_name: string | null;
  category_slug: string | null;
  published_at: string;
  author: PublicAuthor | null;
};

export type ArticleDetail = ArticleSummary & {
  content: unknown;
  image_urls: Record<string, string>;
};

export type ArticleFilters = {
  query?: string | null;
  categorySlug?: string | null;
  authorId?: string | null;
  excludeSlug?: string | null;
  offset?: number;
  limit?: number;
};

export type ArticlePage = { articles: ArticleSummary[]; hasMore: boolean };
export type ArticleCategory = { id: string; name: string; slug: string; description: string | null };

type ArticleRow = Omit<ArticleSummary, "cover_image_url" | "author">;
type AuthorRow = Omit<PublicAuthor, "avatar_url">;

async function createSignedUrlMap(client: SupabaseClient, bucket: string, paths: (string | null | undefined)[]) {
  const uniquePaths = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (uniquePaths.length === 0) return new Map<string, string>();

  try {
    const { data, error } = await client.storage.from(bucket).createSignedUrls(uniquePaths, 60 * 60 * 24);
    if (error || !data) return new Map<string, string>();
    return new Map(
      data.flatMap((item) => item.signedUrl ? [[item.path, item.signedUrl] as [string, string]] : []),
    );
  } catch {
    return new Map<string, string>();
  }
}

export async function getArticleCategories(client: SupabaseClient): Promise<ArticleCategory[]> {
  const { data, error } = await client
    .from("categories")
    .select("id,name,slug,description")
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error("Article categories could not be loaded.");
  return (data ?? []) as ArticleCategory[];
}

export async function getPublishedArticles(
  client: SupabaseClient,
  filters: ArticleFilters = {},
): Promise<ArticlePage> {
  const limit = Math.min(Math.max(filters.limit ?? 12, 1), 24);
  const query = filters.query?.trim().slice(0, 100) || null;
  const { data, error } = await client.rpc("search_published_articles", {
    _query: query,
    _category_slug: filters.categorySlug || null,
    _author_id: filters.authorId || null,
    _exclude_slug: filters.excludeSlug || null,
    _offset: Math.max(filters.offset ?? 0, 0),
    _limit: limit + 1,
  });
  if (error) throw new Error("Published articles could not be loaded. Check that the latest Journal migrations are applied.");

  const rows = ((data ?? []) as ArticleRow[]);
  const hasMore = rows.length > limit;
  const visibleRows = rows.slice(0, limit);
  const authorIds = [...new Set(visibleRows.map((article) => article.author_id))];
  let authorRows: AuthorRow[] = [];

  if (authorIds.length > 0) {
    const { data: authors, error: authorError } = await client
      .from("public_author_profiles")
      .select("id,username,display_name,university_college,department,avatar_path")
      .in("id", authorIds);
    if (authorError) throw new Error("Public author details could not be loaded.");
    authorRows = (authors ?? []) as AuthorRow[];
  }

  const authorById = new Map(authorRows.map((author) => [author.id, author]));
  const avatarPaths = authorRows.map((author) => author.avatar_path);
  const coverPaths = visibleRows.map((article) => article.cover_image_path);
  const [avatarUrls, coverUrls] = await Promise.all([
    createSignedUrlMap(client, "avatars", avatarPaths),
    createSignedUrlMap(client, "article-images", coverPaths),
  ]);

  return {
    articles: visibleRows.map((article) => {
      const author = authorById.get(article.author_id);
      return {
        ...article,
        cover_image_url: article.cover_image_path ? coverUrls.get(article.cover_image_path) ?? null : null,
        author: author ? { ...author, avatar_url: author.avatar_path ? avatarUrls.get(author.avatar_path) ?? null : null } : null,
      };
    }),
    hasMore,
  };
}

export async function getPublishedArticleBySlug(client: SupabaseClient, slug: string): Promise<ArticleDetail | null> {
  const { data, error } = await client
    .from("articles")
    .select("id,author_id,title,slug,excerpt,content,cover_image_path,category_id,published_at")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) throw new Error("This published article could not be loaded.");
  if (!data) return null;

  const row = data as ArticleRow & { content: unknown };
  const [authorResult, categoryResult, mediaResult] = await Promise.all([
    client.from("public_author_profiles")
      .select("id,username,display_name,university_college,department,avatar_path")
      .eq("id", row.author_id)
      .maybeSingle(),
    row.category_id
      ? client.from("categories").select("id,name,slug,description").eq("id", row.category_id).eq("is_active", true).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from("article_media").select("object_path").eq("article_id", row.id),
  ]);

  const author = authorResult.data as AuthorRow | null;
  const mediaPaths = mediaResult.error ? [] : (mediaResult.data ?? []).map((item) => item.object_path as string);
  const [avatarUrls, imageUrls] = await Promise.all([
    createSignedUrlMap(client, "avatars", [author?.avatar_path]),
    createSignedUrlMap(client, "article-images", [row.cover_image_path, ...mediaPaths]),
  ]);

  return {
    ...row,
    category_name: categoryResult.data?.name ?? null,
    category_slug: categoryResult.data?.slug ?? null,
    cover_image_url: row.cover_image_path ? imageUrls.get(row.cover_image_path) ?? null : null,
    author: author
      ? { ...author, avatar_url: author.avatar_path ? avatarUrls.get(author.avatar_path) ?? null : null }
      : null,
    image_urls: Object.fromEntries(imageUrls),
  };
}

export async function getPublicAuthor(client: SupabaseClient, username: string): Promise<PublicAuthor | null> {
  const { data, error } = await client
    .from("public_author_profiles")
    .select("id,username,display_name,university_college,department,avatar_path")
    .eq("username", username.toLowerCase())
    .maybeSingle();
  if (error) throw new Error("This public author profile could not be loaded.");
  if (!data) return null;

  const author = data as AuthorRow;
  const urls = await createSignedUrlMap(client, "avatars", [author.avatar_path]);
  return { ...author, avatar_url: author.avatar_path ? urls.get(author.avatar_path) ?? null : null };
}