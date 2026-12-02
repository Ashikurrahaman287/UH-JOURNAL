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
    if (!/^\d{8}$/.test(token)) {
      setError("Enter the eight-digit code from your email.");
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
    <main className="page-container member-form-page-shell" aria-labelledby="login-title">
      <div className="member-form-narrow member-login-content">
        <p className="eyebrow">Member access</p>
        <h1 id="login-title" className="display-font">Journal Member Login</h1>
        <p className="member-login-description">Sign in or create an account with a one-time code sent to your email.</p>

        {!client && <StatusMessage variant="error">Supabase is not configured yet. No credentials will be collected.</StatusMessage>}
        {message && <StatusMessage>{message}</StatusMessage>}
        {error && <StatusMessage variant="error">{error}</StatusMessage>}

        <section className="member-auth-panel" aria-labelledby="login-panel-title">
          <header className="member-auth-heading">
            <p className="eyebrow">Secure member access</p>
            <h2 id="login-panel-title">{sentTo ? "Enter your verification code" : "Sign in to your account"}</h2>
          </header>
          {!sentTo
            ? <form className="member-form" onSubmit={(event) => { event.preventDefault(); void sendCode(); }} noValidate>
                <TextField id="login-email" label="Email address" type="email" autoComplete="email" autoCapitalize="none" inputMode="email" placeholder="name@example.com" required value={email} onChange={(event) => setEmail(event.target.value)} />
                <div className="member-form-actions">
                  <Button type="submit" disabled={busy || !client} aria-busy={busy}>{busy ? "Sending code…" : "Send verification code"}</Button>
                </div>
              </form>
            : <form className="member-form" onSubmit={(event) => void verifyCode(event)} noValidate>
                <p className="field-hint">Enter the code sent to <strong>{sentTo}</strong>.</p>
                <TextField id="login-otp" label="Eight-digit email code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))} />
                <div className="member-form-actions">
                  <Button type="submit" disabled={busy || !client} aria-busy={busy}>{busy ? "Verifying…" : "Verify and open My Account"}</Button>
                </div>
                <button className="text-button" type="button" disabled={busy} onClick={() => { setSentTo(""); setOtp(""); setMessage(""); setError(""); }}>Use a different email</button>
                <button className="text-button" type="button" disabled={busy} onClick={() => { setOtp(""); void sendCode(); }}>Send a new code</button>
              </form>}
        </section>

        <p className="member-login-note">New members can complete their profile after verifying their email. Publishing requires administrator approval.</p>
        <p className="page-footnote">New to the Journal? <ActionLink to="/signup" variant="secondary">Create an account</ActionLink></p>
        <p className="auth-security-note">One-time codes are delivered and verified by Supabase Auth.</p>
      </div>
    </main>
  );
}
