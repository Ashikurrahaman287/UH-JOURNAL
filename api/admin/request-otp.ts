import { createClient } from "@supabase/supabase-js";
import {
  encryptSession,
  getAdminAuthConfig,
  isAuthorizedAdminEmail,
  newChallengeId,
} from "../../server/admin-auth";
import type { VercelRequest, VercelResponse } from "../../server/seo";

type RequestBody = { email?: unknown; password?: unknown };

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
    respond(response, 503, { error: "Administrator authentication is not configured." });
    return;
  }

  const body = request.body as RequestBody | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || password.length < 1 || password.length > 1024 || !isAuthorizedAdminEmail(email)) {
    respond(response, 401, { error: "Administrator credentials could not be verified." });
    return;
  }

  try {
    const authClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: authData, error: authError } = await authClient.auth.signInWithPassword({ email, password });
    if (authError || !authData.user || !authData.session || !isAuthorizedAdminEmail(authData.user.email ?? "")) {
      respond(response, 401, { error: "Administrator credentials could not be verified." });
      return;
    }

    const recentChallenge = await config.serviceClient
      .from("admin_auth_challenges")
      .select("id,created_at")
      .eq("email", email)
      .is("consumed_at", null)
      .gt("created_at", new Date(Date.now() - 60_000).toISOString())
      .limit(1)
      .maybeSingle();
    if (recentChallenge.error) {
      respond(response, 503, { error: "Administrator verification could not be started." });
      return;
    }
    if (recentChallenge.data) {
      respond(response, 429, { error: "A verification code was sent recently. Check your email before requesting another." });
      return;
    }

    const { error: clearError } = await config.serviceClient
      .from("admin_auth_challenges")
      .delete()
      .eq("email", email)
      .is("consumed_at", null);
    if (clearError) {
      respond(response, 503, { error: "Administrator verification could not be started." });
      return;
    }

    const challengeId = newChallengeId();
    const { error: insertError } = await config.serviceClient
      .from("admin_auth_challenges")
      .insert({
        id: challengeId,
        email,
        encrypted_session: encryptSession(authData.session, config.encryptionKey),
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
    if (insertError) {
      respond(response, 503, { error: "Administrator verification could not be started." });
      return;
    }

    const otpClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error: otpError } = await otpClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (otpError) {
      await config.serviceClient.from("admin_auth_challenges").delete().eq("id", challengeId);
      respond(response, 502, { error: "The verification email could not be sent. Please try again later." });
      return;
    }

    respond(response, 200, { challengeId, message: "Check your authorized administrator email for a verification code." });
  } catch {
    respond(response, 503, { error: "Administrator verification is temporarily unavailable." });
  }
}
