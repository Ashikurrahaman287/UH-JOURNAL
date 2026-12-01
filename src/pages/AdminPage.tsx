import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AdminArticleEditor } from "../components/AdminArticleEditor";
import { Button } from "../components/Button";
import { StatusMessage } from "../components/StatusMessage";
import { useAuth } from "../lib/AuthContext";
import { usePageMeta } from "../lib/usePageMeta";

type ReportRow = {
  id: string;
  article_id: string;
  reason: string;
  explanation: string | null;
  status: "open" | "reviewed" | "dismissed";
  created_at: string;
};

type ArticleRow = {
  id: string;
  author_id: string;
  title: string;
  slug: string;
  status: "draft" | "published" | "hidden";
  published_at: string | null;
};

type MemberRow = {
  id: string;
  full_name: string | null;
  username: string | null;
  email: string | null;
  phone_number: string | null;
  university_college: string | null;
  department: string | null;
  student_id_number: string | null;
  verification_document_path: string | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  verification_submitted_at: string | null;
  verification_note: string | null;
};

type RestrictionRow = {
  id: string;
  member_id: string;
  posts_blocked: boolean;
  comments_blocked: boolean;
  reason: string;
  expires_at: string | null;
  released_at: string | null;
};

type Metric = { label: string; value: number };
type ModerationAction = {
  id: string;
  action: string;
  reason: string;
  created_at: string;
  subject_member_id: string | null;
  article_id: string | null;
  report_id: string | null;
  comment_id: string | null;
};

type CommentRow = {
  id: string;
  article_id: string;
  author_id: string;
  content: string;
  status: "visible" | "hidden";
  created_at: string;
};

type CommentReportRow = {
  id: string;
  comment_id: string;
  reason: string;
  explanation: string | null;
  status: "open" | "reviewed" | "dismissed";
  created_at: string;
};

type MemberReportRow = {
  id: string;
  member_id: string;
  reason: string;
  explanation: string | null;
  status: "open" | "reviewed" | "dismissed";
  created_at: string;
};

