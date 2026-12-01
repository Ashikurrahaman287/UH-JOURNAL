import { useState, type FormEvent } from "react";
import { ActionLink } from "../components/ActionLink";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { isValidEmail } from "../lib/memberValidation";

export function LoginPage() {
  const { client } = useAuth();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function sendCode() {
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!client) {
      setError("Member accounts are unavailable until Supabase is configured.");
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setBusy(true);
    try {
      const { error: requestError } = await client.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: false },
      });
      if (requestError) {
        setError("A sign-in code could not be sent. Check the email address and try again.");
        return;
      }
      setSentTo(normalizedEmail);
      setMessage("If an account can sign in with this address, a one-time code has been sent.");
    } catch {
      setError("A network error interrupted the sign-in request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!client || !sentTo) return;
    const token = otp.trim();
    if (!/^\d{6}$/.test(token)) {
      setError("Enter the six-digit code from your email.");
      return;
    }

    setBusy(true);
    try {
      const { error: verifyError } = await client.auth.verifyOtp({
        email: sentTo,
        token,
        type: "email",
      });
      if (verifyError) {
        setError("That code is invalid or expired. Request a fresh code and try again.");
        return;
      }
      setMessage("Email verified. Opening your account…");
    } catch {
      setError("A network error interrupted verification. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-container page-section narrow-shell auth-shell" aria-labelledby="login-title">
      <p className="eyebrow">Member access</p>
      <h1 id="login-title" className="page-title">Welcome back.</h1>
      <p className="page-intro">Sign in with a one-time code sent to your email.</p>

      {!client && <StatusMessage variant="error">Supabase is not configured yet. No credentials will be collected.</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}

      {!sentTo
        ? <form className="account-form" onSubmit={(event) => { event.preventDefault(); void sendCode(); }} noValidate>
            <TextField id="login-email" label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Sending code…" : "Email me a sign-in code"}</Button>
          </form>
        : <form className="account-form" onSubmit={(event) => void verifyCode(event)} noValidate>
            <p className="field-hint">Enter the code sent to <strong>{sentTo}</strong>.</p>
            <TextField id="login-otp" label="Six-digit email code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} />
            <Button type="submit" disabled={busy || !client}>{busy ? "Verifying…" : "Verify and open My Account"}</Button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setSentTo(""); setOtp(""); setMessage(""); setError(""); }}>Use a different email</button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setOtp(""); void sendCode(); }}>Send a new code</button>
          </form>}

      <p className="page-footnote">New to the journal? <ActionLink to="/signup" variant="secondary">Create an account</ActionLink></p>
      <p className="auth-security-note">One-time codes are delivered and verified by Supabase Auth.</p>
    </section>
  );
}
