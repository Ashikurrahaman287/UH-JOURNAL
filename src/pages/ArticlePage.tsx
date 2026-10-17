import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArticleCard } from "../components/ArticleCard";
import { Button } from "../components/Button";
import { RichTextContent } from "../components/RichTextContent";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getPublishedArticleBySlug, getPublishedArticles, type ArticleDetail, type ArticleSummary } from "../lib/journal";
import { env } from "../lib/env";
import { usePageMeta } from "../lib/usePageMeta";

export function ArticlePage() {
  const { slug = "" } = useParams();
  const { client } = useAuth();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [related, setRelated] = useState<ArticleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestNumber = useRef(0);
  const authorName = article?.author?.display_name || (article?.author?.username ? `@${article.author.username}` : "Community author");

  usePageMeta({
    title: article?.title ?? "Journal story",
    description: article?.excerpt || "Read a story from the Undergraduate Hub Journal community.",
    path: `/articles/${encodeURIComponent(slug)}`,
    image: article?.cover_image_url,
    type: "article",
    noIndex: !article,
  });

  useEffect(() => {
    const thisRequest = ++requestNumber.current;
    if (!client) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setArticle(null);
    setRelated([]);
    void (async () => {
      try {
        const result = await getPublishedArticleBySlug(client, slug);
        if (!active || thisRequest !== requestNumber.current) return;
        setArticle(result);
        if (!result) return;
        const relatedPage = await getPublishedArticles(client, {
          categorySlug: result.category_slug,
          authorId: result.category_slug ? null : result.author_id,
          excludeSlug: result.slug,
          limit: 3,
        });
        if (active && thisRequest === requestNumber.current) setRelated(relatedPage.articles);
      } catch (loadError) {
        if (active && thisRequest === requestNumber.current) {
          setError(loadError instanceof Error ? loadError.message : "This article could not be loaded.");
        }
      } finally {
        if (active && thisRequest === requestNumber.current) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [client, slug]);

  const structuredArticle = article ? {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.excerpt ?? undefined,
    datePublished: article.published_at,
    image: article.cover_image_url ?? undefined,
    author: article.author ? {
      "@type": "Person",
      name: article.author.display_name,
      url: article.author.username && env.siteUrl ? `${env.siteUrl}/authors/${encodeURIComponent(article.author.username)}` : undefined,
    } : undefined,
    mainEntityOfPage: env.siteUrl ? `${env.siteUrl}/articles/${encodeURIComponent(article.slug)}` : undefined,
  } : null;
  const structuredData = structuredArticle ? JSON.stringify(structuredArticle).replace(/</g, "\\u003c") : "";

  return (
    <>
      {structuredData && <script type="application/ld+json">{structuredData}</script>}
      {loading
        ? <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Loading article…</StatusMessage></section>
        : error
          ? <section className="page-container page-section narrow-shell"><StatusMessage variant="error">{error}</StatusMessage><Link className="text-link" to="/articles">Browse published articles <span aria-hidden="true">&#8594;</span></Link></section>
          : !client
            ? <section className="page-container page-section narrow-shell"><StatusMessage>Connect a Journal Supabase project to read published articles.</StatusMessage></section>
            : !article
              ? <section className="page-container page-section narrow-shell"><p className="eyebrow">Journal story</p><h1 className="page-title">Story not found</h1><StatusMessage>This article is unavailable or is not published.</StatusMessage><Link className="text-link" to="/articles">Return to published articles <span aria-hidden="true">&#8594;</span></Link></section>
              : <>
                  <article className="page-container article-reading-shell" aria-labelledby="article-title">
                    <header className="article-reading-header">
                      {article.category_name && <Link className="article-category" to={`/categories/${encodeURIComponent(article.category_slug ?? "")}`}>{article.category_name}</Link>}
                      <h1 id="article-title">{article.title}</h1>
                      <div className="article-reading-byline">
                        {article.author?.avatar_url
                          ? <img className="article-reading-avatar" src={article.author.avatar_url} alt="" />
                          : <span className="article-reading-avatar article-reading-avatar--empty" aria-hidden="true">{authorName.slice(0, 1).toUpperCase()}</span>}
                        <span className="article-reading-author">
                          {article.author?.username
                            ? <Link to={`/authors/${encodeURIComponent(article.author.username)}`}>{authorName}</Link>
                            : authorName}
                          {(article.author?.university_college || article.author?.department) && <small>{[article.author.university_college, article.author.department].filter(Boolean).join(" · ")}</small>}
                        </span>
                        <time dateTime={article.published_at}>{new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(article.published_at))}</time>
                      </div>
                    </header>

                    {article.cover_image_url && <figure className="article-cover-image"><img src={article.cover_image_url} alt={article.title} fetchPriority="high" /></figure>}
                    {article.excerpt && <p className="article-deck">{article.excerpt}</p>}
                    <RichTextContent content={article.content} imageUrls={article.image_urls} />

                    <section className="article-report-section" aria-labelledby="report-title">
                      <div>
                        <h2 id="report-title">See a concern?</h2>
                        <p>Article reporting is being prepared and is not available yet.</p>
                      </div>
                      <Button type="button" variant="secondary" disabled aria-describedby="report-dependency">Report article</Button>
                      <span className="visually-hidden" id="report-dependency">Report submission will be added in Task 08. This button does not submit a report.</span>
                    </section>

                    {related.length > 0 && <section className="article-related-section" aria-labelledby="related-title">
                      <div className="section-heading"><div><p className="eyebrow">Keep reading</p><h2 id="related-title">Related articles</h2></div></div>
                      <div className="article-grid">{related.map((item) => <ArticleCard article={item} key={item.id} />)}</div>
                    </section>}
                  </article>
                </>}
    </>
  );
}