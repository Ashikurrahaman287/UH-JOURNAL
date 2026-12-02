# Supabase database setup

This directory contains the Journal's ordered schema, Auth-support, public-search, and verified-member/admin-auth migrations. They have not been applied to any remote project. The initial schema assumes a fresh Supabase database and has not been reconciled with the existing Undergraduate Hub Library schema. Do not create a separate production Auth/database project or apply these migrations to the Library project until schema compatibility and migration conflicts have been reviewed.

## Local validation

Install the Supabase CLI and Docker Desktop, then run these commands from the repository root:

```powershell
supabase start
supabase migration up --local
supabase db lint --local
```

The local project ID in `config.toml` is only a CLI alias. It is not a hosted project reference. The migration is designed for a new Journal database and deliberately fails if either named Storage bucket already exists with different settings. Do not run database reset commands against any existing project.

## Connect a new hosted project

1. Review the existing Undergraduate Hub Library Supabase schema and identify the existing Auth, profile, and storage contracts.
2. Reconcile the Journal migrations with those contracts before linking a production project; in particular, the fresh-database initial schema cannot be applied unchanged where its tables or buckets already exist.
3. Install the Supabase CLI and authenticate locally with `supabase login`.
4. Link only the confirmed Library project: `supabase link --project-ref <LIBRARY_PROJECT_REF>`.
5. Review the pending migration with `supabase db push --dry-run`.
6. After checking the target project and approving the SQL, explicitly apply the reconciled migrations with `supabase db push`.
7. Add the existing project's URL and publishable key to the local `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The publishable key is intended for browser use; keep the secret key out of browser code and all `VITE_` variables.
8. In Vercel, set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SITE_URL` for the applicable deployment environment. `VITE_SITE_URL` must be the confirmed Journal origin, such as `https://journal.undergraduatehub.com`, with no path suffix.

The local `.env.local` uses the supplied project URL and publishable key, and remains ignored by Git. No remote project link, migration, bucket, policy, or schema change has been applied. Production integration remains blocked on reconciling the Journal schema with the existing Library database.

## Member and administrator access

- Configure the Supabase email provider and its sign-in template to include the numeric `{{ .Token }}` value. Member login/signup and the administrator's second verification step use Supabase email OTP; the administrator flow first validates the password server-side and only sends a code to the two allowlisted addresses.
- Apply every migration, including `20261202000100_verified_members_admin_auth.sql`, before enabling identity uploads or administrator access. The `identity-documents` bucket is private; only the two allowlisted administrators can create signed read URLs. Confirm the storage policies and test access with both a member and an administrator.
- The only administrator email addresses accepted by the database and Vercel OTP endpoints are `Ashik@undergraduatehub.com` and `Jannat@undergraduatehub.com` (case-insensitive). Create/confirm each account through Supabase Auth, then assign the admin role through the trusted SQL editor:

```sql
INSERT INTO app_private.user_roles (user_id, role)
SELECT id, 'admin'
FROM auth.users
WHERE lower(email) IN ('ashik@undergraduatehub.com', 'jannat@undergraduatehub.com')
ON CONFLICT (user_id, role) DO NOTHING;
```

- In Vercel, configure `SUPABASE_SECRET_KEY` and `ADMIN_OTP_ENCRYPTION_KEY` as server-only variables alongside the Supabase URL and publishable key. `ADMIN_OTP_ENCRYPTION_KEY` must be a base64 encoding of 32 cryptographically random bytes. The two `/api/admin/*` handlers validate the password through Supabase Auth, then request a Supabase email OTP; a time-limited, one-use challenge binds that OTP to the password-verified session. Never expose the secret key or encryption key in `VITE_` variables or source control. The allowlisted admin emails are OTP recipients, not outbound email sender addresses.
- The administrator sign-in and dashboard are intentionally unlinked from public pages, and `/admin` is not a route. The route name is not a security control: database RLS, allowlisted email checks, trusted RPC authorization, and the server-side OTP flow enforce access.
- Member verification data is private. Identity documents accept PDF/JPEG/PNG/WebP up to 10 MiB. Verify the Supabase Auth email provider is authenticated and deliverable, and test password, OTP expiry, wrong-code attempt limits, user-level RLS, verification approval/rejection, and restriction expiry in a staging project before launch.

The Vercel rewrites route `/robots.txt` and `/sitemap.xml` to serverless handlers. The sitemap queries only published articles, active article categories, and the approved `public_author_profiles` view using the publishable key and existing RLS. It contains no drafts. The canonical URL and sitemap origin are omitted or unavailable until `VITE_SITE_URL` is configured.

