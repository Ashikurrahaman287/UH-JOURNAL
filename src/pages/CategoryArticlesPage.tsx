import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArticleGrid } from "../components/ArticleGrid";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getArticleCategories, getPublishedArticles, type ArticleCategory, type ArticleSummary } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";

const pageSize = 12;

export function CategoryArticlesPage() {
  const { slug = "" } = useParams();
  const { client } = useAuth();
  const [category, setCategory] = useState<ArticleCategory | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestNumber = useRef(0);
  usePageMeta({
    title: category?.name ?? "Category",
    description: category?.description ?? "Published articles in the Undergraduate Hub Journal.",
    path: `/categories/${encodeURIComponent(slug)}`,
    noIndex: !category,
  });

  useEffect(() => {
    if (!client) {
      setLoading(false);
      return;
    }
    requestNumber.current += 1;
    let active = true;
    setLoading(true);
    setError("");
    setCategory(null);
    setArticles([]);
    setHasMore(false);
    setLoadingMore(false);
    void Promise.all([
      getArticleCategories(client),
      getPublishedArticles(client, { categorySlug: slug, limit: pageSize }),
    ]).then(([allCategories, page]) => {
      if (!active) return;
      const found = allCategories.find((item) => item.slug === slug) ?? null;
      setCategory(found);
      setArticles(found ? page.articles : []);
      setHasMore(Boolean(found && page.hasMore));
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "This category could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [client, slug]);

  async function loadMore() {
    if (!client || !category || loadingMore || !hasMore) return;
    const thisRequest = requestNumber.current;
    setLoadingMore(true);
    try {
      const page = await getPublishedArticles(client, { categorySlug: slug, offset: articles.length, limit: pageSize });
      if (thisRequest === requestNumber.current) {
        setArticles((current) => [...current, ...page.articles]);
        setHasMore(page.hasMore);
      }
    } catch {
      if (thisRequest === requestNumber.current) setError("More articles could not be loaded. Please try again.");
    } finally {
      if (thisRequest === requestNumber.current) setLoadingMore(false);
    }
  }

  return (
    <section className="page-container page-section discovery-shell" aria-labelledby="category-title">
      <p className="eyebrow"><Link to="/categories">Categories</Link></p>
      <h1 id="category-title" className="page-title">{category?.name ?? (client ? "Category not found" : "Article category")}</h1>
      {category?.description && <p className="page-intro">{category.description}</p>}
      {!client && <StatusMessage>Connect a Journal Supabase project to load this category.</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading published articles…</StatusMessage>
        : category
          ? <ArticleGrid articles={articles} emptyMessage="No published articles in this category yet." />
          : client && <StatusMessage>This category is not available.</StatusMessage>}
      {hasMore && <div className="load-more-row"><Button type="button" variant="secondary" disabled={loadingMore} onClick={() => { void loadMore(); }}>{loadingMore ? "Loading…" : "Load more"}</Button></div>}
    </section>
  );
}