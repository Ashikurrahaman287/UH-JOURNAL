import type { SupabaseClient } from "@supabase/supabase-js";

export const articleImageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export const maximumArticleImageBytes = 10 * 1024 * 1024;
export const maximumArticleContentCharacters = 1_000_000;

export function createArticleSlug(title: string) {
  const base = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160)
    .replace(/-+$/g, "");
  return `${base || "article"}-${crypto.randomUUID().slice(0, 8)}`;
}

export function validateArticleImage(file: File) {
  if (!articleImageTypes[file.type]) return "Choose a JPEG, PNG, WebP, or AVIF image.";
  if (file.size > maximumArticleImageBytes) return "Article images must be 10 MB or smaller.";
  return null;
}

export async function getSignedArticleImageUrls(client: SupabaseClient, paths: string[]) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  if (uniquePaths.length === 0) return {} as Record<string, string>;
  const { data, error } = await client.storage.from("article-images").createSignedUrls(uniquePaths, 60 * 60);
  if (error || !data) throw new Error("Article images could not be prepared for preview.");
  return Object.fromEntries(data.flatMap((item) => item.signedUrl ? [[item.path, item.signedUrl] as [string, string]] : []));
}