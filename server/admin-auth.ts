import { createCipheriv, createDecipheriv, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export type AuthChallenge = {
  id: string;
  email: string;
  otp_hmac: string;
  encrypted_session: string;
  attempts: number;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
};

type AdminAuthSession = {
  session_id: string;
  user_id: string;
  created_at: string;
  expires_at: string;
};

type AdminAuthDatabase = {
  public: {
    Tables: {
      admin_auth_challenges: {
        Row: AuthChallenge;
        Insert: Omit<AuthChallenge, "id" | "attempts" | "consumed_at" | "created_at"> & Partial<Pick<AuthChallenge, "id" | "attempts" | "consumed_at" | "created_at">>;
        Update: Partial<AuthChallenge>;
        Relationships: [];
      };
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
      admin_update_auth_challenge: {
        Args: { _challenge_id: string; _otp_valid: boolean };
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
]);

export function getAdminAuthConfig() {
  const url = process.env.VITE_SUPABASE_URL?.trim();
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const sender = process.env.ADMIN_OTP_FROM?.trim();
  const encryptionSecret = process.env.ADMIN_OTP_ENCRYPTION_KEY?.trim();
  if (!url || !anonKey || !serviceKey || !resendKey || !sender || !encryptionSecret) return null;

  const encryptionKey = Buffer.from(encryptionSecret, "base64");
  if (encryptionKey.length !== 32) return null;
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") return null;
  } catch {
    return null;
  }

  return {
    url,
    anonKey,
    serviceKey,
    resendKey,
    sender,
    encryptionKey,
    serviceClient: createClient<AdminAuthDatabase>(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  };
}

export function isAuthorizedAdminEmail(email: string) {
  return authorizedAdminEmails.has(email.trim().toLowerCase());
}

export function hashOtp(otp: string, key: Buffer) {
  return createHmac("sha256", key).update(otp).digest("hex");
}

export function isValidOtp(otp: string, expectedHash: string, key: Buffer) {
  const actual = Buffer.from(hashOtp(otp, key), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createOtp() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function newChallengeId() {
  return randomUUID();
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

export function encryptSession(session: { access_token: string; refresh_token: string }, key: Buffer) {
  const iv = randomUUID().replace(/-/g, "").slice(0, 24);
  const ivBytes = Buffer.from(iv, "hex");
  const cipher = createCipheriv("aes-256-gcm", key, ivBytes);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return [ivBytes.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptSession(value: string, key: Buffer) {
  const [iv, authTag, encrypted] = value.split(".");
  if (!iv || !authTag || !encrypted) throw new Error("Invalid encrypted admin session");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(authTag, "base64url"));
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]).toString("utf8")) as { access_token: string; refresh_token: string };
}

export async function sendAdminOtp(
  resendKey: string,
  sender: string,
  email: string,
  otp: string,
) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: sender,
      to: [email],
      subject: "Undergraduate Hub Journal administrator verification",
      text: `Your administrator verification code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this message.`,
    }),
  });
  if (!response.ok) throw new Error("The administrator verification email could not be sent.");
}
