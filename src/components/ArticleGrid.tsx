import type { ArticleSummary } from "../lib/journal";
import { ArticleCard } from "./ArticleCard";

export function ArticleGrid({ articles, emptyMessage }: { articles: ArticleSummary[]; emptyMessage: string }) {
  if (articles.length === 0) return <p className="editorial-empty">{emptyMessage}</p>;
  return <div className="article-grid">{articles.map((article) => <ArticleCard key={article.id} article={article} />)}</div>;
}