The public search RPC is `search_published_articles`. It uses a generated full-text vector for titles and excerpts, is `SECURITY INVOKER`, explicitly filters `status = 'published'`, relies on the existing article RLS policy, and bounds each result page. The additional Storage policy grants reads only when an object is the cover of a published article.

## Auth provider and redirects

Before testing member pages in a local or hosted environment:

1. In Supabase Authentication > Providers, enable Email and password sign-in. Do not enable Phone sign-in unless an SMS provider is configured and verified.
2. Set the password policy to at least 10 characters with uppercase, lowercase, and numeric characters, matching frontend checks. Supabase may apply a stricter policy.
3. Set the Auth Site URL to your actual Journal origin. Add exact redirect URLs for local development (`http://localhost:5173/**`, `http://127.0.0.1:5173/**`) and the Journal's Vercel/custom domain to the redirect allowlist.
4. Allow `/login`, `/profile`, and `/reset-password` callback paths. Password recovery uses `/reset-password`; email changes use `/profile` after confirmation.
5. Configure a deliverable email provider/SMTP before relying on email confirmation, password recovery, or email changes. The app reports provider/redirect failures instead of claiming verification succeeded.
6. Choose whether signup email confirmation is required. With confirmation enabled, the profile is seeded by the Auth database trigger from signup metadata; the user cannot use the profile page until a valid session exists. With confirmation disabled, Supabase returns an active session and the page can be entered immediately.

Phone numbers are normalized and saved privately as profile contact data. They are explicitly marked unverified unless Supabase Auth later confirms a phone through its configured provider. This application does not initiate SMS or implement OTP.

## Administrator role maintenance

There is no default administrator and no client-editable admin flag. Role assignment is limited to the two authorized email addresses described above. To revoke access, delete the matching role row using the trusted SQL Editor. The `app_private` schema is not exposed through the Data API, and authenticated clients have no table grants or RLS policies for `user_roles`.

## Security and behavior notes

- `profiles` is private to its owner. Email and verification status are synchronized from `auth.users`; email changes go through Supabase Auth confirmation. Phone is private profile contact data; user edits reset its verified flag, and only a confirmed Supabase Auth phone event can mark it verified. `public_author_profiles` exposes only username, display name, optional university/college and department, and avatar path; a username opts a profile into this public projection.
- The auth support migration seeds `full_name`, `username`, and the unverified phone value from Supabase Auth signup metadata, so email-confirmation flows do not require a browser session to create the profile. `ensure_my_profile()` is an authenticated, no-argument recovery RPC bound to `auth.uid()`. `username_is_available()` returns only a boolean and the unique case-insensitive index remains the final authority.
- Favorite book selections are stored as slugs in `profiles.favorite_categories`, validated against `favorite_book_categories`. This is independent of the article `categories` table.
- Article content is JSONB suitable for a structured editor. Verified members can publish immediately; profile verification and active posting restrictions are enforced in the database. Admin hiding/restoring goes through role-checked moderation functions and records a reason in `moderation_actions`.
- The protected writing page creates and edits articles using the signed-in user's identity, saves drafts, publishes immediately, and previews structured content. Inline image paths are registered in `article_media`; cover and inline files use the private `article-images` bucket and existing owner/publication-scoped Storage policies. No RLS policy was weakened for the editor.
- The editor uploads only after an owned draft/article exists. Inline objects are registered to that article, and cover-image paths are updated only after Storage upload succeeds. Replacing/removing article images attempts owner-authorized cleanup; PostgreSQL cascades the media row, not the Storage object.
- Members may report published articles, comments, and public member profiles. Reports are private to admins; reporter identity and moderation state cannot be selected or changed by ordinary members. Reports do not hide or delete content automatically.
- Both image buckets are private. Avatar objects can be read only by their owner or when referenced by a public author profile. Article objects can be read by their owner/admin or when linked through `article_media` to a published article. Use Storage downloads or signed URLs; do not construct public-bucket URLs. Article media rows cascade away when an article is deleted, but Storage objects are not deleted by PostgreSQL; a later trusted cleanup operation should remove orphaned files.
- Bucket settings cap avatars at 5 MiB and article images at 10 MiB and allow JPEG, PNG, WebP, and AVIF only. Storage MIME metadata and browser file checks do not prove the file's actual byte signature. If strict content sniffing/re-encoding is required, add a trusted upload-validation function before accepting the file as published media.
- The per-member/per-article unique constraint prevents duplicate reports, but this migration does not implement time-window rate limiting. Add that in a trusted reporting endpoint before opening reports broadly to reduce abuse.
- Vercel updates canonical and Open Graph tags in the browser. Some link-preview crawlers do not execute JavaScript; if those previews are a launch requirement, add an approved prerendering/rendering layer without exposing private profile data.