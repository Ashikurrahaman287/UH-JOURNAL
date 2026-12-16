# Undergraduate Hub Journal

A free, community-driven digital magazine for stories, articles, opinions, experiences, and creative writing.

## Stack

- React, Vite, and TypeScript
- React Router for client-side navigation
- Supabase for PostgreSQL, Auth, and Storage
- Vercel for frontend hosting

## Local development

Prerequisites: Node.js 20.19+ or 22.12+ and npm.

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and configure `SUPABASE_URL` plus `SUPABASE_PUBLISHABLE_KEY` for the existing Undergraduate Hub Library project. The publishable key is intended for browser use; keep `SUPABASE_SECRET_KEY` server-only.
3. Set `SITE_URL` to the confirmed Journal origin when known; it may be left blank in isolated local development to omit canonical URLs.
4. Start Vite with `npm run dev`.

Useful checks:

- `npm run typecheck` checks the TypeScript project.
- `npm run build` creates the production bundle in `dist/`.
- `npm run preview` serves the production bundle locally.

The article editor uses Tiptap and stores structured JSON in the existing `articles.content` column. Save a draft before uploading a cover or inline image; the editor writes to the private `article-images` bucket and registers inline images with `article_media`. The design tokens in `src/styles.css` use the official Undergraduate Hub navy, royal blue, and white palette.

Vite explicitly exposes only the Supabase URL, publishable key, and site URL to browser code, whether provided under the standard names or legacy `VITE_` names. Never put `SUPABASE_SECRET_KEY` or a service-role key in a `VITE_` variable. The current initial Journal schema migration assumes a fresh database and has not been reconciled with the Library schema; review and adapt it against the existing project before applying any migrations.

## Routes

- `/` magazine homepage
- `/articles` public article discovery and search
- `/articles/:slug` article detail
- `/categories` categories
- `/categories/:slug` category articles
- `/authors/:username` public author profile
- `/about`, `/contact`, `/privacy`, `/terms` information pages
- `/partner-guidelines` public instructions for fetching and displaying Journal articles
- `/login` member email one-time-code sign-in
- `/signup` member registration
- `/profile` protected member profile and photo management
- `/reset-password` password recovery callback
- `/write` protected article editor, drafts, preview, and publishing
- private administrator sign-in and control room (not linked from public pages)

The public reading pages, member article editor, article reporting, identity verification, and administrator moderation dashboard use Supabase when configured. Member writing is server-side gated on administrator verification. Some legal/contact text is explicitly marked incomplete and must be reviewed before public launch. See [Supabase database setup](supabase/README.md) for required migrations, OTP email configuration, private server environment, and Auth provider settings.

The Vercel `/robots.txt` and `/sitemap.xml` handlers use the Supabase publishable key and published/public RLS queries. Set `SITE_URL` in Vercel's runtime and build environments. Article metadata is updated in the browser; social crawlers that do not execute JavaScript may need a prerendering layer before launch.

## Public partner article API

Partners and other public websites can read published Journal articles from `GET /api/partners/articles`. No API key or account is required, and the endpoint does not expose write operations. It returns only published articles and public author details.

List articles with optional pagination (default and maximum `limit=6`, `offset` from 0 to 100000):

```text
GET https://journal.undergraduatehub.com/api/partners/articles?limit=6&offset=0
```

Fetch one full article, including its rich-text `content`, author, cover image, and inline image URLs:

```text
GET https://journal.undergraduatehub.com/api/partners/articles?slug=example-article
```

Both responses are JSON. Listing responses contain `data` and `pagination` (`hasMore` and `nextOffset`); article responses contain one article in `data`. Each article includes a canonical `url` when `SITE_URL` is configured. Use `image_url` or `cover_image_url` for the cover image, `author.avatar_url` for the author photo, and the full article's `content` image nodes for inline image URLs. Image URLs expire after 24 hours, so partners should refresh API data regularly rather than persist the image links. Responses allow cross-origin browser reads and are cached briefly. Attribute republished material to its author and link back to its `url`.
