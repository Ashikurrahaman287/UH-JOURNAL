import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { isValidEmail } from "../lib/memberValidation";
import { usePageMeta } from "../lib/usePageMeta";

type AdminSession = { access_token: string; refresh_token: string };
const authorizedAdminEmails = ["ashik@undergraduatehub.com", "jannat@undergraduatehub.com"];

export function AdminLoginPage() {
  const { client } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  usePageMeta({
    title: "Administrator verification",
    description: "Private administrator sign-in.",
    path: "/ashik-loves-jannat/login",
    noIndex: true,
  });

  async function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail) || !authorizedAdminEmails.includes(normalizedEmail) || !client) {
      setError("Use one of the authorized administrator email addresses.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/admin/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const responseBody = await response.text();
      let result: { challengeId?: string; message?: string; error?: string };
      try {
        result = JSON.parse(responseBody) as typeof result;
      } catch {
        setError(`The sign-in service returned an unexpected response (HTTP ${response.status}). Please try again later.`);
        return;
      }
      if (!response.ok || !result.challengeId) {
        setError(result.error || "A verification code could not be sent.");
        return;
      }
      setEmail(normalizedEmail);
      setChallengeId(result.challengeId);
      setMessage(result.message || "Check the authorized administrator inbox for a verification code.");
    } catch {
      setError("Administrator sign-in is temporarily unavailable. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!client || !challengeId || !/^\d{8}$/.test(otp)) {
      setError("Enter the eight-digit verification code.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/admin/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, otp }),
      });
      const responseBody = await response.text();
      let result: { session?: AdminSession; error?: string };
      try {
        result = JSON.parse(responseBody) as typeof result;
      } catch {
        setError(`The verification service returned an unexpected response (HTTP ${response.status}). Please try again later.`);
        return;
      }
      if (!response.ok || !result.session) {
        setError(result.error || "The verification code could not be accepted.");
        return;
      }
      const { error: sessionError } = await client.auth.setSession(result.session);
      if (sessionError) {
        setError("The administrator session could not be started. Please sign in again.");
        setChallengeId("");
        return;
      }
      navigate("/ashik-loves-jannat/dashboard", { replace: true });
    } catch {
      setError("Administrator verification is temporarily unavailable. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-container page-section narrow-shell auth-shell admin-login-shell">
      <p className="eyebrow">Private access</p>
      <h1 className="page-title">Administrator sign-in</h1>
      <p className="page-intro">Enter an authorized administrator email to receive an eight-digit sign-in code.</p>
      {!client && <StatusMessage variant="error">Administrator authentication is unavailable until the Journal is configured.</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {!challengeId
        ? <form className="account-form" onSubmit={(event) => void requestCode(event)} noValidate>
            <TextField id="admin-email" label="Authorized email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Sending code…" : "Send sign-in code"}</Button>
          </form>
        : <form className="account-form" onSubmit={(event) => void verifyCode(event)} noValidate>
            <p className="field-hint">An eight-digit code was sent to {email}.</p>
            <TextField id="admin-otp" label="Eight-digit email code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Verifying code…" : "Verify and open dashboard"}</Button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setChallengeId(""); setOtp(""); setMessage(""); setError(""); }}>Start over</button>
          </form>}
    </main>
  );
}
