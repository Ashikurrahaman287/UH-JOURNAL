import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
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
} from "../lib/memberValidation";

type MemberProfile = {
  full_name: string | null;
  username: string | null;
  phone_number: string | null;
  phone_verified: boolean;
  email: string | null;
  email_verified: boolean;
  university_college: string | null;
  department: string | null;
  favorite_categories: string[];
  avatar_path: string | null;
};

type FavoriteCategory = { slug: string; name: string; sort_order: number };

const profileColumns = "full_name,username,phone_number,phone_verified,email,email_verified,university_college,department,favorite_categories,avatar_path";
const imageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const maxAvatarBytes = 2 * 1024 * 1024;

export function ProfilePage() {
  const { client, user } = useAuth();
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [categories, setCategories] = useState<FavoriteCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [selectedPreview, setSelectedPreview] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!client || !userId) return;
    let active = true;

    void (async () => {
      setLoading(true);
      setError("");
      try {
        const { error: ensureError } = await client.rpc("ensure_my_profile", {});
        if (ensureError) {
          if (active) {
            setError("Your profile could not be prepared. Apply the latest Journal Supabase migrations and try again.");
            setLoading(false);
          }
          return;
        }

        const [profileResult, categoryResult] = await Promise.all([
          client.from("profiles").select(profileColumns).eq("id", userId).single(),
          client.from("favorite_book_categories").select("slug,name,sort_order").eq("is_active", true).order("sort_order"),
        ]);
        if (!active) return;
        if (profileResult.error || !profileResult.data) {
          setError("Your private profile could not be loaded. Check the latest database migration and profile RLS policies.");
        } else {
          setProfile(profileResult.data as MemberProfile);
          setEmailDraft((profileResult.data as MemberProfile).email ?? "");
        }
        if (categoryResult.error) {
          setError("Reading preferences could not be loaded. Please refresh and try again.");
        } else {
          setCategories((categoryResult.data ?? []) as FavoriteCategory[]);
        }
        setLoading(false);
      } catch {
        if (active) {
          setError("A network error interrupted profile loading. Please refresh and try again.");
          setLoading(false);
        }
      }
    })();

    return () => { active = false; };
  }, [client, userId]);

  useEffect(() => {
    if (!selectedPhoto) {
      setSelectedPreview("");
      return;
    }
    const preview = URL.createObjectURL(selectedPhoto);
    setSelectedPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [selectedPhoto]);

  useEffect(() => {
    if (!client || !profile?.avatar_path) {
      setAvatarUrl("");
      return;
    }
    let active = true;
    void client.storage.from("avatars").createSignedUrl(profile.avatar_path, 3600).then(({ data, error: signedUrlError }) => {
      if (!active) return;
      if (signedUrlError) {
        setError("Your profile photo could not be loaded. You can choose another photo to replace it.");
        setAvatarUrl("");
      } else {
        setAvatarUrl(data.signedUrl);
      }
    }).catch(() => {
      if (active) {
        setError("Your profile photo could not be loaded. Check your connection and try again.");
        setAvatarUrl("");
      }
    });
    return () => { active = false; };
  }, [client, profile?.avatar_path]);

  function handlePhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setMessage("");
    if (!imageTypes[file.type]) {
      setError("Choose a JPEG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }
    if (file.size > maxAvatarBytes) {
      setError("Profile photos must be 2 MB or smaller.");
      event.target.value = "";
      return;
    }
    setSelectedPhoto(file);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !profile) return;
    setError("");
    setMessage("");

    const fullName = profile.full_name?.trim() ?? "";
    const username = normalizeUsername(profile.username ?? "");
    const phone = normalizePhoneNumber(profile.phone_number ?? "");
    if (fullName.length < 2 || fullName.length > 120) {
      setError("Enter a full name between 2 and 120 characters.");
      return;
    }
    if (!isValidUsername(username)) {
      setError("Usernames must be 3–30 characters and use only letters, numbers, or underscores.");
      return;
    }
    if (!phone) {
      setError("Enter a valid Bangladesh mobile number or an international number with its + country code.");
      return;
    }

    setSaving(true);
    try {
      if (username !== profile.username) {
        const { data: available, error: usernameError } = await client.rpc("username_is_available", { _username: username });
        if (usernameError || typeof available !== "boolean") {
          setError("Username availability could not be checked. Please try again.");
          return;
        }
        if (!available) {
          setError("That username is already taken. Choose another one.");
          return;
        }
      }

      const { data, error: saveError } = await client
        .from("profiles")
        .update({
          full_name: fullName,
          username,
          phone_number: phone,
          university_college: profile.university_college?.trim() || null,
          department: profile.department?.trim() || null,
          favorite_categories: profile.favorite_categories,
        })
        .eq("id", user.id)
        .select(profileColumns)
        .single();

      if (saveError || !data) {
        const duplicateUsername = saveError?.code === "23505";
        setError(duplicateUsername
          ? "That username was just claimed. Choose another one."
          : "Your profile could not be saved. Check your connection and try again.");
        return;
      }
      setProfile(data as MemberProfile);
      setEmailDraft((data as MemberProfile).email ?? "");
      setMessage("Your profile has been saved.");
    } catch {
      setError("A network error interrupted the save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function changeEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !profile) return;
    const nextEmail = emailDraft.trim().toLowerCase();
    setEmailError("");
    setEmailMessage("");
    if (!isValidEmail(nextEmail)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    if (nextEmail === profile.email?.toLowerCase()) {
      setEmailError("That is already your current email address.");
      return;
    }
    setEmailBusy(true);
    try {
      const { error: updateError } = await client.auth.updateUser(
        { email: nextEmail },
        { emailRedirectTo: `${window.location.origin}/profile` },
      );
      if (updateError) {
        setEmailError("We could not request an email change. Check the Supabase email and redirect settings, then try again.");
      } else {
        setEmailMessage("Check your inboxes and follow Supabase's confirmation link. Your saved email will not change until verification completes.");
      }
    } catch {
      setEmailError("A network error interrupted the email change request. Please try again.");
    } finally {
      setEmailBusy(false);
    }
  }

  async function uploadPhoto() {
    if (!client || !user || !profile || !selectedPhoto) return;
    const extension = imageTypes[selectedPhoto.type];
    const objectPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const oldPath = profile.avatar_path;
    setPhotoBusy(true);
    setError("");
    setMessage("");

    try {
      const { error: uploadError } = await client.storage.from("avatars").upload(objectPath, selectedPhoto, {
        cacheControl: "3600",
        contentType: selectedPhoto.type,
        upsert: false,
      });
      if (uploadError) {
        setError("The photo could not be uploaded. Your current photo has not changed.");
        return;
      }

      const { error: profileError } = await client.from("profiles").update({ avatar_path: objectPath }).eq("id", user.id);
      if (profileError) {
        await client.storage.from("avatars").remove([objectPath]);
        setError("The new photo could not be linked to your profile. Your previous photo remains in place.");
        return;
      }

      setProfile({ ...profile, avatar_path: objectPath });
      setSelectedPhoto(null);
      if (photoInput.current) photoInput.current.value = "";
      if (oldPath) {
        const { error: cleanupError } = await client.storage.from("avatars").remove([oldPath]);
        setMessage(cleanupError
          ? "Your new photo is saved. The previous file could not be removed and may need cleanup."
          : "Your profile photo has been updated.");
      } else {
        setMessage("Your profile photo has been updated.");
      }
    } catch {
      setError("Photo processing was interrupted. Check your current profile photo before retrying.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    if (!client || !user || !profile?.avatar_path) return;
    const oldPath = profile.avatar_path;
    setPhotoBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: profileError } = await client.from("profiles").update({ avatar_path: null }).eq("id", user.id);
      if (profileError) {
        setError("The photo could not be removed from your profile. Please try again.");
        return;
      }
      setProfile({ ...profile, avatar_path: null });
      const { error: removeError } = await client.storage.from("avatars").remove([oldPath]);
      setMessage(removeError
        ? "Your profile photo was removed. Its old storage file could not be deleted and may need cleanup."
        : "Your profile photo has been removed.");
    } catch {
      setError("Photo removal was interrupted. Check whether the photo is still shown before retrying.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function toggleCategory(slug: string) {
    if (!profile) return;
    const selected = profile.favorite_categories.includes(slug);
    setProfile({
      ...profile,
      favorite_categories: selected
        ? profile.favorite_categories.filter((category) => category !== slug)
        : [...profile.favorite_categories, slug],
    });
  }

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Loading your private profile…</StatusMessage></section>;
  }

  if (!client || !profile) {
    return (
      <section className="page-container page-section narrow-shell" aria-labelledby="profile-title">
        <p className="eyebrow">Your space</p>
        <h1 id="profile-title" className="page-title">Member profile</h1>
        <StatusMessage variant="error">{error || "Your profile is not available."}</StatusMessage>
        {!client && <ActionLink to="/login">Go to sign in</ActionLink>}
      </section>
    );
  }

  const photoSource = selectedPreview || avatarUrl;

  return (
    <section className="page-container page-section profile-shell" aria-labelledby="profile-title">
      <p className="eyebrow">Your space</p>
      <h1 id="profile-title" className="page-title">Member profile</h1>
      <p className="page-intro">Manage the details attached to your journal account.</p>
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}

      <section className="profile-photo-section" aria-labelledby="photo-title">
        <div className="avatar-frame">
          {photoSource
            ? <img src={photoSource} alt="Profile photo preview" />
            : <span aria-hidden="true">{(profile.full_name || profile.username || "U").slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="avatar-controls">
          <h2 id="photo-title">Profile photo</h2>
          <p>JPEG, PNG, or WebP, up to 2 MB. Photos are stored privately.</p>
          <input ref={photoInput} className="visually-hidden" id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelect} disabled={photoBusy} />
          <label className="button button--secondary file-picker" htmlFor="avatar-file">Choose photo</label>
          {selectedPhoto && <div className="avatar-actions">
            <Button type="button" disabled={photoBusy} onClick={() => { void uploadPhoto(); }}>{photoBusy ? "Uploading…" : "Upload photo"}</Button>
            <Button type="button" variant="secondary" disabled={photoBusy} onClick={() => { setSelectedPhoto(null); if (photoInput.current) photoInput.current.value = ""; }}>Cancel</Button>
          </div>}
          {!selectedPhoto && profile.avatar_path && <Button type="button" variant="secondary" disabled={photoBusy} onClick={() => { void removePhoto(); }}>{photoBusy ? "Removing…" : "Remove photo"}</Button>}
        </div>
      </section>

      <form className="profile-form" onSubmit={saveProfile} noValidate>
        <div className="profile-form-grid">
          <TextField id="profile-full-name" label="Full name" autoComplete="name" maxLength={120} required value={profile.full_name ?? ""} onChange={(event) => setProfile({ ...profile, full_name: event.target.value })} />
          <TextField id="profile-username" label="Username" autoComplete="username" autoCapitalize="none" maxLength={30} required value={profile.username ?? ""} onChange={(event) => setProfile({ ...profile, username: event.target.value })} />
          <div className="field">
            <label className="field-label" htmlFor="profile-phone">Phone number</label>
            <input className="field-input" id="profile-phone" type="tel" autoComplete="tel" value={profile.phone_number ?? ""} onChange={(event) => setProfile({ ...profile, phone_number: event.target.value })} aria-describedby="phone-status" />
            <p className="field-hint" id="phone-status">{profile.phone_verified ? "Verified through Supabase Auth." : "Private and unverified. SMS verification is not configured."}</p>
          </div>
          <div className="field">
            <span className="field-label">Email address</span>
            <p className="profile-contact-value">{profile.email || "No email on file"} <span className={profile.email_verified ? "verification-state verification-state--verified" : "verification-state"}>{profile.email_verified ? "Verified" : "Unverified"}</span></p>
          </div>
          <TextField id="profile-university" label="University / College" maxLength={160} value={profile.university_college ?? ""} onChange={(event) => setProfile({ ...profile, university_college: event.target.value })} />
          <TextField id="profile-department" label="Department" maxLength={160} value={profile.department ?? ""} onChange={(event) => setProfile({ ...profile, department: event.target.value })} />
        </div>

        <fieldset className="favorite-categories">
          <legend>Favorite book categories</legend>
          <div className="category-options">
            {categories.map((category) => <label className="checkbox-option" key={category.slug}>
              <input type="checkbox" checked={profile.favorite_categories.includes(category.slug)} onChange={() => toggleCategory(category.slug)} />
              <span>{category.name}</span>
            </label>)}
          </div>
        </fieldset>
        <Button type="submit" disabled={saving}>{saving ? "Saving profile…" : "Save profile"}</Button>
      </form>

      <section className="email-change-section" aria-labelledby="email-change-title">
        <h2 id="email-change-title">Change email address</h2>
        <p>Your saved address changes only after Supabase confirms the new email.</p>
        {emailError && <StatusMessage variant="error">{emailError}</StatusMessage>}
        {emailMessage && <StatusMessage>{emailMessage}</StatusMessage>}
        <form className="email-change-form" onSubmit={changeEmail} noValidate>
          <TextField id="new-email" label="New email address" type="email" autoComplete="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} />
          <Button type="submit" variant="secondary" disabled={emailBusy}>{emailBusy ? "Sending…" : "Send verification link"}</Button>
        </form>
      </section>
    </section>
  );
}