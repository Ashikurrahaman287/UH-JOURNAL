import { Link } from "react-router-dom";
import type { ArticleSummary } from "../lib/journal";

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? ""
    : new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function ArticleCard({ article }: { article: ArticleSummary }) {
  const authorName = article.author?.display_name || (article.author?.username ? `@${article.author.username}` : "Community author");

  return (
    <Link className="article-card-link" to={`/articles/${encodeURIComponent(article.slug)}`} aria-label={`Read ${article.title}`}>
      <article className="article-card">
        <div className="article-card-cover">
          {article.cover_image_url
            ? <img src={article.cover_image_url} alt="" loading="lazy" decoding="async" />
            : <div className="article-card-cover-empty" aria-hidden="true"><span>UHJ</span></div>}
        </div>
        <div className="article-card-copy">
          {article.category_name && <span className="article-category">{article.category_name}</span>}
          <h3>{article.title}</h3>
          {article.excerpt && <p className="article-card-excerpt">{article.excerpt}</p>}
          <div className="article-card-byline">
            <span className="article-avatar" aria-hidden="true">
              {article.author?.avatar_url
                ? <img src={article.author.avatar_url} alt="" loading="lazy" decoding="async" />
                : <span>{authorName.slice(0, 1).toUpperCase()}</span>}
            </span>
            <span className="article-author-name">{authorName}</span>
            {article.published_at && <time dateTime={article.published_at}>{formatDate(article.published_at)}</time>}
          </div>
        </div>
      </article>
    </Link>
  );
}