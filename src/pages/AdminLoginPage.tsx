import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { isValidEmail } from "../lib/memberValidation";
import { usePageMeta } from "../lib/usePageMeta";

const authorizedAdminEmails = [
  "ashik@undergraduatehub.com",
  "jannat@undergraduatehub.com",
  "nishuthetomlover@gmail.com",
];

export function AdminLoginPage() {
  const { client, refreshAdminStatus } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  usePageMeta({
    title: "Administrator verification",
    description: "Private administrator sign-in.",
    path: "/ashik-loves-jannat/login",
    noIndex: true,
  });

  async function requestCode() {
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail) || !authorizedAdminEmails.includes(normalizedEmail) || !client) {
      setError("Use one of the authorized administrator email addresses.");
      return;
    }

    setBusy(true);
    try {
      const prepareResponse = await fetch("/api/admin/prepare-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const prepareBody = await prepareResponse.text();
      let prepared: { ready?: boolean; error?: string };
      try {
        prepared = JSON.parse(prepareBody) as typeof prepared;
      } catch {
        setError(`The administrator sign-in service returned an unexpected response (HTTP ${prepareResponse.status}).`);
        return;
      }
      if (!prepareResponse.ok || prepared.ready !== true) {
        setError(prepared.error || `The administrator account could not be prepared (HTTP ${prepareResponse.status}).`);
        return;
      }

      const { error: requestError } = await client.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: false },
      });
      if (requestError) {
        const status = requestError.status ? ` (HTTP ${requestError.status})` : "";
        const details = requestError.message.trim();
        setError(`Supabase Auth could not send the sign-in code${status}${details ? `: ${details}` : "."}`);
        return;
      }
      setEmail(normalizedEmail);
      setSentTo(normalizedEmail);
      setMessage("A one-time code has been sent to your administrator email.");
    } catch {
      setError("A network error interrupted the sign-in request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function clearRejectedSession(): Promise<string | null> {
    if (!client) return null;
    try {
      const { error: signOutError } = await client.auth.signOut();
      return signOutError ? "The temporary sign-in session could not be cleared." : null;
    } catch {
      return "A network error prevented clearing the temporary sign-in session.";
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!client || !sentTo || !/^\d{8}$/.test(otp)) {
      setError("Enter the eight-digit verification code.");
      return;
    }

    setBusy(true);
    try {
      const { data, error: verifyError } = await client.auth.verifyOtp({
        email: sentTo,
        token: otp.trim(),
        type: "email",
      });
      if (verifyError) {
        const status = verifyError.status ? ` (HTTP ${verifyError.status})` : "";
        const details = verifyError.message.trim();
        setError(`Supabase Auth could not verify the code${status}${details ? `: ${details}` : "."}`);
        return;
      }
      if (!data.user || !data.session) {
        setError("That code is invalid or expired. Request a fresh code and try again.");
        return;
      }
      if (!authorizedAdminEmails.includes((data.user.email ?? "").toLowerCase())) {
        const cleanupError = await clearRejectedSession();
        setError(cleanupError
          ? `This email address is not authorized for administrator access. ${cleanupError}`
          : "This email address is not authorized for administrator access.");
        return;
      }

      const response = await fetch("/api/admin/activate-session", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      });
      const responseBody = await response.text();
      let result: { activated?: boolean; error?: string };
      try {
        result = JSON.parse(responseBody) as typeof result;
      } catch {
        const cleanupError = await clearRejectedSession();
        setError(`Administrator access could not be activated (HTTP ${response.status}). Please try again later.${cleanupError ? ` ${cleanupError}` : ""}`);
        return;
      }
      if (!response.ok || result.activated !== true) {
        const cleanupError = await clearRejectedSession();
        const errorMessage = result.error || "This account is not authorized for administrator access.";
        setError(cleanupError ? `${errorMessage} ${cleanupError}` : errorMessage);
        return;
      }

      const adminVerified = await refreshAdminStatus();
      if (!adminVerified) {
        const cleanupError = await clearRejectedSession();
        setError(cleanupError
          ? `The administrator session could not be started. Please sign in again. ${cleanupError}`
          : "The administrator session could not be started. Please sign in again.");
        setSentTo("");
        return;
      }
      navigate("/ashik-loves-jannat/dashboard", { replace: true });
    } catch {
      const cleanupError = await clearRejectedSession();
      setError(cleanupError
        ? `A network error interrupted administrator verification. Please try again. ${cleanupError}`
        : "A network error interrupted administrator verification. Please try again.");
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
      {!sentTo
        ? <form className="account-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void requestCode(); }} noValidate>
            <TextField id="admin-email" label="Authorized email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Sending code…" : "Send sign-in code"}</Button>
          </form>
        : <form className="account-form" onSubmit={(event) => void verifyCode(event)} noValidate>
            <p className="field-hint">An eight-digit code was sent to {sentTo}.</p>
            <TextField id="admin-otp" label="Eight-digit email code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Verifying code…" : "Verify and open dashboard"}</Button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setSentTo(""); setOtp(""); setMessage(""); setError(""); }}>Use a different email</button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setOtp(""); void requestCode(); }}>Send a new code</button>
          </form>}
    </main>
  );
}
