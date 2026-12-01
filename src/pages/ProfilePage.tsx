import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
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
  student_id_number: string | null;
  verification_document_path: string | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  verification_submitted_at: string | null;
  verified_at: string | null;
  verification_note: string | null;
};

type FavoriteCategory = { slug: string; name: string; sort_order: number };
type MemberArticle = {
  id: string;
  title: string;
  slug: string;
  status: "draft" | "published" | "hidden";
  published_at: string | null;
};

const profileColumns = "full_name,username,phone_number,phone_verified,email,email_verified,university_college,department,favorite_categories,avatar_path,student_id_number,verification_document_path,verification_status,verification_submitted_at,verified_at,verification_note";
const imageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const maxAvatarBytes = 2 * 1024 * 1024;
const verificationDocumentTypes: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const maxVerificationDocumentBytes = 10 * 1024 * 1024;

export function ProfilePage() {
  const { client, user, memberAccess } = useAuth();
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [categories, setCategories] = useState<FavoriteCategory[]>([]);
  const [memberArticles, setMemberArticles] = useState<MemberArticle[]>([]);
  const [articleViews, setArticleViews] = useState<Record<string, number>>({});
  const [commentsReceived, setCommentsReceived] = useState(0);
  const [profileViews, setProfileViews] = useState(0);
  const [dashboardError, setDashboardError] = useState("");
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
  const [selectedVerificationDocument, setSelectedVerificationDocument] = useState<File | null>(null);
  const isVerified = memberAccess?.verification_status === "verified";
  const photoInput = useRef<HTMLInputElement>(null);
  const verificationDocumentInput = useRef<HTMLInputElement>(null);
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

        const [profileResult, categoryResult, articleResult] = await Promise.all([
          client.from("profiles").select(profileColumns).eq("id", userId).single(),
          client.from("favorite_book_categories").select("slug,name,sort_order").eq("is_active", true).order("sort_order"),
          client.from("articles").select("id,title,slug,status,published_at").eq("author_id", userId).order("updated_at", { ascending: false }).limit(100),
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
        if (articleResult.error) {
          setDashboardError("Your article dashboard could not be loaded.");
        } else {
          const articles = (articleResult.data ?? []) as MemberArticle[];
          setMemberArticles(articles);
          const [viewResult, profileViewResult, commentResult] = await Promise.all([
            articles.length
              ? client.from("article_views").select("article_id").in("article_id", articles.map((article) => article.id))
              : Promise.resolve({ data: [], error: null }),
            client.from("profile_views").select("profile_id", { count: "exact", head: true }).eq("profile_id", userId),
            articles.length
              ? client.from("article_comments").select("article_id").in("article_id", articles.map((article) => article.id)).eq("status", "visible")
              : Promise.resolve({ data: [], error: null }),
          ]);
          if (viewResult.error || profileViewResult.error || commentResult.error) {
            setDashboardError("Some engagement statistics could not be loaded.");
          } else {
            const counts: Record<string, number> = {};
            for (const row of viewResult.data ?? []) counts[row.article_id as string] = (counts[row.article_id as string] ?? 0) + 1;
            setArticleViews(counts);
            setProfileViews(profileViewResult.count ?? 0);
            setCommentsReceived(commentResult.data?.length ?? 0);
          }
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

  function handleVerificationDocumentSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setMessage("");
    if (!verificationDocumentTypes[file.type]) {
      setError("Choose a PDF, JPEG, PNG, or WebP scan or photograph of your student ID/NID.");
      event.target.value = "";
      return;
    }
    if (file.size > maxVerificationDocumentBytes) {
      setError("Verification documents must be 10 MB or smaller.");
      event.target.value = "";
      return;
    }
    setSelectedVerificationDocument(file);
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
    const studentIdNumber = profile.student_id_number?.trim() ?? "";
    if (studentIdNumber.length < 4 || studentIdNumber.length > 80) {
      setError("Enter a student ID or NID between 4 and 80 characters.");
      return;
    }
    if (!profile.verification_document_path && !selectedVerificationDocument) {
      setError("Upload a student ID/NID photograph or scan before submitting for verification.");
      return;
    }

    setSaving(true);
    let uploadedDocumentPath: string | null = null;
    let documentCleanupFailed = false;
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

      if (selectedVerificationDocument) {
        const extension = verificationDocumentTypes[selectedVerificationDocument.type];
        uploadedDocumentPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: documentUploadError } = await client.storage
          .from("identity-documents")
          .upload(uploadedDocumentPath, selectedVerificationDocument, {
            cacheControl: "3600",
            contentType: selectedVerificationDocument.type,
            upsert: false,
          });
        if (documentUploadError) {
          setError("The verification document could not be uploaded. Your existing profile was not changed.");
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
          student_id_number: studentIdNumber,
          verification_document_path: uploadedDocumentPath ?? profile.verification_document_path,
        })
        .eq("id", user.id)
        .select(profileColumns)
        .single();

      if (saveError || !data) {
        if (uploadedDocumentPath) await client.storage.from("identity-documents").remove([uploadedDocumentPath]);
        const duplicateUsername = saveError?.code === "23505";
        setError(duplicateUsername
          ? "That username was just claimed. Choose another one."
          : saveError?.code === "42501"
            ? "Verified profile details are locked. Contact an administrator if a correction is needed."
            : "Your profile could not be saved. Check your connection and try again.");
        return;
      }
      if (uploadedDocumentPath && profile.verification_document_path) {
        const { error: cleanupError } = await client.storage.from("identity-documents").remove([profile.verification_document_path]);
        documentCleanupFailed = Boolean(cleanupError);
      }
      setProfile(data as MemberProfile);
      setEmailDraft((data as MemberProfile).email ?? "");
      setSelectedVerificationDocument(null);
      if (verificationDocumentInput.current) verificationDocumentInput.current.value = "";
      setMessage(documentCleanupFailed
        ? "Your verification request was saved, but an older document could not be removed."
        : "Your profile has been submitted for administrator verification.");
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
  const verificationStateText = {
    unverified: "Complete your profile and submit an ID document for review.",
    pending: "Your identity details are waiting for administrator review.",
    verified: "Your profile has been verified. Submitted profile details are locked.",
    rejected: profile.verification_note || "Your verification was not approved. Update the details and resubmit.",
  }[profile.verification_status];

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
          <input ref={photoInput} className="visually-hidden" id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelect} disabled={photoBusy || isVerified} />
          {!isVerified && <label className="button button--secondary file-picker" htmlFor="avatar-file">Choose photo</label>}
          {selectedPhoto && !isVerified && <div className="avatar-actions">
            <Button type="button" disabled={photoBusy} onClick={() => { void uploadPhoto(); }}>{photoBusy ? "Uploading…" : "Upload photo"}</Button>
            <Button type="button" variant="secondary" disabled={photoBusy} onClick={() => { setSelectedPhoto(null); if (photoInput.current) photoInput.current.value = ""; }}>Cancel</Button>
          </div>}
          {!isVerified && !selectedPhoto && profile.avatar_path && <Button type="button" variant="secondary" disabled={photoBusy} onClick={() => { void removePhoto(); }}>{photoBusy ? "Removing…" : "Remove photo"}</Button>}
        </div>
      </section>

      <section className={`verification-card verification-card--${profile.verification_status}`} aria-live="polite">
        <p className="eyebrow">Profile verification · {profile.verification_status}</p>
        <p>{verificationStateText}</p>
        {profile.verified_at && <p>Verified {new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date(profile.verified_at))}.</p>}
      </section>

      <section className="member-dashboard-section" aria-labelledby="member-dashboard-title">
        <div className="section-heading">
          <div><p className="eyebrow">Your Journal</p><h2 id="member-dashboard-title">Member dashboard</h2></div>
          {isVerified && !memberAccess?.posting_blocked && <ActionLink to="/write">Create an article</ActionLink>}
        </div>
        {dashboardError && <StatusMessage variant="error">{dashboardError}</StatusMessage>}
        <div className="member-stat-grid" aria-label="Your engagement statistics">
          <div><span>Articles</span><strong>{memberArticles.length}</strong></div>
          <div><span>Article views</span><strong>{Object.values(articleViews).reduce((total, count) => total + count, 0)}</strong></div>
          <div><span>Profile views</span><strong>{profileViews}</strong></div>
          <div><span>Comments received</span><strong>{commentsReceived}</strong></div>
        </div>
        {memberAccess?.posting_blocked && <StatusMessage variant="error">Posting is temporarily restricted on your account.</StatusMessage>}
        {memberArticles.length > 0
          ? <div className="member-article-list">
              {memberArticles.map((article) => <article className="member-article-row" key={article.id}>
                <div>
                  <h3>{article.status === "published" ? <Link to={`/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link> : article.title}</h3>
                  <p><span className={`article-status article-status--${article.status}`}>{article.status}</span>{article.published_at && <> · <time dateTime={article.published_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(article.published_at))}</time></>}</p>
                </div>
                <div className="member-article-actions">
                  <span>{articleViews[article.id] ?? 0} views</span>
                  {isVerified && !memberAccess?.posting_blocked && <Link className="text-link" to={`/write?article=${encodeURIComponent(article.id)}`}>Edit</Link>}
                </div>
              </article>)}
            </div>
          : <p className="editorial-empty">Your drafts and published articles will appear here.</p>}
        {!isVerified && <p className="field-hint">Publishing tools unlock after administrator verification.</p>}
      </section>

      <form className="profile-form" onSubmit={saveProfile} noValidate>
        <div className="profile-form-grid">
          <TextField id="profile-full-name" label="Full name" autoComplete="name" maxLength={120} required disabled={isVerified} value={profile.full_name ?? ""} onChange={(event) => setProfile({ ...profile, full_name: event.target.value })} />
          <TextField id="profile-username" label="Username" autoComplete="username" autoCapitalize="none" maxLength={30} required disabled={isVerified} value={profile.username ?? ""} onChange={(event) => setProfile({ ...profile, username: event.target.value })} />
          <div className="field">
            <label className="field-label" htmlFor="profile-phone">Phone number</label>
            <input className="field-input" id="profile-phone" type="tel" autoComplete="tel" disabled={isVerified} value={profile.phone_number ?? ""} onChange={(event) => setProfile({ ...profile, phone_number: event.target.value })} aria-describedby="phone-status" />
            <p className="field-hint" id="phone-status">{profile.phone_verified ? "Verified through Supabase Auth." : "Private and unverified. SMS verification is not configured."}</p>
          </div>
          <div className="field">
            <span className="field-label">Email address</span>
            <p className="profile-contact-value">{profile.email || "No email on file"} <span className={profile.email_verified ? "verification-state verification-state--verified" : "verification-state"}>{profile.email_verified ? "Verified" : "Unverified"}</span></p>
          </div>
          <TextField id="profile-university" label="University / College" maxLength={160} disabled={isVerified} value={profile.university_college ?? ""} onChange={(event) => setProfile({ ...profile, university_college: event.target.value })} />
          <TextField id="profile-department" label="Department" maxLength={160} disabled={isVerified} value={profile.department ?? ""} onChange={(event) => setProfile({ ...profile, department: event.target.value })} />
          <TextField id="profile-student-id" label="Student ID or NID" maxLength={80} required disabled={isVerified} value={profile.student_id_number ?? ""} onChange={(event) => setProfile({ ...profile, student_id_number: event.target.value })} />
        </div>

        <fieldset className="favorite-categories">
          <legend>Favorite book categories</legend>
          <div className="category-options">
            {categories.map((category) => <label className="checkbox-option" key={category.slug}>
              <input type="checkbox" disabled={isVerified} checked={profile.favorite_categories.includes(category.slug)} onChange={() => toggleCategory(category.slug)} />
              <span>{category.name}</span>
            </label>)}
          </div>
        </fieldset>
        <div className="field verification-document-field">
          <label className="field-label" htmlFor="verification-document">Student ID/NID photo or scan</label>
          <p className="field-hint">PDF, JPEG, PNG, or WebP, up to 10 MB. Only authorized administrators can view this document.</p>
          <input ref={verificationDocumentInput} id="verification-document" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={isVerified} onChange={handleVerificationDocumentSelect} />
          {selectedVerificationDocument && <p className="field-hint">Selected: {selectedVerificationDocument.name}</p>}
          {profile.verification_document_path && !selectedVerificationDocument && <p className="field-hint">A document is on file and stored privately.</p>}
        </div>
        {!isVerified && <Button type="submit" disabled={saving}>{saving ? "Submitting…" : "Save profile and submit for verification"}</Button>}
      </form>

      {!isVerified && <section className="email-change-section" aria-labelledby="email-change-title">
        <h2 id="email-change-title">Change email address</h2>
        <p>Your saved address changes only after Supabase confirms the new email.</p>
        {emailError && <StatusMessage variant="error">{emailError}</StatusMessage>}
        {emailMessage && <StatusMessage>{emailMessage}</StatusMessage>}
        <form className="email-change-form" onSubmit={changeEmail} noValidate>
          <TextField id="new-email" label="New email address" type="email" autoComplete="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} />
          <Button type="submit" variant="secondary" disabled={emailBusy}>{emailBusy ? "Sending…" : "Send verification link"}</Button>
        </form>
      </section>}
    </section>
  );
}