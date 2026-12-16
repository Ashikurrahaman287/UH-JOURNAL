import { Link } from "react-router-dom";
import { usePageMeta } from "../lib/usePageMeta";

const listExample = `const endpoint = "https://journal.undergraduatehub.com/api/partners/articles";
const response = await fetch(\`\${endpoint}?limit=6&offset=0\`);

if (!response.ok) {
  throw new Error("Journal articles could not be loaded");
}

const { data: articles, pagination } = await response.json();

for (const article of articles) {
  const card = document.createElement("article");
  const imageUrl = article.image_url || article.cover_image_url;
  if (imageUrl) {
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = article.title;
    image.loading = "lazy";
    card.append(image);
  }
  const title = document.createElement("a");
  title.href = article.url;
  title.textContent = article.title;
  card.append(title);
  document.querySelector("#journal-articles")?.append(card);
}

console.log("More articles:", pagination.hasMore);`;

const detailExample = `const endpoint = "https://journal.undergraduatehub.com/api/partners/articles";
const response = await fetch(\`\${endpoint}?slug=example-article\`);
const { data: article } = await response.json();

console.log(article.title);
console.log(article.author?.display_name);
console.log(article.cover_image_url);
console.log(article.content); // Rich-text JSON; image nodes have usable src URLs`;

export function PartnerGuidelinesPage() {
  usePageMeta({
    title: "Partner article guidelines",
    description: "Guidelines for partners and public websites that want to display published Undergraduate Hub Journal articles.",
    path: "/partner-guidelines",
  });

  return (
    <article className="page-container page-section narrow-shell information-page partner-guidelines">
      <p className="eyebrow">Undergraduate Hub Journal</p>
      <h1 className="page-title">Display Journal articles on your website</h1>
      <p className="information-paragraph">
        Any website can fetch and display our published articles using the public, read-only JSON API.
        No account, API key, or approval is needed.
      </p>

      <section>
        <h2>List published articles</h2>
        <p className="information-paragraph">
          Request the endpoint below to get article summaries, public author details, cover images, and pagination.
        </p>
        <pre><code>{listExample}</code></pre>
        <p className="information-paragraph">
          Use <code>limit</code> from 1 to 6 and <code>offset</code> from 0 to 100000.
          The default and maximum page size is 6. Continue while <code>pagination.hasMore</code> is true, using
          {" "}<code>pagination.nextOffset</code> for the next request.
        </p>
      </section>

      <section>
        <h2>Fetch a complete article</h2>
        <p className="information-paragraph">
          Fetch an individual article by its slug to receive its full rich-text content, category, author,
          cover image, and inline images.
        </p>
        <pre><code>{detailExample}</code></pre>
      </section>

      <section>
        <h2>What you can expect</h2>
        <ul>
          <li>Only published articles are returned; drafts and hidden articles are not publicly available.</li>
          <li>Requests use <code>GET</code> and responses are JSON. Browser requests from other origins are allowed.</li>
          <li>For article cards, set the image element's <code>src</code> to <code>image_url</code> (or <code>cover_image_url</code> as a fallback), not <code>cover_image_path</code>.</li>
          <li>Article content uses structured rich-text JSON. Image nodes contain a <code>src</code> URL suitable for displaying the image.</li>
          <li>Cover images are available as both <code>image_url</code> and <code>cover_image_url</code>; public author profiles include <code>display_name</code>, <code>username</code>, and optional <code>avatar_url</code>.</li>
          <li>Image URLs are temporary and expire after 24 hours. Refresh API data regularly instead of saving those URLs permanently.</li>
          <li>Responses are briefly cached. Handle non-success HTTP responses, including 404 for an unknown or unpublished slug.</li>
        </ul>
      </section>

      <section>
        <h2>Attribution and content rights</h2>
        <p className="information-paragraph">
          When displaying an article, show its author attribution and link to its canonical <code>url</code> when provided.
          The API makes published content readable; it does not transfer copyright or rights to third-party material
          included in an article. Respect author rights and any applicable content permissions.
        </p>
      </section>

      <p className="information-paragraph">
        Browse the <Link className="text-link" to="/articles">Journal articles</Link> or review our{" "}
        <Link className="text-link" to="/terms">Terms of Use</Link>.
      </p>
    </article>
  );
}
