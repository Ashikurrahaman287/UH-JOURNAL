import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArticleCard } from "../components/ArticleCard";
import { Button } from "../components/Button";
import { RichTextContent } from "../components/RichTextContent";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { getPublishedArticleBySlug, getPublishedArticles, type ArticleDetail, type ArticleSummary } from "../lib/journal";
import { env } from "../lib/env";
import { usePageMeta } from "../lib/usePageMeta";
import { getViewerKey } from "../lib/viewTracking";

export function ArticlePage() {
  const { slug = "" } = useParams();
  const { client, user, memberAccess } = useAuth();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [related, setRelated] = useState<ArticleSummary[]>([]);
  const [comments, setComments] = useState<{ id: string; author_id: string; display_name: string; username: string | null; content: string; created_at: string }[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentMessage, setCommentMessage] = useState("");
  const [commentError, setCommentError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reportReason, setReportReason] = useState("spam_or_advertising");
  const [reportExplanation, setReportExplanation] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportMessage, setReportMessage] = useState("");
  const [reportError, setReportError] = useState("");
  const [viewTrackingError, setViewTrackingError] = useState(false);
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
        const { error: trackingError } = await client.rpc("record_article_view", {
          _article_id: result.id,
          _viewer_key: getViewerKey("article", result.id),
        });
        if (trackingError && active) setViewTrackingError(true);
        const { data: commentRows, error: commentsLoadError } = await client
          .from("article_comments")
          .select("id,author_id,content,created_at")
          .eq("article_id", result.id)
          .eq("status", "visible")
          .order("created_at", { ascending: true })
          .limit(200);
        if (commentsLoadError) {
          if (active) setCommentError("Comments could not be loaded.");
        } else if (active && commentRows?.length) {
          const authorIds = [...new Set(commentRows.map((comment) => comment.author_id as string))];
          const { data: authorRows, error: authorsError } = await client
            .from("public_author_profiles")
            .select("id,username,display_name")
            .in("id", authorIds);
          if (authorsError) {
            if (active) setCommentError("Comment authors could not be loaded.");
          } else if (active) {
            const authorsById = new Map((authorRows ?? []).map((author) => [author.id as string, author]));
            setComments(commentRows.map((comment) => {
              const author = authorsById.get(comment.author_id as string);
              return {
                id: comment.id as string,
                author_id: comment.author_id as string,
                content: comment.content as string,
                created_at: comment.created_at as string,
                display_name: (author?.display_name as string | undefined) || "Journal member",
                username: (author?.username as string | null | undefined) ?? null,
              };
            }));
          }
        }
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

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !article) return;
    setReportBusy(true);
    setReportError("");
    setReportMessage("");
    const explanation = reportExplanation.trim();
    if (explanation && explanation.length > 2000) {
      setReportError("The report details must be 2,000 characters or fewer.");
      setReportBusy(false);
      return;
    }
    const { error: insertError } = await client.from("article_reports").insert({
      article_id: article.id,
      reporter_id: user.id,
      reason: reportReason,
      explanation: explanation || null,
    });
    if (insertError) {
      setReportError(insertError.code === "23505"
        ? "You have already reported this article."
        : "The report could not be submitted. Please try again.");
    } else {
      setReportMessage("Thank you. Your report is now in the moderation queue.");
      setReportExplanation("");
    }
    setReportBusy(false);
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !user || !article) return;
    const text = commentDraft.trim();
    if (text.length < 1 || text.length > 3000) {
      setCommentError("Comments must be between 1 and 3,000 characters.");
      return;
    }
    setCommentBusy(true);
    setCommentError("");
    setCommentMessage("");
    try {
      const { data, error: insertError } = await client
        .from("article_comments")
        .insert({ article_id: article.id, author_id: user.id, content: text })
        .select("id,author_id,content,created_at")
        .single();
      if (insertError || !data) {
        setCommentError(insertError?.code === "42501"
          ? "Your profile must be verified and allowed to comment."
          : "Your comment could not be submitted. Please try again.");
        return;
      }
      const { data: author } = await client
        .from("public_author_profiles")
        .select("username,display_name")
        .eq("id", user.id)
        .maybeSingle();
      setComments((current) => [...current, {
        id: data.id as string,
        author_id: user.id,
        content: data.content as string,
        created_at: data.created_at as string,
        display_name: (author?.display_name as string | undefined) || "Journal member",
        username: (author?.username as string | null | undefined) ?? null,
      }]);
      setCommentDraft("");
      setCommentMessage("Your comment has been added.");
    } catch {
      setCommentError("A network error interrupted comment submission.");
    } finally {
      setCommentBusy(false);
    }
  }

  async function reportComment(commentId: string) {
    if (!client || !user) return;
    const explanation = window.prompt("Add details for the moderation team (optional):");
    if (explanation === null) return;
    const { error: reportError } = await client.from("comment_reports").insert({
      comment_id: commentId,
      reporter_id: user.id,
      reason: "other",
      explanation: explanation.trim() || null,
    });
    if (reportError) {
      setCommentError(reportError.code === "23505" ? "You have already reported this comment." : "The comment report could not be submitted.");
    } else {
      setCommentMessage("The comment has been reported to Journal administrators.");
    }
  }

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
                    {viewTrackingError && <StatusMessage variant="error">This visit could not be included in the article view statistics.</StatusMessage>}
                    <section className="article-comments-section" aria-labelledby="comments-title">
                      <div className="section-heading">
                        <div><p className="eyebrow">Community conversation</p><h2 id="comments-title">Comments <span>({comments.length})</span></h2></div>
                      </div>
                      {commentError && <StatusMessage variant="error">{commentError}</StatusMessage>}
                      {commentMessage && <StatusMessage>{commentMessage}</StatusMessage>}
                      {comments.length === 0
                        ? <p className="editorial-empty">No comments yet.</p>
                        : <div className="article-comment-list">
                            {comments.map((comment) => <article className="article-comment" key={comment.id}>
                              <div className="article-comment-heading">
                                <strong>{comment.username
                                  ? <Link to={`/authors/${encodeURIComponent(comment.username)}`}>{comment.display_name}</Link>
                                  : comment.display_name}</strong>
                                <time dateTime={comment.created_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(comment.created_at))}</time>
                              </div>
                              <p>{comment.content}</p>
                              {user && memberAccess?.verification_status === "verified" && <button className="text-button" type="button" onClick={() => void reportComment(comment.id)}>Report comment</button>}
                            </article>)}
                          </div>}
                      {!user
                        ? <p className="field-hint"><Link className="text-link" to="/login" state={{ from: `/articles/${encodeURIComponent(article.slug)}` }}>Sign in</Link> to join the conversation.</p>
                        : memberAccess?.verification_status !== "verified"
                          ? <p className="field-hint">Complete profile verification before commenting. <Link className="text-link" to="/profile">Open My Account</Link>.</p>
                          : memberAccess.commenting_blocked
                            ? <StatusMessage variant="error">Commenting is temporarily restricted on your account.</StatusMessage>
                            : <form className="article-comment-form" onSubmit={(event) => void submitComment(event)}>
                                <label htmlFor="article-comment">Add a comment</label>
                                <textarea id="article-comment" rows={4} maxLength={3000} value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} required />
                                <Button type="submit" disabled={commentBusy}>{commentBusy ? "Posting…" : "Post comment"}</Button>
                              </form>}
                    </section>

                    <section className="article-report-section" aria-labelledby="report-title">
                      <div>
                        <h2 id="report-title">See a concern?</h2>
                        <p>Report content that may violate the Journal's publishing standards.</p>
                      </div>
                      {user && memberAccess?.verification_status === "verified"
                        ? <form className="article-report-form" onSubmit={submitReport}>
                            <label htmlFor="report-reason">Concern</label>
                            <select id="report-reason" value={reportReason} onChange={(event) => setReportReason(event.target.value)} disabled={reportBusy}>
                              <option value="spam_or_advertising">Spam or advertising</option>
                              <option value="scam_or_phishing">Scam or phishing</option>
                              <option value="harassment_or_abusive_content">Harassment or abusive content</option>
                              <option value="hate_or_threatening_content">Hate or threatening content</option>
                              <option value="copyright_concern">Copyright concern</option>
                              <option value="misleading_information">Misleading information</option>
                              <option value="other">Other</option>
                            </select>
                            <label htmlFor="report-details">Details (optional)</label>
                            <textarea id="report-details" rows={4} maxLength={2000} value={reportExplanation} onChange={(event) => setReportExplanation(event.target.value)} disabled={reportBusy} />
                            {reportError && <StatusMessage variant="error">{reportError}</StatusMessage>}
                            {reportMessage && <StatusMessage>{reportMessage}</StatusMessage>}
                            <Button type="submit" variant="secondary" disabled={reportBusy}>{reportBusy ? "Submitting…" : "Submit report"}</Button>
                          </form>
                        : <div className="article-report-login">
                            <p>{user
                              ? <>Verify your profile in <Link className="text-link" to="/profile">My Account</Link> before reporting content.</>
                              : <><Link className="text-link" to="/login" state={{ from: `/articles/${encodeURIComponent(article.slug)}` }}>Sign in</Link> to submit a report.</>}</p>
                          </div>}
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