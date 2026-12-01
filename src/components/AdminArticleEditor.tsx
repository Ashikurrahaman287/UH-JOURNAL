import { useEffect, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "./Button";
import { RichArticleEditor } from "./RichArticleEditor";
import { StatusMessage } from "./StatusMessage";
import { TextField } from "./TextField";
import { contentForEditor, contentForStorage, emptyArticleContent, safeArticleLink } from "../lib/articleContent";
import { getSignedArticleImageUrls } from "../lib/articleAuthoring";
import type { ArticleCategory } from "../lib/journal";

type AdminArticle = {
  id: string;
  author_id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: unknown;
  cover_image_path: string | null;
  category_id: string | null;
};

type AdminArticleEditorProps = {
  client: SupabaseClient;
  articleId: string;
  onClose: () => void;
  onSaved: () => void;
};

export function AdminArticleEditor({ client, articleId, onClose, onSaved }: AdminArticleEditorProps) {
  const [article, setArticle] = useState<AdminArticle | null>(null);
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [content, setContent] = useState<JSONContent>(emptyArticleContent);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [articleResult, categoryResult] = await Promise.all([
          client.from("articles")
            .select("id,author_id,title,slug,excerpt,content,cover_image_path,category_id")
            .eq("id", articleId)
            .maybeSingle(),
          client.from("categories")
            .select("id,name,slug,description")
            .order("name"),
        ]);
        if (!active) return;
        if (articleResult.error || !articleResult.data || categoryResult.error) {
          setError("The article could not be loaded for editing.");
          setLoading(false);
          return;
        }
        const row = articleResult.data as AdminArticle;
        const { data: mediaRows, error: mediaError } = await client
          .from("article_media")
          .select("object_path")
          .eq("article_id", articleId);
        if (mediaError) {
          setError("Article images could not be loaded.");
          setLoading(false);
          return;
        }
        const paths = [
          row.cover_image_path ?? "",
          ...(mediaRows ?? []).map((media) => media.object_path as string),
        ];
        let imageUrls: Record<string, string> = {};
        if (paths.some(Boolean)) imageUrls = await getSignedArticleImageUrls(client, paths);
        if (!active) return;
        setArticle(row);
        setCategories((categoryResult.data ?? []) as ArticleCategory[]);
        setTitle(row.title);
        setSlug(row.slug);
        setExcerpt(row.excerpt ?? "");
        setCategoryId(row.category_id ?? "");
        setContent(contentForEditor(row.content, imageUrls, row.author_id));
        setLoading(false);
      } catch {
        if (active) {
          setError("The article editor could not be loaded.");
          setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [articleId, client]);

  function addLink() {
    if (!editor) return;
    const value = window.prompt("Enter a web address, email link, or phone link:");
    if (!value) return;
    const href = safeArticleLink(value);
    if (!href) {
      setError("Enter a valid http, https, mailto, tel, or same-site link.");
      return;
    }
    setError("");
    editor.chain().focus().setLink({ href }).run();
  }

  async function saveArticle() {
    if (!article || !client) return;
    const normalizedTitle = title.trim();
    const normalizedSlug = slug.trim().toLowerCase();
    const normalizedExcerpt = excerpt.trim();
    if (normalizedTitle.length < 1 || normalizedTitle.length > 200
      || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(normalizedSlug)
      || normalizedSlug.length > 180
      || normalizedExcerpt.length > 500) {
      setError("Check the article title, slug, and excerpt lengths and formats.");
      return;
    }
    const safeContent = contentForStorage(content, article.author_id);
    if (JSON.stringify(safeContent).length > 100_000) {
      setError("The article content exceeds the supported size.");
      return;
    }
    const reason = window.prompt("Record the reason for editing this article:");
    if (!reason || reason.trim().length < 3 || reason.trim().length > 2000) return;

    setSaving(true);
    setError("");
    const { error: saveError } = await client.rpc("admin_update_article", {
      _article_id: article.id,
      _title: normalizedTitle,
      _slug: normalizedSlug,
      _excerpt: normalizedExcerpt || null,
      _content: safeContent,
      _cover_image_path: article.cover_image_path,
      _category_id: categoryId || null,
      _reason: reason.trim(),
    });
    if (saveError) {
      setError(saveError.code === "23505"
        ? "That article slug is already in use."
        : "The article changes could not be saved.");
      setSaving(false);
      return;
    }
    setSaving(false);
    onSaved();
  }

  return (
    <section className="admin-article-editor" aria-label="Edit article">
      <div className="moderation-report-heading">
        <h3>Edit article content</h3>
        <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Close editor</Button>
      </div>
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {loading
        ? <StatusMessage variant="loading">Loading article editor…</StatusMessage>
        : article && <>
            <div className="writer-metadata-grid">
              <TextField id={`admin-article-title-${article.id}`} label="Title" maxLength={200} required value={title} onChange={(event) => setTitle(event.target.value)} />
              <TextField id={`admin-article-slug-${article.id}`} label="Article URL slug" maxLength={180} required value={slug} onChange={(event) => setSlug(event.target.value)} />
              <div className="field">
                <label className="field-label" htmlFor={`admin-article-category-${article.id}`}>Category</label>
                <select className="field-input" id={`admin-article-category-${article.id}`} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                  <option value="">No category</option>
                  {categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
                </select>
              </div>
              <div className="field writer-excerpt-field">
                <label className="field-label" htmlFor={`admin-article-excerpt-${article.id}`}>Excerpt</label>
                <textarea className="field-input" id={`admin-article-excerpt-${article.id}`} maxLength={500} rows={3} value={excerpt} onChange={(event) => setExcerpt(event.target.value)} />
              </div>
            </div>
            <RichArticleEditor
              initialContent={content}
              onContentChange={setContent}
              onEditorReady={setEditor}
              onAddLink={addLink}
              onAddImage={() => setError("Image uploads are managed by the article author. Existing images are preserved.")}
              allowImageInsert={false}
            />
            <Button type="button" disabled={saving || !editor} onClick={() => void saveArticle()}>{saving ? "Saving changes…" : "Save article changes"}</Button>
          </>}
    </section>
  );
}
