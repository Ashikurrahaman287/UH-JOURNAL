import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ActionLink } from "../components/ActionLink";
import { ArticleCard } from "../components/ArticleCard";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getArticleCategories, getPublishedArticles, type ArticleCategory, type ArticleSummary } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";

export function HomePage() {
  const { client, user } = useAuth();
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [articleError, setArticleError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  usePageMeta({
    title: "Undergraduate Hub Journal",
    description: "A free, community-driven journal for student stories, ideas, experiences, and creative writing.",
    path: "/",
  });

  useEffect(() => {
    if (!client) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void Promise.allSettled([
      getPublishedArticles(client, { limit: 7 }),
      getArticleCategories(client),
    ]).then((results) => {
      if (!active) return;
      const [articleResult, categoryResult] = results;
      if (articleResult.status === "fulfilled") {
        setArticles(articleResult.value.articles);
      } else {
        setArticleError("Published articles could not be loaded. Check your connection and try again.");
      }
      if (categoryResult.status === "fulfilled") {
        setCategories(categoryResult.value);
      } else {
        setCategoryError("Article categories could not be loaded.");
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [client]);

  const featured = articles[0];
  const recentArticles = featured ? articles.slice(1) : articles;

  return (
    <>
      <section className="home-hero page-container" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-rule" /> A journal by the university community</p>
          <h1 id="home-title">A place for<br /><span>your point of view.</span></h1>
          <p className="hero-description">
            Stories, perspectives, experiences, and creative work, shared freely by the people living them.
          </p>
          <div className="hero-actions">
            <ActionLink to="/articles">Explore articles <span aria-hidden="true">&#8594;</span></ActionLink>
            {user
              ? <ActionLink to="/write" variant="secondary">Write an article</ActionLink>
              : <ActionLink to="/signup" variant="secondary">Join the journal</ActionLink>}
          </div>
        </div>
        <div className="hero-aside" aria-label="Journal principles">
          <span className="aside-index">READ / WRITE / SHARE</span>
          <p>Every voice<br />has a page.<br /><em>Start yours.</em></p>
          <span className="aside-rule" aria-hidden="true" />
          <span className="aside-note">Free to read. Open to publish.</span>
        </div>
      </section>

      <section className="home-publication-section page-container" aria-labelledby="featured-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Fresh from the journal</p>
            <h2 id="featured-title">Latest writing</h2>
          </div>
          <Link className="text-link" to="/articles">All articles <span aria-hidden="true">&#8594;</span></Link>
        </div>
        {!client && <StatusMessage>Connect a Journal Supabase project to load published writing.</StatusMessage>}
        {articleError && <StatusMessage variant="error">{articleError}</StatusMessage>}
        {loading
          ? <StatusMessage variant="loading">Loading the latest articles…</StatusMessage>
          : !client || articleError
            ? null
            : featured
            ? <div className="featured-article-layout">
                <ArticleCard article={featured} />
                <div className="featured-note">
                  <span className="aside-index">LATEST ENTRY</span>
                  <p>Read something that stays with you. Then add your own voice.</p>
                </div>
              </div>
            : <div className="first-story-empty">
                <p className="eyebrow">The pages are open</p>
                <h3>No published stories yet.</h3>
                <p>The first article can begin with a memory, an idea, a question, or a poem.</p>
                <ActionLink to={user ? "/write" : "/signup"}>{user ? "Write the first article" : "Join and write the first article"}</ActionLink>
              </div>}
      </section>

      {recentArticles.length > 0 && <section className="latest-section page-container" aria-labelledby="recent-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Recently published</p>
            <h2 id="recent-title">More from the community</h2>
          </div>
        </div>
        <div className="article-grid">{recentArticles.map((article) => <ArticleCard key={article.id} article={article} />)}</div>
      </section>}

      <section className="home-categories-section page-container" aria-labelledby="home-categories-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Find a thread to follow</p>
            <h2 id="home-categories-title">Browse by category</h2>
          </div>
          <Link className="text-link" to="/categories">All categories <span aria-hidden="true">&#8594;</span></Link>
        </div>
        {categories.length > 0
          ? <div className="home-category-list">{categories.slice(0, 6).map((category, index) => <Link to={`/categories/${encodeURIComponent(category.slug)}`} key={category.id}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{category.name}</strong>
              <span aria-hidden="true">&#8594;</span>
            </Link>)}</div>
          : categoryError
            ? <StatusMessage variant="error">{categoryError}</StatusMessage>
            : !loading && client && <p className="editorial-empty">No active article categories are available.</p>}
      </section>

      <section className="community-invitation page-container" aria-labelledby="community-title">
        <div>
          <p className="eyebrow">The contributor community</p>
          <h2 id="community-title">A journal grows one honest story at a time.</h2>
        </div>
        <div className="community-invitation-action">
          <p>Reading is open to everyone. Members can publish without waiting for editorial approval.</p>
          <ActionLink to={user ? "/write" : "/signup"}>{user ? "Write an article" : "Become a contributor"}</ActionLink>
        </div>
      </section>
    </>
  );
}