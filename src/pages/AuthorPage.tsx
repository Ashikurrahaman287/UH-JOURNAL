import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArticleGrid } from "../components/ArticleGrid";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getPublicAuthor, getPublishedArticles, type ArticleSummary, type PublicAuthor } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";
import { getViewerKey } from "../lib/viewTracking";

const pageSize = 12;

export function AuthorPage() {
  const { username = "" } = useParams();
  const { client, user, memberAccess } = useAuth();
  const [author, setAuthor] = useState<PublicAuthor | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [viewTrackingError, setViewTrackingError] = useState(false);
  const [reportReason, setReportReason] = useState("harassment_or_abusive_content");
  const [reportExplanation, setReportExplanation] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [reportError, setReportError] = useState("");
  const requestNumber = useRef(0);

  usePageMeta({
    title: author ? author.display_name : "Author",
    description: author
      ? `Published articles by ${author.display_name} in the Undergraduate Hub Journal.`
      : "Public author profile in the Undergraduate Hub Journal.",
    path: `/authors/${encodeURIComponent(username)}`,
    image: author?.avatar_url,
    noIndex: !author,
  });

  useEffect(() => {
    if (!client) {
      setLoading(false);
      return;
    }
    const thisRequest = ++requestNumber.current;
    let active = true;
    setLoading(true);
    setError("");
    setAuthor(null);
    setArticles([]);
    setHasMore(false);
    setLoadingMore(false);
    void (async () => {
      try {
        const publicAuthor = await getPublicAuthor(client, username);
        if (!active || thisRequest !== requestNumber.current) return;
        setAuthor(publicAuthor);
        if (!publicAuthor) return;
        const { error: trackingError } = await client.rpc("record_profile_view", {
          _profile_id: publicAuthor.id,
          _viewer_key: getViewerKey("profile", publicAuthor.id),
        });
        if (trackingError && active) setViewTrackingError(true);
        const page = await getPublishedArticles(client, { authorId: publicAuthor.id, limit: pageSize });
        if (!active || thisRequest !== requestNumber.current) return;
        setArticles(page.articles);
        setHasMore(page.hasMore);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "This author profile could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [client, username]);

  async function loadMore() {
    if (!client || !author || loadingMore || !hasMore) return;
    const thisRequest = requestNumber.current;
    setLoadingMore(true);
    try {
      const page = await getPublishedArticles(client, { authorId: author.id, offset: articles.length, limit: pageSize });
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

  async function reportAuthor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !author) return;
    setReportError("");
    setReportMessage("");
    const explanation = reportExplanation.trim();
    if (explanation.length > 2000) {
      setReportError("Report details must be 2,000 characters or fewer.");
      return;
    }
    try {
      const { error: insertError } = await client.from("member_reports").insert({
        member_id: author.id,
        reporter_id: user.id,
        reason: reportReason,
        explanation: explanation || null,
      });
      if (insertError) {
        setReportError(insertError.code === "23505"
          ? "You have already reported this member."
          : "The member report could not be submitted.");
      } else {
        setReportMessage("The member report has been sent to Journal administrators.");
        setReportExplanation("");
      }
    } catch {
      setReportError("A network error interrupted the report submission.");
    }
  }

  return (
    <section className="page-container page-section author-page" aria-labelledby="author-title">
      {loading
        ? <StatusMessage variant="loading">Loading author profile…</StatusMessage>
        : error
          ? <StatusMessage variant="error">{error}</StatusMessage>
          : !client
            ? <StatusMessage>Connect a Journal Supabase project to load public author profiles.</StatusMessage>
            : !author
              ? <><h1 id="author-title" className="page-title">Author not found</h1><StatusMessage>This public profile is unavailable.</StatusMessage></>
              : <>
                  <header className="author-profile-header">
                    {author.avatar_url
                      ? <img className="author-profile-avatar" src={author.avatar_url} alt="" />
                      : <span className="author-profile-avatar author-profile-avatar--empty" aria-hidden="true">{author.display_name.slice(0, 1).toUpperCase()}</span>}
                    <div>
                      <p className="eyebrow">Journal contributor</p>
                      <h1 id="author-title" className="page-title">{author.display_name}</h1>
                      <p className="author-username">@{author.username}</p>
                      {(author.university_college || author.department) && <p className="author-affiliation">{[author.university_college, author.department].filter(Boolean).join(" · ")}</p>}
                    </div>
                  </header>
                  {user && user.id !== author.id && memberAccess?.verification_status === "verified" && <form className="author-report-form article-report-form" onSubmit={(event) => void reportAuthor(event)}>
                    <label htmlFor="author-report-reason">Report a concern about this member</label>
                    <select id="author-report-reason" value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
                      <option value="spam_or_advertising">Spam or advertising</option>
                      <option value="scam_or_phishing">Scam or phishing</option>
                      <option value="harassment_or_abusive_content">Harassment or abusive content</option>
                      <option value="hate_or_threatening_content">Hate or threatening content</option>
                      <option value="copyright_concern">Copyright concern</option>
                      <option value="misleading_information">Misleading information</option>
                      <option value="other">Other</option>
                    </select>
                    <label htmlFor="author-report-details">Details (optional)</label>
                    <textarea id="author-report-details" rows={3} maxLength={2000} value={reportExplanation} onChange={(event) => setReportExplanation(event.target.value)} />
                    {reportError && <StatusMessage variant="error">{reportError}</StatusMessage>}
                    {reportMessage && <StatusMessage>{reportMessage}</StatusMessage>}
                    <Button type="submit" variant="secondary">Report member</Button>
                  </form>}
                  <section className="author-articles-section" aria-labelledby="author-articles-title">
                    {viewTrackingError && <StatusMessage variant="error">This visit could not be included in profile view statistics.</StatusMessage>}
                    <div className="section-heading"><div><p className="eyebrow">From this contributor</p><h2 id="author-articles-title">Published articles</h2></div></div>
                    <ArticleGrid articles={articles} emptyMessage="This contributor has no published articles yet." />
                    {hasMore && <div className="load-more-row"><Button type="button" variant="secondary" disabled={loadingMore} onClick={() => { void loadMore(); }}>{loadingMore ? "Loading…" : "Load more"}</Button></div>}
                  </section>
                  <Link className="text-link" to="/articles">Browse all articles <span aria-hidden="true">&#8594;</span></Link>
                </>}
    </section>
  );
}