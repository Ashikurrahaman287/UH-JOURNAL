import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import { useSearchParams } from "react-router-dom";
import { Button } from "../components/Button";
import { RichArticleEditor } from "../components/RichArticleEditor";
import { RichTextContent } from "../components/RichTextContent";
import { StatusMessage } from "../components/StatusMessage";
import { TextField } from "../components/TextField";
import { useAuth } from "../lib/AuthContext";
import {
  articleImageTypes,
  createArticleSlug,
  getSignedArticleImageUrls,
  maximumArticleContentCharacters,
  validateArticleImage,
} from "../lib/articleAuthoring";
import { contentForEditor, contentForStorage, emptyArticleContent, safeArticleLink } from "../lib/articleContent";
import { getArticleCategories, type ArticleCategory } from "../lib/journal";
import { usePageMeta } from "../lib/usePageMeta";

type ArticleStatus = "draft" | "published" | "hidden";
type OwnedArticle = {
  id: string;
  author_id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: JSONContent;
  cover_image_path: string | null;
  category_id: string | null;
  status: ArticleStatus;
  published_at: string | null;
  updated_at: string;
};
type ListedArticle = Pick<OwnedArticle, "id" | "title" | "slug" | "status" | "updated_at">;
type BusyAction = "save" | "publish" | "delete" | "cover" | "inline" | "cover-remove" | null;
type DialogAction = "delete" | "unpublish" | null;

const articleColumns = "id,author_id,title,slug,excerpt,content,cover_image_path,category_id,status,published_at,updated_at";
const imageInputTypes = Object.keys(articleImageTypes).join(",");

function collectImagePaths(node: JSONContent): string[] {
  const paths: string[] = [];
  if (node.type === "image" && typeof node.attrs?.src === "string") paths.push(node.attrs.src);
  for (const child of node.content ?? []) paths.push(...collectImagePaths(child));
  return paths;
}

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "" : new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

