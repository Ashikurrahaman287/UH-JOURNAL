import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ArticleGrid } from "../components/ArticleGrid";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getArticleCategories, getPublishedArticles, type ArticleCategory, type ArticleSummary } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";

const pageSize = 12;

export function ArticlesPage() {
  const { client } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const query = searchParams.get("q")?.slice(0, 100) ?? "";
  const categorySlug = searchParams.get("category") ?? "";
  const [draftQuery, setDraftQuery] = useState(query);
  const [selectedCategory, setSelectedCategory] = useState(categorySlug);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestNumber = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);

  usePageMeta({
    title: "Explore articles",
    description: "Search and browse published stories, opinions, poetry, and experiences from the Undergraduate Hub community.",
    path: "/articles",
    noIndex: Boolean(query || categorySlug),
  });

  useEffect(() => { setDraftQuery(query); }, [query]);
  useEffect(() => { setSelectedCategory(categorySlug); }, [categorySlug]);
  useEffect(() => {
    if (location.hash === "#search") searchInput.current?.focus();
  }, [location.hash]);

  useEffect(() => {
    if (!client) {
      setCategories([]);
      return;
    }
    let active = true;
    void getArticleCategories(client).then((items) => {
      if (active) setCategories(items);
    }).catch(() => {
      if (active) setError("Article categories could not be loaded.");
    });
    return () => { active = false; };
  }, [client]);

  useEffect(() => {
    const thisRequest = ++requestNumber.current;
    if (!client) {
      setArticles([]);
      setLoading(false);
      setError("");
      return;
    }
    setArticles([]);
    setHasMore(false);
    setLoadingMore(false);
    setLoading(true);
    setError("");
    void getPublishedArticles(client, { query, categorySlug, limit: pageSize }).then((page) => {
      if (thisRequest !== requestNumber.current) return;
      setArticles(page.articles);
      setHasMore(page.hasMore);
    }).catch((loadError: unknown) => {
      if (thisRequest !== requestNumber.current) return;
      setError(loadError instanceof Error ? loadError.message : "Articles could not be loaded.");
      setArticles([]);
      setHasMore(false);
    }).finally(() => {
      if (thisRequest === requestNumber.current) setLoading(false);
    });
  }, [client, query, categorySlug]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (draftQuery.trim()) next.set("q", draftQuery.trim().slice(0, 100));
    if (selectedCategory) next.set("category", selectedCategory);
    setSearchParams(next);
  }

  function clearFilters() {
    setDraftQuery("");
    setSelectedCategory("");
    setSearchParams({});
  }

  async function loadMore() {
    if (!client || loadingMore || !hasMore) return;
    const thisRequest = requestNumber.current;
    setLoadingMore(true);
    setError("");
    try {
      const page = await getPublishedArticles(client, {
        query,
        categorySlug,
        offset: articles.length,
        limit: pageSize,
      });
      if (thisRequest === requestNumber.current) {
        setArticles((current) => [...current, ...page.articles]);
        setHasMore(page.hasMore);
      }
    } catch (loadError) {
      if (thisRequest === requestNumber.current) setError(loadError instanceof Error ? loadError.message : "More articles could not be loaded.");
    } finally {
      if (thisRequest === requestNumber.current) setLoadingMore(false);
    }
  }

  return (
    <section className="page-container page-section discovery-shell" aria-labelledby="articles-title">
      <p className="eyebrow">The public journal</p>
      <h1 id="articles-title" className="page-title">Explore articles</h1>
      <p className="page-intro">Find a story, a point of view, or a new way to see campus life.</p>

      <form className="article-search-form" onSubmit={submitSearch} role="search">
        <label className="field search-query-field" htmlFor="article-search">
          <span className="field-label">Search published articles</span>
          <input ref={searchInput} id="article-search" name="q" type="search" maxLength={100} value={draftQuery} onChange={(event) => setDraftQuery(event.target.value)} placeholder="Title or excerpt" />
        </label>
        <label className="field category-filter-field" htmlFor="article-category-filter">
          <span className="field-label">Category</span>
          <select id="article-category-filter" value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((category) => <option value={category.slug} key={category.id}>{category.name}</option>)}
          </select>
        </label>
        <Button type="submit">Search</Button>
        {(query || categorySlug) && <Button type="button" variant="secondary" onClick={clearFilters}>Clear</Button>}
      </form>

      <div className="discovery-results-heading">
        <h2>{query || categorySlug ? "Search results" : "Latest published"}</h2>
        <span>Newest first</span>
      </div>
      {!client && <StatusMessage>Connect a Journal Supabase project to load published articles.</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading published articles…</StatusMessage>
        : client && <ArticleGrid articles={articles} emptyMessage={query || categorySlug ? "No published articles match these filters." : "No published articles yet. The first story could be yours."} />}
      {hasMore && <div className="load-more-row"><Button type="button" variant="secondary" disabled={loadingMore} onClick={() => { void loadMore(); }}>{loadingMore ? "Loading…" : "Load more"}</Button></div>}
    </section>
  );
}