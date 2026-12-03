import { createClient } from "@supabase/supabase-js";
import { getAdminAuthConfig, getSessionId, isAuthorizedAdminEmail } from "../../server/admin-auth.js";
import type { VercelRequest, VercelResponse } from "../../server/seo.js";

function respond(response: VercelResponse, status: number, body: Record<string, unknown>) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.status(status).send(JSON.stringify(body));
}

export default async function handler(request: VercelRequest, response: VercelResponse) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    response.status(405).send("Method not allowed");
    return;
  }
  const config = getAdminAuthConfig();
  if (!config) {
    respond(response, 503, { error: "Administrator session service is not configured." });
    return;
  }
  const header = request.headers?.authorization;
  const authorization = Array.isArray(header) ? header[0] : header;
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    respond(response, 401, { error: "An administrator session is required." });
    return;
  }

  try {
    const authClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error: userError } = await authClient.auth.getUser(token);
    if (userError || !data.user || !isAuthorizedAdminEmail(data.user.email ?? "")) {
      respond(response, 401, { error: "Administrator session could not be verified." });
      return;
    }

    const sessionId = getSessionId(token);
    if (sessionId) {
      const { error: revokeError } = await config.serviceClient
        .from("admin_auth_sessions")
        .delete()
        .eq("session_id", sessionId)
        .eq("user_id", data.user.id);
      if (revokeError) {
        respond(response, 503, { error: "The administrator session could not be revoked." });
        return;
      }
    }
    respond(response, 200, { revoked: true });
  } catch {
    respond(response, 503, { error: "The administrator session could not be revoked." });
  }
}
