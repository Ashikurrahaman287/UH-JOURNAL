import { createClient } from "@supabase/supabase-js";
import { getSiteOrigin, methodNotAllowed, type VercelRequest, type VercelResponse } from "../server/seo.js";

const pageSize = 1000;
const maximumUrls = 50000;

type ArticleSitemapRow = { slug: string; published_at: string };
type CategorySitemapRow = { slug: string };
type AuthorSitemapRow = { username: string };

function escapeXml(value: string) {
  const replacements: Record<string, string> = {
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  };
  return value.replace(/[<>&'\"]/g, (character) => replacements[character] ?? character);
}

export default async function handler(request: VercelRequest, response: VercelResponse) {
  if (request.method && request.method !== "GET" && request.method !== "HEAD") {
    methodNotAllowed(response);
    return;
  }

  const siteOrigin = getSiteOrigin();
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY;
  if (!siteOrigin || !supabaseUrl || !supabaseKey) {
    response.status(503).send("Set SITE_URL and the Journal Supabase URL/key to generate the sitemap.");
    return;
  }

  let supabase: ReturnType<typeof createClient>;
  try {
    const parsedSupabaseUrl = new URL(supabaseUrl);
    if (parsedSupabaseUrl.protocol !== "https:" && parsedSupabaseUrl.protocol !== "http:") {
      throw new Error("Invalid Supabase URL protocol");
    }
    supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  } catch {
    response.status(503).send("The Journal Supabase URL is invalid.");
    return;
  }
  const urls: { location: string; modified?: string }[] = [
    { location: `${siteOrigin}/` },
    { location: `${siteOrigin}/articles` },
    { location: `${siteOrigin}/categories` },
  ];

  try {
    for (let offset = 0; offset < maximumUrls; offset += pageSize) {
      const { data, error } = await supabase
        .from("articles")
        .select("slug,published_at")
        .eq("status", "published")
        .order("published_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as ArticleSitemapRow[];
      for (const article of rows) {
        urls.push({
          location: `${siteOrigin}/articles/${encodeURIComponent(article.slug)}`,
          modified: article.published_at,
        });
      }
      if (rows.length < pageSize || urls.length >= maximumUrls) break;
    }

    const { data: categories, error: categoryError } = await supabase
      .from("categories")
      .select("slug")
      .eq("is_active", true)
      .limit(1000);
    if (categoryError) throw categoryError;
    for (const category of (categories ?? []) as unknown as CategorySitemapRow[]) {
      urls.push({ location: `${siteOrigin}/categories/${encodeURIComponent(category.slug)}` });
    }

    for (let offset = 0; offset < maximumUrls; offset += pageSize) {
      const { data, error } = await supabase
        .from("public_author_profiles")
        .select("username")
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as AuthorSitemapRow[];
      for (const author of rows) {
        urls.push({ location: `${siteOrigin}/authors/${encodeURIComponent(author.username)}` });
      }
      if (rows.length < pageSize || urls.length >= maximumUrls) break;
    }
  } catch {
    response.status(502).send("Published Journal pages could not be loaded for the sitemap.");
    return;
  }

  const urlEntries = urls.slice(0, maximumUrls).map((entry) => `  <url><loc>${escapeXml(entry.location)}</loc>${entry.modified ? `<lastmod>${escapeXml(entry.modified)}</lastmod>` : ""}</url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join("\n")}\n</urlset>`;
  response.setHeader("Content-Type", "application/xml; charset=utf-8");
  response.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  response.status(200).send(xml);
}