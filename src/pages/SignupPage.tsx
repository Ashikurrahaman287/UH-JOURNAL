import { useState, type FormEvent } from "react";
import { ActionLink } from "../components/ActionLink";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import { isValidEmail } from "../lib/memberValidation";

export function SignupPage() {
  const { client } = useAuth();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function sendCode(address: string) {
    setError("");
    setMessage("");
    const normalizedEmail = address.trim().toLowerCase();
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
        options: { shouldCreateUser: true },
      });
      if (requestError) {
        setError("A verification code could not be sent. Check the email address and try again.");
        return;
      }
      setSentTo(normalizedEmail);
      setOtp("");
      setMessage("If this address can be registered, a one-time code has been sent.");
    } catch {
      setError("A network error interrupted registration. Please try again.");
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
      setMessage("Email verified. Continue to My Account to complete your profile.");
    } catch {
      setError("A network error interrupted verification. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-container member-form-page-shell" aria-labelledby="signup-title">
      <div className="member-form-narrow member-login-content">
        <p className="eyebrow">Member access</p>
        <h1 id="signup-title" className="display-font">Create a Journal account</h1>
        <p className="member-login-description">Start with your email. After you verify it, you can add your profile details.</p>

        {!client && <StatusMessage variant="error">Supabase is not configured yet. No account details will be sent.</StatusMessage>}
        {message && <StatusMessage>{message}</StatusMessage>}
        {error && <StatusMessage variant="error">{error}</StatusMessage>}

        <section className="member-auth-panel" aria-labelledby="signup-panel-title">
          <header className="member-auth-heading">
            <p className="eyebrow">Secure member access</p>
            <h2 id="signup-panel-title">{sentTo ? "Verify your email" : "Sign up with email"}</h2>
          </header>
          {!sentTo
            ? <form className="member-form" onSubmit={(event) => { event.preventDefault(); void sendCode(email); }} noValidate>
                <TextField
                  id="signup-email"
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  inputMode="email"
                  placeholder="name@example.com"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <div className="member-form-actions">
                  <Button type="submit" disabled={busy || !client} aria-busy={busy}>
                    {busy ? "Sending code…" : "Send verification code"}
                  </Button>
                </div>
              </form>
            : <form className="member-form" onSubmit={(event) => void verifyCode(event)} noValidate>
                <p className="field-hint">Enter the code sent to <strong>{sentTo}</strong>.</p>
                <TextField
                  id="signup-otp"
                  label="Eight-digit email code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{8}"
                  maxLength={8}
                  required
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))}
                />
                <div className="member-form-actions">
                  <Button type="submit" disabled={busy || !client} aria-busy={busy}>
                    {busy ? "Verifying…" : "Verify email"}
                  </Button>
                </div>
                <button className="text-button" type="button" disabled={busy} onClick={() => { setSentTo(""); setOtp(""); setMessage(""); setError(""); }}>
                  Use a different email
                </button>
                <button className="text-button" type="button" disabled={busy} onClick={() => { void sendCode(sentTo); }}>
                  Send a new code
                </button>
              </form>}
        </section>

        <p className="member-login-note">After verification, you’ll be taken to My Account to submit your profile for review.</p>
        <p className="page-footnote">Already a member? <ActionLink to="/login" variant="secondary">Sign in</ActionLink></p>
      </div>
    </main>
  );
}
