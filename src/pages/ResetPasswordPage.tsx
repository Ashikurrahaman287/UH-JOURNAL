import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { validatePassword } from "../lib/memberValidation";

export function ResetPasswordPage() {
  const { client, user, loading } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    if (!client || !user) {
      setError("This recovery session is no longer available. Request a new password link.");
      return;
    }

    setBusy(true);
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) {
        setError("The password could not be changed. The recovery link may have expired; request another one and try again.");
        return;
      }
      setSuccess(true);
    } catch {
      setError("A network error interrupted the password change. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Verifying your recovery link…</StatusMessage></section>;
  }

  return (
    <section className="page-container page-section narrow-shell auth-shell" aria-labelledby="reset-title">
      <p className="eyebrow">Account recovery</p>
      <h1 id="reset-title" className="page-title">Choose a new password.</h1>
      {!user && <StatusMessage variant="error">This recovery link is invalid or expired. Return to sign in and request a new one.</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {success && <StatusMessage>Your password has been updated. You can now <Link to="/profile">continue to your account</Link>.</StatusMessage>}
      {user && !success && <form className="account-form" onSubmit={handleSubmit} noValidate>
        {!client && <StatusMessage variant="error">Supabase is not configured.</StatusMessage>}
        <TextField id="new-password" label="New password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby="new-password-help" />
        <p className="field-hint" id="new-password-help">At least 10 characters, including uppercase, lowercase, and a number.</p>
        <TextField id="confirm-new-password" label="Confirm new password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        <button className="password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-pressed={showPassword}>{showPassword ? "Hide passwords" : "Show passwords"}</button>
        <Button type="submit" disabled={busy || !client}>{busy ? "Updating password…" : "Update password"}</Button>
      </form>}
      <p className="page-footnote"><Link to="/login">Return to sign in</Link></p>
    </section>
  );
}