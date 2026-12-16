import { createClient } from "@supabase/supabase-js";
import { getPublishedArticleBySlug, getPublishedArticles } from "../../src/lib/journal.js";
import { getSiteOrigin, methodNotAllowed, type VercelRequest, type VercelResponse } from "../../server/seo.js";

type PartnerRequest = VercelRequest & {
  query?: Record<string, string | string[] | undefined>;
};

const maximumLimit = 6;
const maximumOffset = 100000;

function setPublicHeaders(response: VercelResponse) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  response.setHeader("Access-Control-Max-Age", "86400");
  response.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=300");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

function sendJson(response: VercelResponse, status: number, body: unknown) {
  response.status(status).send(JSON.stringify(body));
}

function parseInteger(value: string | null, fallback: number, minimum: number, maximum: number) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

function makeImageUrlsPublic(value: unknown, imageUrls: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => makeImageUrlsPublic(item, imageUrls));
  if (!value || typeof value !== "object") return value;

  const node = value as Record<string, unknown>;
  const result = Object.fromEntries(
    Object.entries(node).map(([key, item]) => [key, makeImageUrlsPublic(item, imageUrls)]),
  );
  if (node.type === "image" && node.attrs && typeof node.attrs === "object" && !Array.isArray(node.attrs)) {
    const attrs = { ...(node.attrs as Record<string, unknown>) };
    const path = typeof attrs.storagePath === "string"
      ? attrs.storagePath
      : typeof attrs.src === "string" ? attrs.src : null;
    delete attrs.storagePath;
    if (path && imageUrls[path]) attrs.src = imageUrls[path];
    else delete attrs.src;
    result.attrs = attrs;
  }
  return result;
}

export default async function handler(request: PartnerRequest, response: VercelResponse) {
  setPublicHeaders(response);

  if (request.method === "OPTIONS") {
    response.status(204).send("");
    return;
  }
  if (request.method && request.method !== "GET" && request.method !== "HEAD") {
    methodNotAllowed(response);
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    sendJson(response, 503, { error: "The public article API is not configured." });
    return;
  }

  let supabase: ReturnType<typeof createClient>;
  try {
    const parsedUrl = new URL(supabaseUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error("Invalid Supabase URL protocol");
    }
    supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  } catch (error) {
    console.error("Partner articles API configuration is invalid:", error);
    sendJson(response, 503, { error: "The public article API is not configured correctly." });
    return;
  }

  const slugValue = request.query?.slug;
  if (Array.isArray(slugValue)) {
    sendJson(response, 400, { error: "Provide at most one article slug." });
    return;
  }

  try {
    const siteOrigin = getSiteOrigin();
    if (slugValue !== undefined) {
      if (!slugValue || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugValue) || slugValue.length > 180) {
        sendJson(response, 400, { error: "Provide a valid article slug." });
        return;
      }

      const article = await getPublishedArticleBySlug(supabase, slugValue);
      if (!article) {
        sendJson(response, 404, { error: "Published article not found." });
        return;
      }

      const { image_urls: imageUrls, content, ...publicArticle } = article;
      sendJson(response, 200, {
        data: {
          ...publicArticle,
          image_url: article.cover_image_url,
          url: siteOrigin ? `${siteOrigin}/articles/${encodeURIComponent(article.slug)}` : null,
          content: makeImageUrlsPublic(content, imageUrls),
        },
      });
      return;
    }

    const limitValue = request.query?.limit;
    const offsetValue = request.query?.offset;
    if (Array.isArray(limitValue) || Array.isArray(offsetValue)) {
      sendJson(response, 400, { error: "Provide at most one limit and offset value." });
      return;
    }

    const limit = parseInteger(limitValue ?? null, 6, 1, maximumLimit);
    const offset = parseInteger(offsetValue ?? null, 0, 0, maximumOffset);
    if (limit === null || offset === null) {
      sendJson(response, 400, {
        error: `Use limit from 1 to ${maximumLimit} and offset from 0 to ${maximumOffset}.`,
      });
      return;
    }

    const page = await getPublishedArticles(supabase, { limit, offset });
    sendJson(response, 200, {
      data: page.articles.map((article) => ({
        ...article,
        image_url: article.cover_image_url,
        url: siteOrigin ? `${siteOrigin}/articles/${encodeURIComponent(article.slug)}` : null,
      })),
      pagination: {
        limit,
        offset,
        hasMore: page.hasMore,
        nextOffset: page.hasMore ? offset + limit : null,
      },
    });
  } catch (error) {
    console.error("Partner articles API request failed:", error);
    sendJson(response, 502, { error: "Published articles could not be loaded." });
    return;
  }
}
