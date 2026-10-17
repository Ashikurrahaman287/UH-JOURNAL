# Supabase database setup

This directory contains the Journal's ordered schema, Auth-support, and public-search migrations. They have not been applied to any remote project. Create a separate Supabase project for Undergraduate Hub Journal; do not reuse Undergraduate Hub Library credentials or project settings.

## Local validation

Install the Supabase CLI and Docker Desktop, then run these commands from the repository root:

```powershell
supabase start
supabase migration up --local
supabase db lint --local
```

The local project ID in `config.toml` is only a CLI alias. It is not a hosted project reference. The migration is designed for a new Journal database and deliberately fails if either named Storage bucket already exists with different settings. Do not run database reset commands against any existing project.

## Connect a new hosted project

1. Create a new Supabase project dedicated to Undergraduate Hub Journal.
2. Install the Supabase CLI and authenticate locally with `supabase login`.
3. Link only the new Journal project: `supabase link --project-ref <JOURNAL_PROJECT_REF>`.
4. Review the pending migration with `supabase db push --dry-run`.
5. After checking the target project and approving the SQL, explicitly apply it with `supabase db push`.
6. Add that project's URL and publishable/anonymous key to the local `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Keep service-role credentials out of browser code and `VITE_` variables.
7. In Vercel, set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SITE_URL` for the applicable deployment environment. `VITE_SITE_URL` must be the confirmed Journal origin, such as the assigned Vercel URL or the configured custom domain, with no path suffix.

No remote link, credentials, buckets, policies, or schema were configured by this task.

The Vercel rewrites route `/robots.txt` and `/sitemap.xml` to serverless handlers. The sitemap queries only published articles, active article categories, and the approved `public_author_profiles` view using the anon key and existing RLS. It contains no drafts. The canonical URL and sitemap origin are omitted or unavailable until `VITE_SITE_URL` is configured.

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

## Administrator bootstrap

There is no default administrator and no client-editable admin flag. After a trusted operator creates and verifies the intended admin account, obtain that account's Auth UUID in the Supabase dashboard and run this once in that Journal project's SQL Editor:

```sql
INSERT INTO app_private.user_roles (user_id, role)
VALUES ('<verified-admin-auth-user-uuid>', 'admin')
ON CONFLICT (user_id, role) DO NOTHING;
```

The `app_private` schema is not exposed through the Data API, and authenticated clients have no table grants or RLS policies for `user_roles`. To revoke access, delete that exact role row using the trusted SQL Editor. Never grant admin based on profile metadata, an email supplied by the client, or a frontend flag.

## Security and behavior notes

- `profiles` is private to its owner. Email and verification status are synchronized from `auth.users`; email changes go through Supabase Auth confirmation. Phone is private profile contact data; user edits reset its verified flag, and only a confirmed Supabase Auth phone event can mark it verified. `public_author_profiles` exposes only username, display name, optional university/college and department, and avatar path; a username opts a profile into this public projection.
- The auth support migration seeds `full_name`, `username`, and the unverified phone value from Supabase Auth signup metadata, so email-confirmation flows do not require a browser session to create the profile. `ensure_my_profile()` is an authenticated, no-argument recovery RPC bound to `auth.uid()`. `username_is_available()` returns only a boolean and the unique case-insensitive index remains the final authority.
- Favorite book selections are stored as slugs in `profiles.favorite_categories`, validated against `favorite_book_categories`. This is independent of the article `categories` table.
- Article content is JSONB suitable for a structured editor. RLS permits immediate publication by the author; no approval state exists. Admin hiding/restoring goes through the role-checked `moderate_article` function and records a reason in `moderation_actions`.
- The protected writing page creates and edits articles using the signed-in user's identity, saves drafts, publishes immediately, and previews structured content. Inline image paths are registered in `article_media`; cover and inline files use the private `article-images` bucket and existing owner/publication-scoped Storage policies. No RLS policy was weakened for the editor.
- The editor uploads only after an owned draft/article exists. Inline objects are registered to that article, and cover-image paths are updated only after Storage upload succeeds. Replacing/removing article images attempts owner-authorized cleanup; PostgreSQL cascades the media row, not the Storage object.
- Reporters may submit one report per published article. Reports are private to admins; reporter identity and moderation state cannot be selected or changed by ordinary members. Reports do not hide or delete articles.
- Both image buckets are private. Avatar objects can be read only by their owner or when referenced by a public author profile. Article objects can be read by their owner/admin or when linked through `article_media` to a published article. Use Storage downloads or signed URLs; do not construct public-bucket URLs. Article media rows cascade away when an article is deleted, but Storage objects are not deleted by PostgreSQL; a later trusted cleanup operation should remove orphaned files.
- Bucket settings cap avatars at 5 MiB and article images at 10 MiB and allow JPEG, PNG, WebP, and AVIF only. Storage MIME metadata and browser file checks do not prove the file's actual byte signature. If strict content sniffing/re-encoding is required, add a trusted upload-validation function before accepting the file as published media.
- The per-member/per-article unique constraint prevents duplicate reports, but this migration does not implement time-window rate limiting. Add that in a trusted reporting endpoint before opening reports broadly to reduce abuse.
- Vercel updates canonical and Open Graph tags in the browser. Some link-preview crawlers do not execute JavaScript; if those previews are a launch requirement, add an approved prerendering/rendering layer without exposing private profile data.