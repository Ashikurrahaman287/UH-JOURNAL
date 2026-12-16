export type VercelRequest = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
};

export type VercelResponse = {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => VercelResponse;
  send: (body: string) => void;
};

export function getSiteOrigin() {
  const configured = process.env.SITE_URL?.trim()
    || process.env.VITE_SITE_URL?.trim();
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function methodNotAllowed(response: VercelResponse) {
  response.setHeader("Allow", "GET, HEAD");
  response.status(405).send("Method not allowed");
}