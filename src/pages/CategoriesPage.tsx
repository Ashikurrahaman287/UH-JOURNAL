import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getArticleCategories, type ArticleCategory } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";

export function CategoriesPage() {
  const { client } = useAuth();
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  usePageMeta({ title: "Categories", description: "Browse published writing by article category in the Undergraduate Hub Journal.", path: "/categories" });

  useEffect(() => {
    if (!client) {
      setLoading(false);
      return;
    }
    let active = true;
    void getArticleCategories(client).then((items) => {
      if (active) setCategories(items);
    }).catch(() => {
      if (active) setError("Categories could not be loaded. Check the Supabase connection and try again.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [client]);

  return (
    <section className="page-container page-section" aria-labelledby="categories-title">
      <p className="eyebrow">Find your next read</p>
      <h1 id="categories-title" className="page-title">Browse by category</h1>
      <p className="page-intro">Follow a subject through the stories and ideas shared by the community.</p>
      {!client && <StatusMessage>Connect a Journal Supabase project to load its article categories.</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading categories…</StatusMessage>
        : categories.length === 0
          ? <p className="editorial-empty">Article categories will appear here when the Journal database is connected.</p>
          : <div className="category-grid">
              {categories.map((category, index) => <Link className="category-tile" key={category.id} to={`/categories/${encodeURIComponent(category.slug)}`}>
                <span className="category-index">{String(index + 1).padStart(2, "0")}</span>
                <h2>{category.name}</h2>
                {category.description && <p>{category.description}</p>}
                <span className="category-arrow" aria-hidden="true">&#8594;</span>
              </Link>)}
            </div>}
    </section>
  );
}