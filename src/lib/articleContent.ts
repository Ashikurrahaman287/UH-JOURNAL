import type { JSONContent } from "@tiptap/core";

export const emptyArticleContent: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

export function safeArticleLink(value: string) {
  const href = value.trim();
  if (!href) return null;
  if (href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return href;
  try {
    const parsed = new URL(href);
    return ["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol) ? href : null;
  } catch {
    return null;
  }
}

function safeOwnerImagePath(value: unknown, ownerId: string) {
  if (typeof value !== "string") return null;
  const [folder, filename, ...extra] = value.split("/");
  if (
    folder !== ownerId
    || !filename
    || extra.length > 0
    || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(filename)
    || filename.includes("..")
  ) return null;
  return value;
}

export function contentForStorage(content: JSONContent, ownerId: string): JSONContent {
  function sanitize(node: JSONContent): JSONContent | null {
    const attrs = { ...(node.attrs ?? {}) };
    if (node.type === "image") {
      const path = safeOwnerImagePath(attrs.storagePath ?? attrs.src, ownerId);
      if (!path) return null;
      attrs.src = path;
      delete attrs.storagePath;
    }

    const marks = node.marks?.flatMap((mark) => {
      if (mark.type !== "link") return [mark];
      const href = typeof mark.attrs?.href === "string" ? safeArticleLink(mark.attrs.href) : null;
      return href ? [{ ...mark, attrs: { ...mark.attrs, href } }] : [];
    });
    const children = node.content?.flatMap((child) => {
      const safeChild = sanitize(child);
      return safeChild ? [safeChild] : [];
    });

    return {
      ...node,
      attrs: Object.keys(attrs).length ? attrs : undefined,
      marks: marks?.length ? marks : undefined,
      content: children?.length ? children : undefined,
    };
  }

  return sanitize(content) ?? emptyArticleContent;
}

const editorNodeTypes = new Set([
  "doc", "paragraph", "heading", "bulletList", "orderedList", "listItem",
  "blockquote", "codeBlock", "horizontalRule", "text", "hardBreak", "image",
]);
const editorMarkTypes = new Set(["bold", "italic", "underline", "strike", "code", "link"]);

function normalizeEditorNode(value: unknown, depth: number, budget: { nodes: number }): JSONContent | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 64 || budget.nodes >= 5000) return null;
  budget.nodes += 1;
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== "string" || !editorNodeTypes.has(raw.type)) return null;

  const rawAttrs = raw.attrs && typeof raw.attrs === "object" && !Array.isArray(raw.attrs)
    ? raw.attrs as Record<string, unknown>
    : {};
  let attrs: Record<string, unknown> | undefined;
  if (raw.type === "image") {
    attrs = {
      src: typeof rawAttrs.src === "string" ? rawAttrs.src : "",
      alt: typeof rawAttrs.alt === "string" ? rawAttrs.alt : "",
      title: typeof rawAttrs.title === "string" ? rawAttrs.title : null,
      storagePath: typeof rawAttrs.storagePath === "string" ? rawAttrs.storagePath : null,
    };
  } else if (raw.type === "heading") {
    const level = Number(rawAttrs.level);
    attrs = { level: Number.isInteger(level) && level >= 1 && level <= 6 ? level : 2 };
  } else if (raw.type === "orderedList") {
    const start = Number(rawAttrs.start);
    attrs = { start: Number.isInteger(start) && start > 0 ? start : 1 };
  }

  const marks = Array.isArray(raw.marks)
    ? raw.marks.flatMap((rawMark) => {
        if (!rawMark || typeof rawMark !== "object" || Array.isArray(rawMark)) return [];
        const mark = rawMark as Record<string, unknown>;
        if (typeof mark.type !== "string" || !editorMarkTypes.has(mark.type)) return [];
        if (mark.type !== "link") return [{ type: mark.type }];
        const markAttrs = mark.attrs && typeof mark.attrs === "object" && !Array.isArray(mark.attrs)
          ? mark.attrs as Record<string, unknown>
          : {};
        const href = typeof markAttrs.href === "string" ? safeArticleLink(markAttrs.href) : null;
        return href ? [{ type: "link", attrs: { href } }] : [];
      })
    : undefined;
  const children = Array.isArray(raw.content)
    ? raw.content.flatMap((child) => {
        const normalized = normalizeEditorNode(child, depth + 1, budget);
        return normalized ? [normalized] : [];
      })
    : undefined;

  return {
    type: raw.type,
    text: raw.type === "text" && typeof raw.text === "string" ? raw.text.slice(0, 200_000) : undefined,
    attrs,
    marks: marks?.length ? marks : undefined,
    content: children?.length ? children : undefined,
  };
}

export function contentForEditor(content: unknown, imageUrls: Record<string, string>, ownerId: string): JSONContent {
  const normalized = normalizeEditorNode(content, 0, { nodes: 0 });
  if (!normalized || normalized.type !== "doc") return emptyArticleContent;

  function prepare(node: JSONContent): JSONContent | null {
    const attrs = { ...(node.attrs ?? {}) };
    if (node.type === "image") {
      const path = safeOwnerImagePath(attrs.storagePath ?? attrs.src, ownerId);
      if (!path) return null;
      const signedUrl = imageUrls[path];
      attrs.storagePath = path;
      attrs.src = signedUrl ?? path;
    }
    const marks = node.marks?.flatMap((mark) => {
      if (mark.type !== "link") return [mark];
      const href = typeof mark.attrs?.href === "string" ? safeArticleLink(mark.attrs.href) : null;
      return href ? [{ ...mark, attrs: { ...mark.attrs, href } }] : [];
    });
    const children = node.content?.flatMap((child) => {
      const preparedChild = prepare(child);
      return preparedChild ? [preparedChild] : [];
    });
    return {
      ...node,
      attrs: Object.keys(attrs).length ? attrs : undefined,
      marks: marks?.length ? marks : undefined,
      content: children?.length ? children : undefined,
    };
  }

  return prepare(normalized) ?? emptyArticleContent;
}