import { createClient } from "@supabase/supabase-js";
import {
  decryptSession,
  getAdminAuthConfig,
  getSessionId,
  isAuthorizedAdminEmail,
  type AuthChallenge,
} from "../../server/admin-auth";
import type { VercelRequest, VercelResponse } from "../../server/seo";

type RequestBody = { challengeId?: unknown; otp?: unknown };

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
  const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
  const otp = typeof body?.otp === "string" ? body.otp.trim() : "";
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{8}$/.test(otp)) {
    respond(response, 400, { error: "Enter the eight-digit verification code." });
    return;
  }

  try {
    const { data, error: challengeError } = await config.serviceClient
      .from("admin_auth_challenges")
      .select("id,email,encrypted_session,attempts,expires_at,consumed_at")
      .eq("id", challengeId)
      .maybeSingle();
    const challenge = data as AuthChallenge | null;
    if (challengeError || !challenge || challenge.consumed_at
      || Date.parse(challenge.expires_at) <= Date.now()
      || challenge.attempts >= 5
      || !isAuthorizedAdminEmail(challenge.email)) {
      respond(response, 401, { error: "The verification code is invalid or expired. Request a new code." });
      return;
    }

    const otpClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: otpData, error: otpError } = await otpClient.auth.verifyOtp({
      email: challenge.email,
      token: otp,
      type: "email",
    });
    if (otpError || !otpData.user
      || !isAuthorizedAdminEmail(otpData.user.email ?? "")
      || otpData.user.email?.toLowerCase() !== challenge.email) {
      const { error: attemptError } = await config.serviceClient.rpc(
        "admin_update_auth_challenge",
        { _challenge_id: challenge.id, _otp_valid: false },
      );
      if (attemptError) {
        respond(response, 503, { error: "Administrator verification is temporarily unavailable." });
        return;
      }
      respond(response, 401, { error: "The verification code is invalid or expired. Request a new code." });
      return;
    }

    const { data: accepted, error: attemptError } = await config.serviceClient.rpc(
      "admin_update_auth_challenge",
      { _challenge_id: challenge.id, _otp_valid: true },
    );
    if (attemptError) {
      respond(response, 503, { error: "Administrator verification is temporarily unavailable." });
      return;
    }
    if (accepted !== true) {
      respond(response, 401, { error: "The verification code is invalid or expired. Request a new code." });
      return;
    }

    const session = decryptSession(challenge.encrypted_session, config.encryptionKey);
    const authClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: verifiedUser, error: userError } = await authClient.auth.getUser(session.access_token);
    if (userError || !verifiedUser.user
      || verifiedUser.user.id !== otpData.user.id
      || !isAuthorizedAdminEmail(verifiedUser.user.email ?? "")
      || verifiedUser.user.email?.toLowerCase() !== challenge.email) {
      respond(response, 401, { error: "Administrator access is no longer authorized." });
      return;
    }

    const sessionId = getSessionId(session.access_token);
    if (!sessionId) {
      respond(response, 401, { error: "Administrator session could not be established." });
      return;
    }
    const { data: activated, error: activationError } = await config.serviceClient.rpc(
      "activate_admin_session",
      { _session_id: sessionId, _user_id: verifiedUser.user.id },
    );
    if (activationError || activated !== true) {
      respond(response, 401, { error: "Administrator access is not assigned to this account." });
      return;
    }

    const sessionClient = createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error: sessionError } = await sessionClient.auth.setSession(session);
    if (sessionError) {
      respond(response, 401, { error: "Administrator access is no longer authorized." });
      return;
    }
    const { data: isAdmin, error: roleError } = await sessionClient.rpc("is_journal_admin");
    if (roleError || isAdmin !== true) {
      respond(response, 401, { error: "Administrator access is no longer authorized." });
      return;
    }

    await config.serviceClient.from("admin_auth_challenges").delete().eq("id", challenge.id);
    respond(response, 200, { session });
  } catch {
    respond(response, 503, { error: "Administrator verification is temporarily unavailable." });
  }
}
