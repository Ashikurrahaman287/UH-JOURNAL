# Undergraduate Hub Journal - Waiting for Premium VsCODE

A free, community-driven digital magazine for stories, articles, opinions, experiences, and creative writing.

## Stack

- React, Vite, and TypeScript
- React Router for client-side navigation
- Supabase for PostgreSQL, Auth, and Storage
- Vercel for frontend hosting

## Local development

Prerequisites: Node.js 20.19+ or 22.12+ and npm.

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and add a dedicated Journal Supabase project URL and publishable/anonymous key when one is ready. Configure the server-only admin OTP secrets in the hosting provider, never in browser-exposed `VITE_` variables. The app can run without Supabase configuration.
3. Set `VITE_SITE_URL` to the Journal's confirmed public origin when one is configured; leave it blank locally to omit canonical URLs.
4. Start Vite with `npm run dev`.

Useful checks:

- `npm run typecheck` checks the TypeScript project.
- `npm run build` creates the production bundle in `dist/`.
- `npm run preview` serves the production bundle locally.

The article editor uses Tiptap and stores structured JSON in the existing `articles.content` column. Save a draft before uploading a cover or inline image; the editor writes to the private `article-images` bucket and registers inline images with `article_media`. The design tokens in `src/styles.css` use the official Undergraduate Hub navy, royal blue, and white palette.

Do not put a Supabase service-role key in any `VITE_` variable. Values with the `VITE_` prefix are included in browser code. Apply the versioned database migrations in `supabase/migrations/` to the dedicated Journal project before using article search, profile management, or private image storage.

## Routes

- `/` magazine homepage
- `/articles` public article discovery and search
- `/articles/:slug` article detail
- `/categories` categories
- `/categories/:slug` category articles
- `/authors/:username` public author profile
- `/about`, `/contact`, `/privacy`, `/terms` information pages
- `/login` member email one-time-code sign-in
- `/signup` member registration
- `/profile` protected member profile and photo management
- `/reset-password` password recovery callback
- `/write` protected article editor, drafts, preview, and publishing
- `/ashik-loves-jannat/login` private, two-step administrator sign-in (not linked publicly)
- `/ashik-loves-jannat/dashboard` administrator control room

The public reading pages, member article editor, article reporting, identity verification, and administrator moderation dashboard use Supabase when configured. Member writing is server-side gated on administrator verification. Some legal/contact text is explicitly marked incomplete and must be reviewed before public launch. See [Supabase database setup](supabase/README.md) for required migrations, OTP email configuration, private server environment, and Auth provider settings.

The Vercel `/robots.txt` and `/sitemap.xml` handlers use the public Supabase key and published/public RLS queries. Set `VITE_SITE_URL` in Vercel's runtime environment as well as its build environment. Article metadata is updated in the browser; social crawlers that do not execute JavaScript may need a prerendering layer before launch.
