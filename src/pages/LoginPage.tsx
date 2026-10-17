import { useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { ActionLink } from "../components/ActionLink";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { isValidEmail } from "../lib/memberValidation";

export function LoginPage() {
  const { client } = useAuth();
  const location = useLocation();
  const routeState = location.state as { from?: string; authError?: string } | null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!client) {
      setError("Member accounts are unavailable until Supabase is configured.");
      return;
    }
    if (!isValidEmail(normalizedEmail) || !password) {
      setError("Enter your email address and password.");
      return;
    }

    setBusy(true);
    try {
        const { error: loginError } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (loginError) {
        setError(loginError.code === "email_not_confirmed" || /email not confirmed/i.test(loginError.message)
          ? "Confirm your email address before signing in. You can request another confirmation message below."
          : loginError.status === 0
            ? "A network error interrupted sign in. Please try again."
            : "Email or password is incorrect, or this account cannot sign in yet.");
        return;
      }
      setMessage("Signed in. Opening your account…");
    } catch {
      setError("A network error interrupted sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!client) {
      setError("Password recovery is unavailable until Supabase is configured.");
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setBusy(true);
    try {
      const { error: recoveryError } = await client.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (recoveryError) {
        setError("We could not request password recovery. Check the Supabase email and redirect settings, then try again.");
        return;
      }
      setMessage("If an account can receive recovery email at this address, instructions will be sent. The link returns here to set a new password.");
    } catch {
      setError("A network error interrupted the recovery request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!client || !isValidEmail(normalizedEmail)) {
      setError("Enter a valid email address first.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: resendError } = await client.auth.resend({
        type: "signup",
        email: normalizedEmail,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      setMessage(resendError
        ? "We could not request another confirmation message. Check the Supabase email settings and try again."
        : "If confirmation is available for this address, a message will be sent.");
    } catch {
      setError("A network error interrupted the confirmation request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-container page-section narrow-shell auth-shell" aria-labelledby="login-title">
      <p className="eyebrow">Member access</p>
      <h1 id="login-title" className="page-title">Welcome back.</h1>
      <p className="page-intro">Sign in to return to your corner of the journal.</p>

      {!client && <StatusMessage variant="error">Supabase is not configured yet. No credentials will be collected.</StatusMessage>}
      {routeState?.authError && !error && <StatusMessage variant="error">{routeState.authError}</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}

      <form className="account-form" onSubmit={recoveryMode ? handleRecovery : handleLogin} noValidate>
        <TextField id="login-email" label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        {!recoveryMode && <>
          <TextField id="login-password" label="Password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          <button className="password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-pressed={showPassword}>{showPassword ? "Hide password" : "Show password"}</button>
        </>}
        <Button type="submit" disabled={busy || !client}>{busy ? "Please wait…" : recoveryMode ? "Send recovery link" : "Sign in"}</Button>
      </form>

      {!recoveryMode && <div className="account-utility-links">
        <button className="text-button" type="button" onClick={() => { setRecoveryMode(true); setError(""); setMessage(""); }}>Forgot password?</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => { void resendConfirmation(); }}>Resend confirmation</button>
      </div>}
      {recoveryMode && <button className="text-button recovery-back" type="button" onClick={() => { setRecoveryMode(false); setError(""); setMessage(""); }}>Back to sign in</button>}

      <p className="page-footnote">New to the journal? <ActionLink to="/signup" variant="secondary">Create an account</ActionLink></p>
      <p className="auth-security-note">Passwords are handled by Supabase Auth and are never stored in your profile.</p>
    </section>
  );
}