function reportLabel(reason: string) {
  return reason.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

export function AdminPage() {
  const { client, session, signOut } = useAuth();
  const navigate = useNavigate();
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [articles, setArticles] = useState<ArticleRow[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [restrictions, setRestrictions] = useState<RestrictionRow[]>([]);
  const [moderationHistory, setModerationHistory] = useState<ModerationAction[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentReports, setCommentReports] = useState<CommentReportRow[]>([]);
  const [memberReports, setMemberReports] = useState<MemberReportRow[]>([]);
  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({});
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [editingArticleId, setEditingArticleId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  usePageMeta({
    title: "Journal administration",
    description: "Private Journal administration and moderation.",
    path: "/ashik-loves-jannat/dashboard",
    noIndex: true,
  });

  const loadDashboard = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    setError("");

    const [reportResult, memberResult, articleResult, restrictionResult, historyResult, commentResult, commentReportResult, memberReportResult, memberCount, verifiedCount, publishedCount, commentCount, viewCount, profileViewCount] = await Promise.all([
      client.from("article_reports")
        .select("id,article_id,reason,explanation,status,created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      client.from("profiles")
        .select("id,full_name,username,email,phone_number,university_college,department,student_id_number,verification_document_path,verification_status,verification_submitted_at,verification_note")
        .order("created_at", { ascending: false })
        .limit(1000),
      client.from("articles")
        .select("id,author_id,title,slug,status,published_at")
        .order("created_at", { ascending: false })
        .limit(500),
      client.from("member_restrictions")
        .select("id,member_id,posts_blocked,comments_blocked,reason,expires_at,released_at")
        .order("starts_at", { ascending: false })
        .limit(500),
      client.from("moderation_actions")
        .select("id,action,reason,created_at,subject_member_id,article_id,report_id")
        .order("created_at", { ascending: false })
        .limit(100),
      client.from("article_comments")
        .select("id,article_id,author_id,content,status,created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      client.from("comment_reports")
        .select("id,comment_id,reason,explanation,status,created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      client.from("member_reports")
        .select("id,member_id,reason,explanation,status,created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      client.from("profiles").select("id", { count: "exact", head: true }),
      client.from("profiles").select("id", { count: "exact", head: true }).eq("verification_status", "verified"),
      client.from("articles").select("id", { count: "exact", head: true }).eq("status", "published"),
      client.from("article_comments").select("id", { count: "exact", head: true }),
      client.from("article_views").select("article_id", { count: "exact", head: true }),
      client.from("profile_views").select("profile_id", { count: "exact", head: true }),
    ]);

    if (reportResult.error || memberResult.error || articleResult.error || restrictionResult.error
      || historyResult.error || commentResult.error || commentReportResult.error || memberReportResult.error
      || memberCount.error || verifiedCount.error || publishedCount.error || commentCount.error || viewCount.error || profileViewCount.error) {
      setError("Administrator data could not be loaded. Confirm the latest Journal migrations and administrator access.");
      setLoading(false);
      return;
    }

    const reportRows = (reportResult.data ?? []) as ReportRow[];
    const memberRows = (memberResult.data ?? []) as MemberRow[];
    const articleRows = (articleResult.data ?? []) as ArticleRow[];
    setReports(reportRows);
    setMembers(memberRows);
    setArticles(articleRows);
    setRestrictions((restrictionResult.data ?? []) as RestrictionRow[]);
    setModerationHistory((historyResult.data ?? []) as ModerationAction[]);
    setComments((commentResult.data ?? []) as CommentRow[]);
    setCommentReports((commentReportResult.data ?? []) as CommentReportRow[]);
    setMemberReports((memberReportResult.data ?? []) as MemberReportRow[]);
    setMetrics([
      { label: "Registered members", value: memberCount.count ?? 0 },
      { label: "Verified members", value: verifiedCount.count ?? 0 },
      { label: "Unverified members", value: Math.max((memberCount.count ?? 0) - (verifiedCount.count ?? 0), 0) },
      { label: "Published articles", value: publishedCount.count ?? 0 },
      { label: "Comments", value: commentCount.count ?? 0 },
      { label: "Article views", value: viewCount.count ?? 0 },
      { label: "Profile views", value: profileViewCount.count ?? 0 },
      { label: "Open reports", value: reportRows.filter((report) => report.status === "open").length },
    ]);

    const paths = memberRows
      .map((member) => member.verification_document_path)
      .filter((path): path is string => Boolean(path));
    if (paths.length) {
      const { data: signedDocuments, error: signedError } = await client.storage
        .from("identity-documents")
        .createSignedUrls(paths, 300);
      if (signedError) {
        setError("Member data loaded, but verification documents could not be opened.");
        setDocumentUrls({});
      } else {
        setDocumentUrls(Object.fromEntries(
          (signedDocuments ?? []).flatMap((document) => document.signedUrl && document.path
            ? [[document.path, document.signedUrl] as [string, string]]
            : []),
        ));
      }
    } else {
      setDocumentUrls({});
    }
    setLoading(false);
  }, [client]);

  async function editMember(event: FormEvent<HTMLFormElement>, member: MemberRow) {
    event.preventDefault();
    if (!client) return;
    const values = new FormData(event.currentTarget);
    const fullName = String(values.get("full_name") ?? "").trim();
    const username = String(values.get("username") ?? "").trim().toLowerCase();
    const phoneNumber = String(values.get("phone_number") ?? "").trim();
    const university = String(values.get("university_college") ?? "").trim();
    const department = String(values.get("department") ?? "").trim();
    setBusyId(member.id);
    setError("");
    const { error: updateError } = await client.rpc("admin_update_member_profile", {
      _member_id: member.id,
      _full_name: fullName,
      _username: username,
      _phone_number: phoneNumber,
      _university_college: university || null,
      _department: department || null,
    });
    if (updateError) {
      setError("Member details could not be updated. Check that the username and phone number are valid and unique.");
    } else {
      setMessage("Member profile updated and recorded in moderation history.");
      await loadDashboard();
    }
    setBusyId("");
  }

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function reviewMember(member: MemberRow, decision: "verified" | "rejected") {
    if (!client) return;
    const note = decision === "rejected"
      ? window.prompt("Explain what the member needs to correct:")
      : null;
    if (decision === "rejected" && (!note || note.trim().length < 3)) return;
    setBusyId(member.id);
    setError("");
    setMessage("");
    const { error: reviewError } = await client.rpc("admin_review_member_verification", {
      _member_id: member.id,
      _decision: decision,
      _note: note?.trim() ?? null,
    });
    if (reviewError) {
      setError("The verification decision could not be saved.");
    } else {
      setMessage(decision === "verified" ? "Member profile verified." : "Member verification rejected.");
      await loadDashboard();
    }
    setBusyId("");
  }

  async function submitRestriction(event: FormEvent<HTMLFormElement>, member: MemberRow) {
    event.preventDefault();
    if (!client) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const postsBlocked = formData.get("posts_blocked") === "on";
    const commentsBlocked = formData.get("comments_blocked") === "on";
    const duration = Number(formData.get("duration_minutes"));
    const reason = String(formData.get("reason") ?? "").trim();
    if (!postsBlocked && !commentsBlocked) {
      setError("Select posting, commenting, or both restrictions.");
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 525600) {
      setError("Choose a restriction duration between 1 minute and 1 year.");
      return;
    }
    if (reason.length < 3 || reason.length > 2000) {
      setError("Enter a restriction reason between 3 and 2,000 characters.");
      return;
    }
    setBusyId(member.id);
    setError("");
    const { error: restrictionError } = await client.rpc("admin_set_member_restriction", {
      _member_id: member.id,
      _posts_blocked: postsBlocked,
      _comments_blocked: commentsBlocked,
      _duration_minutes: duration,
      _reason: reason,
    });
    if (restrictionError) {
      setError("The member restriction could not be saved.");
    } else {
      setMessage("Member restriction saved.");
      form.reset();
      await loadDashboard();
    }
    setBusyId("");
  }

  async function releaseRestriction(restriction: RestrictionRow) {
    if (!client) return;
    setBusyId(restriction.id);
    setError("");
    const { error: releaseError } = await client.rpc("admin_release_member_restriction", {
      _restriction_id: restriction.id,
    });
    if (releaseError) {
      setError("The member restriction could not be released.");
    } else {
      setMessage("Member restriction released and recorded.");
      await loadDashboard();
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
      await loadDashboard();
    }
    setBusyId("");
  }

  async function deleteArticle(article: ArticleRow) {
    if (!client || !window.confirm(`Permanently delete "${article.title}"? This cannot be undone.`)) return;
    const reason = window.prompt("Record the reason for deleting this article:");
    if (!reason || reason.trim().length < 3 || reason.trim().length > 2000) return;
    setBusyId(article.id);
    setError("");
    const { error: deleteError } = await client.rpc("admin_delete_article", {
      _article_id: article.id,
      _reason: reason.trim(),
    });
    if (deleteError) {
      setError("The article could not be deleted.");
    } else {
      setMessage("Article permanently deleted and recorded in moderation history.");
      await loadDashboard();
    }
    setBusyId("");
  }

  async function decideReport(report: ReportRow, decision: "reviewed" | "dismissed") {
    if (!client) return;
    const note = window.prompt(decision === "dismissed" ? "Why is this report being dismissed?" : "Add a moderation note:");
    if (!note || note.trim().length < 3 || note.trim().length > 2000) return;
    setBusyId(report.id);
    setError("");
    const { error: updateError } = await client
      .from("article_reports")
      .update({ status: decision, moderation_note: note.trim() })
      .eq("id", report.id);
    if (updateError) {
      setError("The report decision could not be saved.");
    } else {
      setMessage(`Report marked ${decision}.`);
      await loadDashboard();
    }
    setBusyId("");
  }

  async function decideContentReport(
    table: "comment_reports" | "member_reports",
    report: CommentReportRow | MemberReportRow,
    decision: "reviewed" | "dismissed",
  ) {
    if (!client) return;
    const note = window.prompt(decision === "dismissed" ? "Why is this report being dismissed?" : "Add a moderation note:");
    if (!note || note.trim().length < 3 || note.trim().length > 2000) return;
    setBusyId(report.id);
    setError("");
    const { error: updateError } = await client
      .from(table)
      .update({ status: decision, moderation_note: note.trim() })
      .eq("id", report.id);
    if (updateError) {
      setError("The report decision could not be saved.");
    } else {
      setMessage(`Report marked ${decision}.`);
      await loadDashboard();
    }
    setBusyId("");
  }

  async function moderateComment(comment: CommentRow, action: "hide_comment" | "restore_comment") {
    if (!client) return;
    const reason = window.prompt(action === "hide_comment" ? "Why is this comment being hidden?" : "Why is this comment being restored?");
    if (!reason || reason.trim().length < 3) return;
    setBusyId(comment.id);
    setError("");
    const { error: updateError } = await client.rpc("admin_moderate_comment", {
      _comment_id: comment.id,
      _action: action,
      _reason: reason.trim(),
    });
    if (updateError) {
      setError("The comment moderation action could not be saved.");
    } else {
      setMessage(action === "hide_comment" ? "Comment hidden." : "Comment restored.");
      await loadDashboard();
    }
    setBusyId("");
  }

  async function leaveAdmin() {
    let revokeFailed = false;
    if (session?.access_token) {
      try {
        const response = await fetch("/api/admin/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        revokeFailed = !response.ok;
      } catch {
        revokeFailed = true;
      }
    }
    if (revokeFailed) {
      setError("The administrator session could not be revoked by the server. You remain signed in; retry sign-out when the service is available.");
      return;
    }
    const signOutError = await signOut();
    if (signOutError) {
      setError(signOutError);
      return;
    }
    navigate("/");
  }

  const activeRestrictions = restrictions.filter((restriction) =>
    !restriction.released_at && (!restriction.expires_at || Date.parse(restriction.expires_at) > Date.now()));

  return (
    <main className="page-container page-section admin-page" aria-labelledby="admin-title">
      <header className="admin-dashboard-header">
        <div>
          <p className="eyebrow">Private administrator workspace</p>
          <h1 id="admin-title" className="page-title">Journal control room</h1>
        </div>
        <Button type="button" variant="secondary" onClick={() => void leaveAdmin()}>Sign out</Button>
      </header>
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {message && <StatusMessage>{message}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading administrator data…</StatusMessage>
        : <>
            <section className="admin-metrics" aria-label="Journal statistics">
              {metrics.map((metric) => <div className="admin-metric" key={metric.label}>
                <span>{metric.label}</span><strong>{metric.value.toLocaleString()}</strong>
              </div>)}
            </section>

            <section className="admin-section" aria-labelledby="verification-title">
              <div className="section-heading">
                <div><p className="eyebrow">Identity review</p><h2 id="verification-title">Member verification</h2></div>
              </div>
              {members.filter((member) => member.verification_status === "pending").length === 0
                ? <StatusMessage>No member profiles are waiting for verification.</StatusMessage>
                : <div className="moderation-report-list">
                    {members.filter((member) => member.verification_status === "pending").map((member) => (
                      <article className="moderation-report" key={member.id}>
                        <div className="moderation-report-heading">
                          <div>
                            <p className="eyebrow">{member.username ? `@${member.username}` : "No username"}</p>
                            <h3>{member.full_name || "Unnamed member"}</h3>
                          </div>
                          <span className="moderation-status moderation-status--open">Pending</span>
                        </div>
                        <p>{member.email || "No email"}{member.phone_number ? ` · ${member.phone_number}` : ""}</p>
                        <p>Student ID/NID: <strong>{member.student_id_number || "Not provided"}</strong></p>
                        {member.verification_document_path && documentUrls[member.verification_document_path]
                          ? <a className="text-link" href={documentUrls[member.verification_document_path]} target="_blank" rel="noreferrer">Review private verification document</a>
                          : <StatusMessage variant="error">The verification document is unavailable.</StatusMessage>}
                        {member.verification_submitted_at && <p><time dateTime={member.verification_submitted_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(member.verification_submitted_at))}</time></p>}
                        <div className="moderation-actions">
                          <Button type="button" disabled={busyId === member.id} onClick={() => void reviewMember(member, "verified")}>Approve profile</Button>
                          <Button type="button" variant="secondary" disabled={busyId === member.id} onClick={() => void reviewMember(member, "rejected")}>Reject</Button>
                        </div>
                      </article>
                    ))}
                  </div>}
            </section>

            <section className="admin-section" aria-labelledby="member-management-title">
              <div className="section-heading">
                <div><p className="eyebrow">Accounts and restrictions</p><h2 id="member-management-title">Member management</h2></div>
              </div>
              <div className="moderation-report-list">
                {members.map((member) => {
                  const memberRestrictions = activeRestrictions.filter((restriction) => restriction.member_id === member.id);
                  return <article className="moderation-report" key={member.id}>
                    <div className="moderation-report-heading">
                      <div><h3>{member.full_name || "Unnamed member"}</h3><p>{member.email || member.id}</p></div>
                      <span className={`moderation-status moderation-status--${member.verification_status === "verified" ? "reviewed" : "open"}`}>{member.verification_status}</span>
                    </div>
                    {memberRestrictions.map((restriction) => <div className="active-restriction" key={restriction.id}>
                      <p>{[restriction.posts_blocked && "Posting", restriction.comments_blocked && "Commenting"].filter(Boolean).join(" and ")} restricted · {restriction.reason}</p>
                      <p>{restriction.expires_at ? `Until ${new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(restriction.expires_at))}` : "No expiry"}</p>
                      <Button type="button" variant="secondary" disabled={busyId === restriction.id} onClick={() => void releaseRestriction(restriction)}>Release restriction</Button>
                    </div>)}
                    <details className="admin-member-edit">
                      <summary>Edit member details</summary>
                      <form className="moderation-decision" onSubmit={(event) => void editMember(event, member)}>
                        <label htmlFor={`member-name-${member.id}`}>Full name</label>
                        <input id={`member-name-${member.id}`} name="full_name" defaultValue={member.full_name ?? ""} maxLength={120} required />
                        <label htmlFor={`member-username-${member.id}`}>Username</label>
                        <input id={`member-username-${member.id}`} name="username" defaultValue={member.username ?? ""} minLength={3} maxLength={30} required />
                        <label htmlFor={`member-phone-${member.id}`}>Phone number</label>
                        <input id={`member-phone-${member.id}`} name="phone_number" defaultValue={member.phone_number ?? ""} required />
                        <label htmlFor={`member-university-${member.id}`}>University / College</label>
                        <input id={`member-university-${member.id}`} name="university_college" defaultValue={member.university_college ?? ""} maxLength={160} />
                        <label htmlFor={`member-department-${member.id}`}>Department</label>
                        <input id={`member-department-${member.id}`} name="department" defaultValue={member.department ?? ""} maxLength={160} />
                        <Button type="submit" variant="secondary" disabled={busyId === member.id}>Save member details</Button>
                      </form>
                    </details>
                    <form className="moderation-decision" onSubmit={(event) => void submitRestriction(event, member)}>
                      <label><input type="checkbox" name="posts_blocked" /> Restrict posting</label>
                      <label><input type="checkbox" name="comments_blocked" /> Restrict commenting</label>
                      <label htmlFor={`duration-${member.id}`}>Duration</label>
                      <input id={`duration-${member.id}`} name="duration_minutes" type="number" min={1} max={525600} step={1} defaultValue={1440} required />
                      <span className="field-hint">Enter a custom duration in minutes (maximum 1 year).</span>
                      <label htmlFor={`restriction-reason-${member.id}`}>Reason</label>
                      <textarea id={`restriction-reason-${member.id}`} name="reason" rows={2} maxLength={2000} required />
                      <Button type="submit" variant="secondary" disabled={busyId === member.id}>Apply restriction</Button>
                    </form>
                  </article>;
                })}
              </div>
            </section>

            <section className="admin-section" aria-labelledby="article-management-title">
              <div className="section-heading">
                <div><p className="eyebrow">Publication controls</p><h2 id="article-management-title">Articles</h2></div>
              </div>
              <div className="moderation-report-list">
                {articles.map((article) => <article className="moderation-report" key={article.id}>
                  <div className="moderation-report-heading">
                    <div><h3><Link to={`/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link></h3><p>Author: {members.find((member) => member.id === article.author_id)?.username || article.author_id}</p></div>
                    <span className={`moderation-status moderation-status--${article.status === "published" ? "reviewed" : article.status === "hidden" ? "open" : ""}`}>{article.status}</span>
                  </div>
                  {article.status === "published"
                    ? <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => void moderateArticle(article, "hide_article")}>Hide article</Button>
                    : article.status === "hidden"
                      ? <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => void moderateArticle(article, "restore_article")}>Restore article</Button>
                      : null}
                  <div className="moderation-actions">
                    <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => setEditingArticleId(editingArticleId === article.id ? "" : article.id)}>Edit content</Button>
                    <Button type="button" variant="secondary" disabled={busyId === article.id} onClick={() => void deleteArticle(article)}>Delete article</Button>
                  </div>
                  {editingArticleId === article.id && client && <AdminArticleEditor
                    client={client}
                    articleId={article.id}
                    onClose={() => setEditingArticleId("")}
                    onSaved={() => {
                      setEditingArticleId("");
                      setMessage("Article updated and recorded in moderation history.");
                      void loadDashboard();
                    }}
                  />}
                </article>)}
              </div>
            </section>

            <section className="admin-section" aria-labelledby="reports-title">
              <div className="section-heading">
                <div><p className="eyebrow">Reader flags</p><h2 id="reports-title">Article reports</h2></div>
              </div>
              {reports.length === 0
                ? <StatusMessage>No article reports have been submitted.</StatusMessage>
                : <div className="moderation-report-list">
                    {reports.map((report) => {
                      const article = articles.find((item) => item.id === report.article_id);
                      return <article className="moderation-report" key={report.id}>
                        <div className="moderation-report-heading">
                          <div>
                            <p className="eyebrow">{reportLabel(report.reason)}</p>
                            {article ? <h3><Link to={`/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link></h3> : <h3>Reported article unavailable</h3>}
                          </div>
                          <span className={`moderation-status moderation-status--${report.status}`}>{report.status}</span>
                        </div>
                        {report.explanation && <p className="moderation-explanation">{report.explanation}</p>}
                        <time dateTime={report.created_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(report.created_at))}</time>
                        {report.status === "open" && <div className="moderation-actions">
                          <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideReport(report, "reviewed")}>Mark reviewed</Button>
                          <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideReport(report, "dismissed")}>Dismiss report</Button>
                        </div>}
                      </article>;
                    })}
                  </div>}
            </section>

            <section className="admin-section" aria-labelledby="comment-reports-title">
              <div className="section-heading">
                <div><p className="eyebrow">Community conversation</p><h2 id="comment-reports-title">Comment reports</h2></div>
              </div>
              {commentReports.length === 0
                ? <StatusMessage>No comment reports have been submitted.</StatusMessage>
                : <div className="moderation-report-list">
                    {commentReports.map((report) => {
                      const comment = comments.find((item) => item.id === report.comment_id);
                      const article = comment && articles.find((item) => item.id === comment.article_id);
                      return <article className="moderation-report" key={report.id}>
                        <div className="moderation-report-heading">
                          <div><p className="eyebrow">{reportLabel(report.reason)}</p><h3>{article?.title || "Reported comment"}</h3></div>
                          <span className={`moderation-status moderation-status--${report.status}`}>{report.status}</span>
                        </div>
                        {comment && <p className="moderation-explanation">{comment.content}</p>}
                        {report.explanation && <p>Report details: {report.explanation}</p>}
                        {report.status === "open" && <div className="moderation-actions">
                          <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideContentReport("comment_reports", report, "reviewed")}>Mark reviewed</Button>
                          <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideContentReport("comment_reports", report, "dismissed")}>Dismiss report</Button>
                          {comment?.status === "visible" && <Button type="button" disabled={busyId === comment.id} onClick={() => void moderateComment(comment, "hide_comment")}>Hide comment</Button>}
                        </div>}
                      </article>;
                    })}
                  </div>}
            </section>

            <section className="admin-section" aria-labelledby="member-reports-title">
              <div className="section-heading">
                <div><p className="eyebrow">Member safety</p><h2 id="member-reports-title">Member reports</h2></div>
              </div>
              {memberReports.length === 0
                ? <StatusMessage>No member reports have been submitted.</StatusMessage>
                : <div className="moderation-report-list">
                    {memberReports.map((report) => <article className="moderation-report" key={report.id}>
                      <div className="moderation-report-heading">
                        <div><p className="eyebrow">{reportLabel(report.reason)}</p><h3>{members.find((member) => member.id === report.member_id)?.full_name || report.member_id}</h3></div>
                        <span className={`moderation-status moderation-status--${report.status}`}>{report.status}</span>
                      </div>
                      {report.explanation && <p className="moderation-explanation">{report.explanation}</p>}
                      {report.status === "open" && <div className="moderation-actions">
                        <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideContentReport("member_reports", report, "reviewed")}>Mark reviewed</Button>
                        <Button type="button" variant="secondary" disabled={busyId === report.id} onClick={() => void decideContentReport("member_reports", report, "dismissed")}>Dismiss report</Button>
                      </div>}
                    </article>)}
                  </div>}
            </section>

            <section className="admin-section" aria-labelledby="comments-management-title">
              <div className="section-heading">
                <div><p className="eyebrow">Content moderation</p><h2 id="comments-management-title">Comments</h2></div>
              </div>
              <div className="moderation-report-list">
                {comments.map((comment) => {
                  const article = articles.find((item) => item.id === comment.article_id);
                  return <article className="moderation-report" key={comment.id}>
                    <div className="moderation-report-heading">
                      <div><p className="eyebrow">{members.find((member) => member.id === comment.author_id)?.username || comment.author_id}</p><h3>{article?.title || "Article unavailable"}</h3></div>
                      <span className={`moderation-status moderation-status--${comment.status === "visible" ? "reviewed" : "open"}`}>{comment.status}</span>
                    </div>
                    <p className="moderation-explanation">{comment.content}</p>
                    {comment.status === "visible"
                      ? <Button type="button" variant="secondary" disabled={busyId === comment.id} onClick={() => void moderateComment(comment, "hide_comment")}>Hide comment</Button>
                      : <Button type="button" variant="secondary" disabled={busyId === comment.id} onClick={() => void moderateComment(comment, "restore_comment")}>Restore comment</Button>}
                  </article>;
                })}
              </div>
            </section>

            <section className="admin-section" aria-labelledby="moderation-history-title">
              <div className="section-heading">
                <div><p className="eyebrow">Audit trail</p><h2 id="moderation-history-title">Moderation history</h2></div>
              </div>
              {moderationHistory.length === 0
                ? <StatusMessage>No moderation actions have been recorded.</StatusMessage>
                : <div className="moderation-report-list">
                    {moderationHistory.map((action) => <article className="moderation-report" key={action.id}>
                      <div className="moderation-report-heading">
                        <h3>{reportLabel(action.action)}</h3>
                        <time dateTime={action.created_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(action.created_at))}</time>
                      </div>
                      <p>{action.reason}</p>
                      {action.subject_member_id && <p>Member: {members.find((member) => member.id === action.subject_member_id)?.username || action.subject_member_id}</p>}
                    </article>)}
                  </div>}
            </section>
          </>}
    </main>
  );
}
