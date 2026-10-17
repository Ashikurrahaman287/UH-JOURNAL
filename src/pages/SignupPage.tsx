import { useState, type FormEvent } from "react";
import { ActionLink } from "../components/ActionLink";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import {
  isValidEmail,
  isValidUsername,
  normalizePhoneNumber,
  normalizeUsername,
  validatePassword,
} from "../lib/memberValidation";

export function SignupPage() {
  const { client } = useAuth();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [usernameState, setUsernameState] = useState<"idle" | "checking" | "available" | "taken" | "error">("idle");

  async function checkUsername(value: string) {
    const normalized = normalizeUsername(value);
    setUsername(normalized);
    if (!isValidUsername(normalized)) {
      setUsernameState("idle");
      return null;
    }
    if (!client) {
      setUsernameState("error");
      return null;
    }

    setUsernameState("checking");
    try {
      const { data, error: checkError } = await client.rpc("username_is_available", {
        _username: normalized,
      });
      if (checkError || typeof data !== "boolean") {
        setUsernameState("error");
        return null;
      }
      setUsernameState(data ? "available" : "taken");
      return data;
    } catch {
      setUsernameState("error");
      return null;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const normalizedName = fullName.trim();
    const normalizedUsername = normalizeUsername(username);
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const passwordError = validatePassword(password);

    if (!client) {
      setError("Member accounts are not available until this Journal is connected to Supabase.");
      return;
    }
    if (normalizedName.length < 2 || normalizedName.length > 120) {
      setError("Enter a full name between 2 and 120 characters.");
      return;
    }
    if (!isValidUsername(normalizedUsername)) {
      setError("Usernames must be 3–30 characters and use only letters, numbers, or underscores.");
      return;
    }
    if (!isValidEmail(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (!normalizedPhone) {
      setError("Enter a valid Bangladesh mobile number or an international number with its + country code.");
      return;
    }
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const available = await checkUsername(normalizedUsername);
      if (available !== true) {
        setError(available === null
          ? "Username availability could not be checked. Please try again."
          : "That username is already taken. Choose another one.");
        return;
      }

      const { data, error: signupError } = await client.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            full_name: normalizedName,
            username: normalizedUsername,
            phone_number: normalizedPhone,
          },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });

      if (signupError) {
        const isUsernameConflict = /profiles_username_lower_unique_idx|profiles_username_key|duplicate key/i.test(signupError.message);
        setError(isUsernameConflict
          ? "That username was just claimed. Choose another one."
          : "We could not complete registration with those details. If you already have an account, sign in or reset your password.");
        return;
      }

      if (data.session) {
        setMessage("Account created. Opening your profile…");
        return;
      }

      setMessage("If this email address can be registered, check its inbox for a confirmation link. Sign in after confirming to finish setting up your profile.");
    } catch {
      setError("A network error interrupted registration. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const usernameMessage = usernameState === "checking"
    ? "Checking username…"
    : usernameState === "available"
      ? "Username available"
      : usernameState === "taken"
        ? "Username already taken"
        : usernameState === "error"
          ? "Availability check unavailable"
          : "Use 3–30 letters, numbers, or underscores.";

  return (
    <section className="page-container page-section narrow-shell auth-shell" aria-labelledby="signup-title">
      <p className="eyebrow">Join the community</p>
      <h1 id="signup-title" className="page-title">Make room for your voice.</h1>
      <p className="page-intro">One account opens the door to a journal written by its community.</p>

      {!client && <StatusMessage variant="error">Supabase is not configured yet. No account details will be sent.</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}

      {!message && <form className="account-form" onSubmit={handleSubmit} noValidate>
        <TextField id="full-name" label="Full name" autoComplete="name" maxLength={120} required value={fullName} onChange={(event) => setFullName(event.target.value)} />
        <div className="username-field">
          <TextField id="username" label="Username" autoComplete="username" autoCapitalize="none" maxLength={30} required value={username} onChange={(event) => { setUsername(event.target.value); setUsernameState("idle"); }} onBlur={() => { void checkUsername(username); }} aria-describedby="username-help" />
          <p className={`field-hint username-hint username-hint--${usernameState}`} id="username-help">{usernameMessage}</p>
        </div>
        <TextField id="signup-email" label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <TextField id="signup-phone" label="Phone number" type="tel" autoComplete="tel" placeholder="01XXXXXXXXX or +country code" required value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} aria-describedby="phone-help" />
        <p className="field-hint" id="phone-help">Bangladesh mobile numbers are saved with +880. Other countries need a + country code. This number is private and not SMS-verified.</p>
        <TextField id="signup-password" label="Password" type={showPasswords ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby="password-help" />
        <p className="field-hint" id="password-help">At least 10 characters, including uppercase, lowercase, and a number.</p>
        <TextField id="confirm-password" label="Confirm password" type={showPasswords ? "text" : "password"} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        <button className="password-toggle" type="button" onClick={() => setShowPasswords((visible) => !visible)} aria-pressed={showPasswords}>{showPasswords ? "Hide passwords" : "Show passwords"}</button>
        <Button type="submit" disabled={busy || !client}>{busy ? "Creating account…" : "Create account"}</Button>
      </form>}

      <p className="page-footnote">Already a member? <ActionLink to="/login" variant="secondary">Sign in</ActionLink></p>
    </section>
  );
}