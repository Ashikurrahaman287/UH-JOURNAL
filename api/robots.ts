import { getSiteOrigin, methodNotAllowed, type VercelRequest, type VercelResponse } from "../server/seo.js";

export default function handler(request: VercelRequest, response: VercelResponse) {
  if (request.method && request.method !== "GET" && request.method !== "HEAD") {
    methodNotAllowed(response);
    return;
  }

  const siteOrigin = getSiteOrigin();
  const lines = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /profile",
    "Disallow: /write",
    "Disallow: /login",
    "Disallow: /signup",
    "Disallow: /reset-password",
  ];
  if (siteOrigin) lines.push(`Sitemap: ${siteOrigin}/sitemap.xml`);

  response.setHeader("Content-Type", "text/plain; charset=utf-8");
  response.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  response.status(200).send(`${lines.join("\n")}\n`);
}