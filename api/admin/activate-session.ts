import { createClient } from "@supabase/supabase-js";
import {
  getAdminAuthConfig,
  getSessionId,
  isAuthorizedAdminEmail,
} from "../../server/admin-auth.js";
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
    respond(response, 503, { error: "Administrator access is not configured." });
    return;
  }

  const authorizationHeader = request.headers?.authorization;
  const authorization = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken || accessToken.length > 8192) {
    respond(response, 401, { error: "A valid administrator sign-in is required." });
    return;
  }

  try {
    const authClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error: userError } = await authClient.auth.getUser(accessToken);
    if (userError || !data.user || !isAuthorizedAdminEmail(data.user.email ?? "")) {
      respond(response, 403, { error: "This account is not authorized for administrator access." });
      return;
    }

    const sessionId = getSessionId(accessToken);
    if (!sessionId) {
      respond(response, 401, { error: "The administrator session could not be verified." });
      return;
    }

    const { data: activated, error: activationError } = await config.serviceClient.rpc(
      "activate_admin_session",
      { _session_id: sessionId, _user_id: data.user.id },
    );
    if (activationError) {
      respond(response, 503, { error: "Administrator access could not be activated." });
      return;
    }
    if (activated !== true) {
      respond(response, 403, { error: "This account is not assigned administrator access." });
      return;
    }

    respond(response, 200, { activated: true });
  } catch {
    respond(response, 503, { error: "Administrator access could not be activated." });
  }
}
