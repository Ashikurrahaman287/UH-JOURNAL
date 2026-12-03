import { createClient } from "@supabase/supabase-js";

type AdminAuthSession = {
  session_id: string;
  user_id: string;
  created_at: string;
  expires_at: string;
};

type AdminAuthDatabase = {
  public: {
    Tables: {
      admin_auth_sessions: {
        Row: AdminAuthSession;
        Insert: AdminAuthSession;
        Update: Partial<AdminAuthSession>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      activate_admin_session: {
        Args: { _session_id: string; _user_id: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export const authorizedAdminEmails = new Set([
  "ashik@undergraduatehub.com",
  "jannat@undergraduatehub.com",
  "nishuthetomlover@gmail.com",
  "undergraduate.hub.2026@gmail.com",
]);

export function getAdminAuthConfig() {
  const url = process.env.SUPABASE_URL?.trim()
    || process.env.VITE_SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.VITE_SUPABASE_ANON_KEY?.trim();
  const serverKey = process.env.SUPABASE_SECRET_KEY?.trim()
    || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !publishableKey || !serverKey) return null;
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") return null;
  } catch {
    return null;
  }

  return {
    url,
    publishableKey,
    serviceClient: createClient<AdminAuthDatabase>(url, serverKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  };
}

export function isAuthorizedAdminEmail(email: string) {
  return authorizedAdminEmails.has(email.trim().toLowerCase());
}

export function getSessionId(accessToken: string) {
  const tokenParts = accessToken.split(".");
  if (tokenParts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(tokenParts[1], "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof claims.session_id === "string" && /^[0-9a-f-]{36}$/i.test(claims.session_id)
      ? claims.session_id
      : null;
  } catch {
    return null;
  }
}
