import type { VercelRequest, VercelResponse } from "../../server/seo.js";
import {
  getAdminAuthConfig,
  isAuthorizedAdminEmail,
} from "../../server/admin-auth.js";

type RequestBody = { email?: unknown };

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
    respond(response, 503, { error: "Administrator account provisioning is not configured." });
    return;
  }

  const body = request.body as RequestBody | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isAuthorizedAdminEmail(email)) {
    respond(response, 401, { error: "This email address is not authorized for administrator sign-in." });
    return;
  }

  try {
    const { error } = await config.serviceClient.auth.admin.createUser({
      email,
      email_confirm: false,
    });
    const accountAlreadyExists = error?.code === "email_exists"
      || error?.code === "user_already_exists"
      || error?.message === "User already registered";
    if (error && !accountAlreadyExists) {
      console.error("Supabase could not prepare the allowlisted administrator account.", error.code ?? error.message);
      respond(response, 502, {
        error: `Supabase could not prepare the administrator account${error.code ? ` (${error.code})` : ""}.`,
      });
      return;
    }

    respond(response, 200, { ready: true });
  } catch (error) {
    console.error(
      "Administrator account provisioning request failed.",
      error instanceof Error ? error.message : "Unknown error",
    );
    respond(response, 503, { error: "Administrator account provisioning is temporarily unavailable." });
  }
}
