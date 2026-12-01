import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";

type ReportRow = {
  id: string;
  article_id: string;
  reason: string;
  explanation: string | null;
  status: "open" | "reviewed" | "dismissed";
  created_at: string;
};

type ArticleRow = { id: string; title: string; slug: string; status: "draft" | "published" | "hidden" };

function reportLabel(reason: string) {
  return reason.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

export function AdminPage() {
  const { client } = useAuth();
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [articles, setArticles] = useState<Record<string, ArticleRow>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadReports() {
    if (!client) return;
    setLoading(true);
    setError("");
    const { data, error: reportError } = await client
      .from("article_reports")
      .select("id,article_id,reason,explanation,status,created_at")
      .order("created_at", { ascending: false });
    if (reportError) {
      setError("The moderation queue could not be loaded.");
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as ReportRow[];
    setReports(rows);
    const articleIds = [...new Set(rows.map((row) => row.article_id))];
    if (articleIds.length > 0) {
      const { data: articleData, error: articleError } = await client
        .from("articles")
        .select("id,title,slug,status")
        .in("id", articleIds);
      if (articleError) {
        setError("Reported articles could not be loaded.");
      } else {
        setArticles(Object.fromEntries(((articleData ?? []) as ArticleRow[]).map((article) => [article.id, article])));
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadReports();
  }, [client]);

  async function decideReport(event: FormEvent<HTMLFormElement>, report: ReportRow) {
    event.preventDefault();
    if (!client) return;
    const form = new FormData(event.currentTarget);
    const note = String(form.get("moderation-note") ?? "").trim();
    const decision = form.get("decision") === "dismissed" ? "dismissed" : "reviewed";
    if (note.length < 3 || note.length > 2000) {
      setError("Enter a moderation note between 3 and 2,000 characters.");
      return;
    }
    setBusyId(report.id);
    setError("");
    setMessage("");
    const { error: updateError } = await client
      .from("article_reports")
      .update({ status: decision, moderation_note: note })
      .eq("id", report.id);
    if (updateError) {
      setError("The report decision could not be saved.");
    } else {
      setMessage(`Report marked ${decision}.`);
      await loadReports();
    }
    setBusyId("");
  }

  async function moderateArticle(article: ArticleRow, action: "hide_article" | "restore_article") {
    if (!client) return;
    const reason = window.prompt(action === "hide_article"
      ? "Why is this article being hidden?"
      : "Why is this article being restored?");
    if (!reason || reason.trim().length < 3) return;
    setBusyId(article.id);
    setError("");
    setMessage("");
    const { error: moderateError } = await client.rpc("moderate_article", {
      _article_id: article.id,
      _action: action,
      _reason: reason.trim(),
    });
    if (moderateError) {
      setError("The article moderation action could not be saved.");
    } else {
      setMessage(action === "hide_article" ? "Article hidden." : "Article restored.");
      await loadReports();
    }
    setBusyId("");
  }

  return (
    <section className="page-container page-section narrow-shell admin-page" aria-labelledby="admin-title">
      <p className="eyebrow">Administrator tools</p>
      <h1 id="admin-title" className="page-title">Moderation queue</h1>
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading reports…</StatusMessage>
        : reports.length === 0
          ? <StatusMessage>No article reports are waiting in the queue.</StatusMessage>
          : <div className="moderation-report-list">
              {reports.map((report) => {
                const article = articles[report.article_id];
                return (
                  <article className="moderation-report" key={report.id}>
                    <div className="moderation-report-heading">
                      <div>
                        <p className="eyebrow">{reportLabel(report.reason)}</p>
                        {article
                          ? <h2><Link to={`/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link></h2>
                          : <h2>Reported article unavailable</h2>}
                      </div>
                      <span className={`moderation-status moderation-status--${report.status}`}>{report.status}</span>
                    </div>
                    {report.explanation && <p className="moderation-explanation">{report.explanation}</p>}
                    <time dateTime={report.created_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(report.created_at))}</time>
                    {article && (
                      <div className="moderation-actions">
                        {article.status === "published"
                          ? <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => void moderateArticle(article, "hide_article")}>Hide article</Button>
                          : article.status === "hidden"
                            ? <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => void moderateArticle(article, "restore_article")}>Restore article</Button>
                            : null}
                      </div>
                    )}
                    {report.status === "open" && (
                      <form className="moderation-decision" onSubmit={(event) => void decideReport(event, report)}>
                        <label htmlFor={`moderation-note-${report.id}`}>Moderation note</label>
                        <textarea id={`moderation-note-${report.id}`} name="moderation-note" rows={3} minLength={3} maxLength={2000} required />
                        <div className="moderation-decision-actions">
                          <Button type="submit" name="decision" value="reviewed" variant="secondary" disabled={busyId === report.id}>Mark reviewed</Button>
                          <Button type="submit" name="decision" value="dismissed" variant="secondary" disabled={busyId === report.id}>Dismiss report</Button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>}
    </section>
  );
}