export function WritePage() {
  const { client, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const articleId = searchParams.get("article");
  const userId = user?.id;
  const [article, setArticle] = useState<OwnedArticle | null>(null);
  const [ownedArticles, setOwnedArticles] = useState<ListedArticle[]>([]);
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [content, setContent] = useState<JSONContent>(emptyArticleContent);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [mediaPaths, setMediaPaths] = useState<string[]>([]);
  const [coverUrl, setCoverUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const [dialogAction, setDialogAction] = useState<DialogAction>(null);
  const [linkError, setLinkError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorSession, setEditorSession] = useState(0);
  const coverInput = useRef<HTMLInputElement>(null);
  const inlineImageInput = useRef<HTMLInputElement>(null);
  const requestNumber = useRef(0);
  const newSlug = useRef("");

  usePageMeta({
    title: previewing ? "Article preview" : article?.title || "Write an article",
    description: "Write, save, preview, and publish an article for the Undergraduate Hub Journal.",
    path: "/write",
    noIndex: true,
  });

  useEffect(() => {
    const thisRequest = ++requestNumber.current;
    if (!client || !userId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setNotice("");

    void (async () => {
      try {
        const [categoryResult, listResult] = await Promise.all([
          getArticleCategories(client),
          client.from("articles")
            .select("id,title,slug,status,updated_at")
            .eq("author_id", userId)
            .order("updated_at", { ascending: false })
            .limit(20),
        ]);
        if (!active || thisRequest !== requestNumber.current) return;
        setCategories(categoryResult);
        if (listResult.error) throw new Error("Your articles could not be loaded.");
        const list = (listResult.data ?? []) as ListedArticle[];
        setOwnedArticles(list);

        if (!articleId) {
          newSlug.current = "";
          setArticle(null);
          setTitle("");
          setExcerpt("");
          setCategoryId("");
          setContent(emptyArticleContent);
          setImageUrls({});
          setMediaPaths([]);
          setCoverUrl("");
          setPreviewing(false);
          return;
        }

        if (!/^[0-9a-f-]{36}$/i.test(articleId)) {
          throw new Error("This article could not be found in your account.");
        }

        const { data: articleRow, error: articleError } = await client.from("articles")
          .select(articleColumns)
          .eq("id", articleId)
          .eq("author_id", userId)
          .maybeSingle();
        if (articleError || !articleRow) throw new Error("This article could not be found in your account.");

        const loadedArticle = articleRow as OwnedArticle;
        const { data: mediaRows, error: mediaError } = await client.from("article_media")
          .select("object_path")
          .eq("article_id", loadedArticle.id);
        if (mediaError) throw new Error("Article images could not be loaded. Check the Storage policies.");

        const loadedMediaPaths = (mediaRows ?? []).map((row) => row.object_path as string);
        let signedUrls: Record<string, string> = {};
        try {
          signedUrls = await getSignedArticleImageUrls(client, [...loadedMediaPaths, loadedArticle.cover_image_path ?? ""]);
        } catch {
          setNotice("Some private images could not be previewed. Their stored paths are preserved while editing.");
        }

        if (!active || thisRequest !== requestNumber.current) return;
        const loadedContent = loadedArticle.content && typeof loadedArticle.content === "object"
          ? loadedArticle.content
          : emptyArticleContent;
        setArticle(loadedArticle);
        setTitle(loadedArticle.title);
        setExcerpt(loadedArticle.excerpt ?? "");
        setCategoryId(loadedArticle.category_id ?? "");
        setContent(contentForEditor(loadedContent, signedUrls, userId));
        setImageUrls(signedUrls);
        setMediaPaths(loadedMediaPaths);
        setCoverUrl(loadedArticle.cover_image_path ? signedUrls[loadedArticle.cover_image_path] ?? "" : "");
        setPreviewing(false);
        newSlug.current = loadedArticle.slug;
        if (loadedArticle.status === "hidden") {
          setNotice("This article has been hidden by a moderator and cannot be edited here.");
        }
      } catch (loadError) {
        if (active && thisRequest === requestNumber.current) {
          setError(loadError instanceof Error ? loadError.message : "The writing workspace could not be loaded.");
        }
      } finally {
        if (active && thisRequest === requestNumber.current) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [client, userId, articleId]);

  function beginNewArticle() {
    newSlug.current = "";
    setEditorSession((session) => session + 1);
    setSearchParams({});
  }

  function openArticle(id: string) {
    setSearchParams({ article: id });
  }

  async function saveArticle(targetStatus: "draft" | "published") {
    if (!client || !userId) return;
    const cleanTitle = title.trim();
    const cleanExcerpt = excerpt.trim();
    if (cleanTitle.length < 1 || cleanTitle.length > 200) {
      setError("Add a title between 1 and 200 characters.");
      return;
    }
    if (cleanExcerpt.length > 500) {
      setError("Keep the excerpt to 500 characters or fewer.");
      return;
    }

    const storedContent = contentForStorage(content, userId);
    if (JSON.stringify(storedContent).length > maximumArticleContentCharacters) {
      setError("This article is too large to save. Reduce the text or remove some images.");
      return;
    }

    setBusyAction(targetStatus === "published" ? "publish" : "save");
    setError("");
    setNotice("");
    try {
      const articleValues = {
        title: cleanTitle,
        excerpt: cleanExcerpt || null,
        content: storedContent,
        category_id: categoryId || null,
        status: targetStatus,
      };

      let savedArticle: OwnedArticle;
      if (article) {
        if (article.status === "hidden") throw new Error("This article is hidden and cannot be edited.");
        const { data, error: saveError } = await client.from("articles")
          .update(articleValues)
          .eq("id", article.id)
          .eq("author_id", userId)
          .select(articleColumns)
          .single();
        if (saveError || !data) {
          if (saveError?.code === "23505") throw new Error("A unique article slug conflicted while saving. Try again.");
          throw new Error("The article could not be saved. Check your connection and try again.");
        }
        savedArticle = data as OwnedArticle;
      } else {
        if (!newSlug.current) newSlug.current = createArticleSlug(cleanTitle);
        const { data, error: insertError } = await client.from("articles")
          .insert({ ...articleValues, author_id: userId, slug: newSlug.current })
          .select(articleColumns)
          .single();
        if (insertError || !data) {
          if (insertError?.code === "23505") {
            newSlug.current = "";
            throw new Error("This article slug was already used. Save again to generate a new one.");
          }
          throw new Error("The article could not be created. Check your connection and try again.");
        }
        savedArticle = data as OwnedArticle;
      }

      setArticle(savedArticle);
      setOwnedArticles((current) => [
        { id: savedArticle.id, title: savedArticle.title, slug: savedArticle.slug, status: savedArticle.status, updated_at: savedArticle.updated_at },
        ...current.filter((item) => item.id !== savedArticle.id),
      ].slice(0, 20));
      if (articleId !== savedArticle.id) setSearchParams({ article: savedArticle.id }, { replace: true });

      const referencedPaths = new Set(collectImagePaths(storedContent));
      const obsoletePaths = mediaPaths.filter((path) => !referencedPaths.has(path));
      let cleanupFailed = false;
      if (obsoletePaths.length > 0) {
        const { error: mediaDeleteError } = await client.from("article_media")
          .delete()
          .eq("article_id", savedArticle.id)
          .in("object_path", obsoletePaths);
        if (mediaDeleteError) {
          cleanupFailed = true;
        } else {
          const { error: storageDeleteError } = await client.storage.from("article-images").remove(obsoletePaths);
          cleanupFailed = Boolean(storageDeleteError);
          setMediaPaths((current) => current.filter((path) => !obsoletePaths.includes(path)));
          setImageUrls((current) => Object.fromEntries(Object.entries(current).filter(([path]) => !obsoletePaths.includes(path))));
        }
      }

      setNotice(cleanupFailed
        ? targetStatus === "published"
          ? "Your article is published. A removed image file may need storage cleanup."
          : "Your draft is saved. A removed image file may need storage cleanup."
        : targetStatus === "published"
          ? "Your article is published and publicly readable."
          : "Your draft has been saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The article could not be saved.");
    } finally {
      setBusyAction(null);
    }
  }

  async function uploadCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!client || !userId || !article) {
      setError("Save the article as a draft before adding a cover image.");
      event.target.value = "";
      return;
    }
    const validationError = validateArticleImage(file);
    if (validationError) {
      setError(validationError);
      event.target.value = "";
      return;
    }

    setBusyAction("cover");
    setError("");
    setNotice("");
    const previousPath = article.cover_image_path;
    const extension = articleImageTypes[file.type];
    const objectPath = `${userId}/${crypto.randomUUID()}.${extension}`;
    let articleUpdated = false;
    try {
      const { error: uploadError } = await client.storage.from("article-images").upload(objectPath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw new Error("The cover image could not be uploaded.");

      const urls = await getSignedArticleImageUrls(client, [objectPath]);
      const nextCoverUrl = urls[objectPath];
      if (!nextCoverUrl) throw new Error("The new cover could not be previewed. Your current cover has not changed.");

      const { data, error: updateError } = await client.from("articles")
        .update({ cover_image_path: objectPath })
        .eq("id", article.id)
        .eq("author_id", userId)
        .select(articleColumns)
        .single();
      if (updateError || !data) {
        await client.storage.from("article-images").remove([objectPath]);
        throw new Error("The cover could not be linked to your article. The previous cover remains in place.");
      }

      articleUpdated = true;
      setArticle(data as OwnedArticle);
      setCoverUrl(nextCoverUrl);
      setImageUrls((current) => ({ ...current, ...urls }));
      if (previousPath) {
        const { error: cleanupError } = await client.storage.from("article-images").remove([previousPath]);
        setNotice(cleanupError ? "The new cover is saved. The previous image may need storage cleanup." : "Cover image updated.");
      } else {
        setNotice("Cover image updated.");
      }
    } catch (uploadError) {
      if (!articleUpdated) await client.storage.from("article-images").remove([objectPath]);
      setError(uploadError instanceof Error ? uploadError.message : "The cover image could not be updated.");
    } finally {
      setBusyAction(null);
      event.target.value = "";
    }
  }

  async function removeCover() {
    if (!client || !userId || !article?.cover_image_path) return;
    const previousPath = article.cover_image_path;
    setBusyAction("cover-remove");
    setError("");
    setNotice("");
    try {
      const { data, error: updateError } = await client.from("articles")
        .update({ cover_image_path: null })
        .eq("id", article.id)
        .eq("author_id", userId)
        .select(articleColumns)
        .single();
      if (updateError || !data) throw new Error("The cover could not be removed from the article.");
      setArticle(data as OwnedArticle);
      setCoverUrl("");
      setImageUrls((current) => {
        const next = { ...current };
        delete next[previousPath];
        return next;
      });
      const { error: removeError } = await client.storage.from("article-images").remove([previousPath]);
      setNotice(removeError ? "The cover was removed. Its old file may need storage cleanup." : "Cover image removed.");
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "The cover could not be removed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function uploadInlineImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!client || !userId || !article || !editor) {
      setError("Save the article as a draft before inserting inline images.");
      event.target.value = "";
      return;
    }
    const validationError = validateArticleImage(file);
    if (validationError) {
      setError(validationError);
      event.target.value = "";
      return;
    }

    setBusyAction("inline");
    setError("");
    setNotice("");
    const objectPath = `${userId}/${crypto.randomUUID()}.${articleImageTypes[file.type]}`;
    let mediaRowCreated = false;
    try {
      const { error: uploadError } = await client.storage.from("article-images").upload(objectPath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw new Error("The article image could not be uploaded.");

      const { error: mediaError } = await client.from("article_media").insert({
        article_id: article.id,
        object_path: objectPath,
      });
      if (mediaError) {
        await client.storage.from("article-images").remove([objectPath]);
        throw new Error("The image could not be attached to your article. Check the Storage policies.");
      }
      mediaRowCreated = true;

      const urls = await getSignedArticleImageUrls(client, [objectPath]);
      const signedUrl = urls[objectPath];
      if (!signedUrl) throw new Error("The uploaded image could not be previewed.");
      setImageUrls((current) => ({ ...current, ...urls }));
      setMediaPaths((current) => [...new Set([...current, objectPath])]);
      editor.chain().focus().insertContent({
        type: "image",
        attrs: { src: signedUrl, storagePath: objectPath, alt: file.name },
      }).run();
      setNotice("Image inserted. Save the article to keep the change.");
    } catch (uploadError) {
      if (mediaRowCreated) {
        await client.from("article_media").delete().eq("article_id", article.id).eq("object_path", objectPath);
      }
      await client.storage.from("article-images").remove([objectPath]);
      setError(uploadError instanceof Error ? uploadError.message : "The article image could not be inserted.");
    } finally {
      setBusyAction(null);
      event.target.value = "";
    }
  }

  function applyLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const href = safeArticleLink(linkHref);
    if (!href) {
      setLinkError("Use an http(s), mailto, tel, or same-page link. Other schemes are not allowed.");
      return;
    }
    if (editor.state.selection.empty) {
      setLinkError("Select the text you want to link, then open this control again.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLinkDialogOpen(false);
    setLinkError("");
    setLinkHref("");
  }

  function openLinkDialog() {
    setLinkError("");
    setLinkHref(editor?.getAttributes("link").href ?? "");
    setLinkDialogOpen(true);
  }

  function removeSelectedLink() {
    editor?.chain().focus().extendMarkRange("link").unsetLink().run();
    setLinkDialogOpen(false);
    setLinkError("");
  }

  async function deleteArticle() {
    if (!client || !userId || !article) return;
    setBusyAction("delete");
    setError("");
    setNotice("");
    try {
      const { data: mediaRows, error: mediaError } = await client.from("article_media")
        .select("object_path")
        .eq("article_id", article.id);
      if (mediaError) throw new Error("Article images could not be listed, so the article was not deleted.");

      const filePaths = [article.cover_image_path, ...(mediaRows ?? []).map((row) => row.object_path as string)]
        .filter((path): path is string => Boolean(path));
      const { error: deleteError } = await client.from("articles")
        .delete()
        .eq("id", article.id)
        .eq("author_id", userId);
      if (deleteError) throw new Error("The article could not be deleted.");

      setOwnedArticles((current) => current.filter((item) => item.id !== article.id));
      setDialogAction(null);
      setSearchParams({});
      if (filePaths.length > 0) {
        const { error: storageError } = await client.storage.from("article-images").remove(filePaths);
        setNotice(storageError ? "Article deleted. One or more old image files may need storage cleanup." : "Article deleted.");
      } else {
        setNotice("Article deleted.");
      }
    } catch (deleteError) {
      setDialogAction(null);
      setError(deleteError instanceof Error ? deleteError.message : "The article could not be deleted.");
    } finally {
      setBusyAction(null);
    }
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && busyAction === null) setDialogAction(null);
  }

  function onLinkDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && busyAction === null) setLinkDialogOpen(false);
  }

  const isHidden = article?.status === "hidden";
  const selectedCategory = categories.find((category) => category.id === categoryId);
  const saveLabel = busyAction === "save" ? "Saving draft…" : article?.status === "published" ? "Unpublish & save draft" : "Save draft";
  const publishLabel = busyAction === "publish"
    ? "Publishing…"
    : article?.status === "published" ? "Save & publish changes" : "Publish now";
  const safePreviewContent = userId ? contentForStorage(content, userId) : emptyArticleContent;
  const showPageLoading = loading && Boolean(client && userId);

  if (showPageLoading) {
    return <section className="page-container page-section writer-shell"><StatusMessage variant="loading">Loading your writing desk…</StatusMessage></section>;
  }

  return (
    <section className="page-container page-section writer-shell" aria-labelledby="write-title">
      <header className="writer-page-header">
        <div>
          <p className="eyebrow">The writing desk</p>
          <h1 id="write-title" className="page-title">{previewing ? "Article preview" : article ? "Edit your article" : "Write an article"}</h1>
        </div>
        <div className="writer-header-actions">
          {previewing
            ? <Button type="button" variant="secondary" onClick={() => setPreviewing(false)}>Back to editor</Button>
            : <Button type="button" variant="secondary" onClick={() => setPreviewing(true)}>Preview</Button>}
          <Button type="button" variant="secondary" onClick={beginNewArticle}>New article</Button>
        </div>
      </header>

      {!client && <StatusMessage variant="error">Connect a Journal Supabase project before saving or publishing articles.</StatusMessage>}
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      {notice && <StatusMessage>{notice}</StatusMessage>}
      {isHidden && <StatusMessage variant="error">This article is hidden by a moderator. Editing and publishing are unavailable.</StatusMessage>}

      <div className="writer-layout">
        <aside className="writer-sidebar" aria-label="Your articles">
          <div className="writer-sidebar-heading"><h2>Your articles</h2><span>{ownedArticles.length}</span></div>
          <Button type="button" onClick={beginNewArticle}>New article</Button>
          {ownedArticles.length === 0
            ? <p className="writer-list-empty">Your drafts and published articles will appear here.</p>
            : <ul className="owned-article-list">
                {ownedArticles.map((item) => <li key={item.id}>
                  <button className={`owned-article-item${article?.id === item.id ? " is-selected" : ""}`} type="button" onClick={() => openArticle(item.id)}>
                    <strong>{item.title || "Untitled article"}</strong>
                    <span><span className={`article-status article-status--${item.status}`}>{item.status === "published" ? "Published" : item.status === "hidden" ? "Hidden" : "Draft"}</span><time dateTime={item.updated_at}>{formatUpdatedAt(item.updated_at)}</time></span>
                  </button>
                </li>)}
              </ul>}
        </aside>

        <div className="writer-main">
          {previewing
            ? <article className="writer-preview" aria-labelledby="preview-title">
                <p className="preview-kicker">Preview · Not published</p>
                {selectedCategory && <span className="article-category">{selectedCategory.name}</span>}
                <h2 id="preview-title">{title.trim() || "Untitled article"}</h2>
                {excerpt.trim() && <p className="article-deck">{excerpt.trim()}</p>}
                {coverUrl && <figure className="article-cover-image"><img src={coverUrl} alt={title.trim() || "Article cover"} /></figure>}
                <RichTextContent content={safePreviewContent} imageUrls={imageUrls} />
                <Button type="button" variant="secondary" onClick={() => setPreviewing(false)}>Return to editor</Button>
              </article>
            : <>
                <div className="writer-metadata-grid">
                  <TextField id="article-title" label="Article title" maxLength={200} required disabled={isHidden} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Give your story a title" />
                  <label className="field" htmlFor="article-category">
                    <span className="field-label">Category</span>
                    <select className="editor-select" id="article-category" disabled={isHidden} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                      <option value="">Choose a category</option>
                      {categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
                    </select>
                  </label>
                  <label className="field writer-excerpt-field" htmlFor="article-excerpt">
                    <span className="field-label">Excerpt <span className="field-character-count">{excerpt.length}/500</span></span>
                    <textarea id="article-excerpt" disabled={isHidden} maxLength={500} rows={3} value={excerpt} onChange={(event) => setExcerpt(event.target.value)} placeholder="A short introduction for readers" />
                  </label>
                </div>

                <section className="cover-image-control" aria-labelledby="cover-image-title">
                  <div className="cover-image-copy">
                    <h2 id="cover-image-title">Cover image</h2>
                    <p>JPEG, PNG, WebP, or AVIF · up to 10 MB. Stored privately.</p>
                  </div>
                  <input ref={coverInput} className="visually-hidden" id="article-cover-file" type="file" accept={imageInputTypes} onChange={(event) => { void uploadCover(event); }} disabled={!article || busyAction !== null || isHidden} />
                  <label className={`button button--secondary editor-file-picker${!article || busyAction !== null || isHidden ? " is-disabled" : ""}`} htmlFor="article-cover-file" aria-disabled={!article || busyAction !== null || isHidden}>Choose cover</label>
                  {coverUrl && <div className="cover-image-preview"><img src={coverUrl} alt="Current article cover preview" /><Button type="button" variant="secondary" disabled={busyAction !== null || isHidden} onClick={() => { void removeCover(); }}>Remove cover</Button></div>}
                  {!article && <p className="field-hint">Save a draft before uploading a cover image.</p>}
                </section>

                <section className="article-body-editor" aria-labelledby="body-editor-title">
                  <div className="editor-heading-row"><h2 id="body-editor-title">Article body</h2><span>Changes are saved when you choose an action below.</span></div>
                  <input ref={inlineImageInput} className="visually-hidden" id="article-inline-image-file" type="file" accept={imageInputTypes} onChange={(event) => { void uploadInlineImage(event); }} disabled={!article || busyAction !== null || isHidden} />
                  <RichArticleEditor
                    key={article?.id ?? `new-article-${editorSession}`}
                    initialContent={content}
                    disabled={busyAction !== null || isHidden}
                    onContentChange={setContent}
                    onEditorReady={setEditor}
                    onAddLink={openLinkDialog}
                    onAddImage={() => {
                      if (!article) {
                        setError("Save a draft before inserting inline images.");
                        return;
                      }
                      inlineImageInput.current?.click();
                    }}
                  />
                  {!article && <p className="field-hint editor-save-hint">Save a draft before inserting article images.</p>}
                </section>

                {!isHidden && <div className="writer-publish-actions">
                  {article?.status === "published"
                    ? <Button type="button" variant="secondary" disabled={busyAction !== null} onClick={() => setDialogAction("unpublish")}>{busyAction === "save" ? "Saving…" : saveLabel}</Button>
                    : <Button type="button" variant="secondary" disabled={busyAction !== null || !client} onClick={() => { void saveArticle("draft"); }}>{saveLabel}</Button>}
                  <Button type="button" disabled={busyAction !== null || !client} onClick={() => { void saveArticle("published"); }}>{publishLabel}</Button>
                  {article && <Button type="button" variant="secondary" disabled={busyAction !== null} onClick={() => setDialogAction("delete")}>Delete article</Button>}
                </div>}
                {isHidden && article && <div className="writer-publish-actions"><Button type="button" variant="secondary" disabled={busyAction !== null} onClick={() => setDialogAction("delete")}>Delete article</Button></div>}
              </>}
        </div>
      </div>

      {linkDialogOpen && <div className="editor-dialog-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setLinkDialogOpen(false); }}>
        <div className="editor-dialog" role="dialog" aria-modal="true" aria-labelledby="link-dialog-title" onKeyDown={onLinkDialogKeyDown}>
          <h2 id="link-dialog-title">Add a link</h2>
          <p>Select text in the article before adding a link.</p>
          {linkError && <StatusMessage variant="error">{linkError}</StatusMessage>}
          <form className="editor-dialog-form" onSubmit={applyLink}>
            <TextField id="article-link-url" label="Web address or contact link" type="text" autoComplete="url" autoFocus value={linkHref} onChange={(event) => setLinkHref(event.target.value)} placeholder="https://example.org" />
            <div className="editor-dialog-actions">
              <Button type="submit">Apply link</Button>
              {editor?.isActive("link") && <Button type="button" variant="secondary" onClick={removeSelectedLink}>Remove link</Button>}
              <Button type="button" variant="secondary" onClick={() => setLinkDialogOpen(false)}>Cancel</Button>
            </div>
          </form>
        </div>
      </div>}

      {dialogAction && <div className="editor-dialog-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && busyAction === null) setDialogAction(null); }}>
        <div className="editor-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" onKeyDown={onDialogKeyDown}>
          <h2 id="confirm-dialog-title">{dialogAction === "delete" ? "Delete this article?" : "Move this article back to drafts?"}</h2>
          <p>{dialogAction === "delete" ? "This permanently deletes your article. Published readers will no longer be able to open it." : "This will remove the article from public reading until you publish it again."}</p>
          <div className="editor-dialog-actions">
            <Button type="button" variant="secondary" disabled={busyAction !== null} onClick={() => setDialogAction(null)}>Cancel</Button>
            <Button type="button" disabled={busyAction !== null} onClick={() => { if (dialogAction === "delete") void deleteArticle(); else { setDialogAction(null); void saveArticle("draft"); } }}>{busyAction === "delete" || busyAction === "save" ? "Working…" : dialogAction === "delete" ? "Delete article" : "Move to drafts"}</Button>
          </div>
        </div>
      </div>}
    </section>
  );
}