import type { ReactNode } from "react";

type RichMark = { type?: string; attrs?: Record<string, unknown> };
type RichNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: RichMark[];
  content?: RichNode[];
};

function textAlignment(node: RichNode) {
  const alignment = node.attrs?.textAlign;
  return alignment === "center" || alignment === "right" || alignment === "justify"
    ? { textAlign: alignment as "center" | "right" | "justify" }
    : undefined;
}

function normalizeNode(value: unknown): RichNode | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const attrs = raw.attrs && typeof raw.attrs === "object" && !Array.isArray(raw.attrs)
    ? raw.attrs as Record<string, unknown>
    : undefined;
  const marks = Array.isArray(raw.marks)
    ? raw.marks.flatMap((mark): RichMark[] => {
        if (!mark || typeof mark !== "object" || Array.isArray(mark)) return [];
        const item = mark as Record<string, unknown>;
        const markAttrs = item.attrs && typeof item.attrs === "object" && !Array.isArray(item.attrs)
          ? item.attrs as Record<string, unknown>
          : undefined;
        return [{ type: typeof item.type === "string" ? item.type : undefined, attrs: markAttrs }];
      })
    : undefined;
  const content = Array.isArray(raw.content)
    ? raw.content.flatMap((child) => {
        const normalized = normalizeNode(child);
        return normalized ? [normalized] : [];
      })
    : undefined;

  return {
    type: typeof raw.type === "string" ? raw.type : undefined,
    text: typeof raw.text === "string" ? raw.text : undefined,
    attrs,
    marks,
    content,
  };
}

function safeLink(value: unknown) {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!href || href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return href || null;
  try {
    const parsed = new URL(href);
    return ["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol) ? href : null;
  } catch {
    return null;
  }
}

function renderText(node: RichNode, key: string): ReactNode {
  let value: ReactNode = node.text ?? "";
  for (const [index, mark] of (node.marks ?? []).entries()) {
    switch (mark.type) {
      case "bold":
        value = <strong key={`${key}-bold-${index}`}>{value}</strong>;
        break;
      case "italic":
        value = <em key={`${key}-italic-${index}`}>{value}</em>;
        break;
      case "underline":
        value = <u key={`${key}-underline-${index}`}>{value}</u>;
        break;
      case "strike":
        value = <s key={`${key}-strike-${index}`}>{value}</s>;
        break;
      case "code":
        value = <code key={`${key}-code-${index}`}>{value}</code>;
        break;
      case "link": {
        const href = safeLink(mark.attrs?.href);
        if (!href) break;
        const external = /^https?:/i.test(href) && new URL(href).origin !== window.location.origin;
        value = <a key={`${key}-link-${index}`} href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>{value}</a>;
        break;
      }
    }
  }
  return value;
}

function renderNode(node: RichNode, imageUrls: Record<string, string>, key: string): ReactNode {
  const children = (node.content ?? []).map((child, index) => renderNode(child, imageUrls, `${key}-${index}`));
  switch (node.type) {
    case "text":
      return renderText(node, key);
    case "paragraph":
      return <p key={key} style={textAlignment(node)}>{children}</p>;
    case "heading": {
      const level = Number(node.attrs?.level);
      if (level === 2) return <h2 key={key} style={textAlignment(node)}>{children}</h2>;
      if (level === 3) return <h3 key={key} style={textAlignment(node)}>{children}</h3>;
      return <h4 key={key} style={textAlignment(node)}>{children}</h4>;
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList": {
      const start = Number(node.attrs?.start);
      return <ol key={key} start={Number.isInteger(start) && start > 0 ? start : 1}>{children}</ol>;
    }
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "hardBreak":
      return <br key={key} />;
    case "horizontalRule":
      return <hr key={key} />;
    case "image": {
      const path = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      const src = imageUrls[path];
      if (!src) return null;
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      return <figure className="article-inline-image" key={key}><img src={src} alt={alt} loading="lazy" decoding="async" /></figure>;
    }
    default:
      return children.length ? <span key={key}>{children}</span> : null;
  }
}

export function RichTextContent({ content, imageUrls }: { content: unknown; imageUrls: Record<string, string> }) {
  const documentNode = normalizeNode(content);
  if (documentNode?.type !== "doc" || !Array.isArray(documentNode.content)) {
    return <p className="article-content-empty">This article does not contain readable text.</p>;
  }

  const nodes = documentNode.content;
  return <div className="article-body">{nodes.map((node, index) => renderNode(node, imageUrls, `node-${index}`))}</div>;
}