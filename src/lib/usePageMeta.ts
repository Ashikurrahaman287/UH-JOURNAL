import { useEffect } from "react";
import { env } from "./env";

type PageMeta = {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: "website" | "article";
  noIndex?: boolean;
};

function setMeta(attribute: "name" | "property", key: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    document.head.append(tag);
  }
  tag.content = content;
}

function removeMeta(attribute: "name" | "property", key: string) {
  document.head.querySelector(`meta[${attribute}="${key}"]`)?.remove();
}

export function usePageMeta({ title, description, path, image, type = "website", noIndex = false }: PageMeta) {
  useEffect(() => {
    const fullTitle = title === "Undergraduate Hub Journal" ? title : `${title} | Undergraduate Hub Journal`;
    document.title = fullTitle;
    setMeta("name", "description", description);
    setMeta("name", "robots", noIndex ? "noindex,follow" : "index,follow");
    setMeta("property", "og:title", fullTitle);
    setMeta("property", "og:description", description);
    setMeta("property", "og:site_name", "Undergraduate Hub Journal");
    setMeta("property", "og:type", type);
    setMeta("name", "twitter:card", image ? "summary_large_image" : "summary");
    if (image) {
      setMeta("property", "og:image", image);
      setMeta("name", "twitter:image", image);
    } else {
      removeMeta("property", "og:image");
      removeMeta("name", "twitter:image");
    }

    const canonical = env.siteUrl ? new URL(path, `${env.siteUrl}/`).toString() : "";
    let canonicalTag = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      if (!canonicalTag) {
        canonicalTag = document.createElement("link");
        canonicalTag.rel = "canonical";
        document.head.append(canonicalTag);
      }
      canonicalTag.href = canonical;
      setMeta("property", "og:url", canonical);
    } else {
      canonicalTag?.remove();
      removeMeta("property", "og:url");
    }
  }, [description, image, noIndex, path, title, type]);
}