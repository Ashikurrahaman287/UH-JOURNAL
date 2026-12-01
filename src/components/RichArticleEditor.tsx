import { useEffect, useRef, useState } from "react";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { Editor, JSONContent } from "@tiptap/core";

const StorageImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      storagePath: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-storage-path"),
        renderHTML: (attributes) => attributes.storagePath ? { "data-storage-path": attributes.storagePath } : {},
      },
    };
  },
});

type RichArticleEditorProps = {
  initialContent: JSONContent;
  disabled?: boolean;
  allowImageInsert?: boolean;
  onContentChange: (content: JSONContent) => void;
  onEditorReady: (editor: Editor | null) => void;
  onAddLink: () => void;
  onAddImage: () => void;
};

function ToolButton({
  label,
  title,
  active = false,
  disabled = false,
  onClick,
}: {
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`editor-tool-button${active ? " is-active" : ""}`}
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function RichArticleEditor({
  initialContent,
  disabled = false,
  allowImageInsert = true,
  onContentChange,
  onEditorReady,
  onAddLink,
  onAddImage,
}: RichArticleEditorProps) {
  const onContentChangeRef = useRef(onContentChange);
  const onEditorReadyRef = useRef(onEditorReady);
  const [, setSelectionVersion] = useState(0);
  useEffect(() => { onContentChangeRef.current = onContentChange; }, [onContentChange]);
  useEffect(() => { onEditorReadyRef.current = onEditorReady; }, [onEditorReady]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Link.configure({
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        HTMLAttributes: { rel: "noopener noreferrer" },
      }),
      StorageImage.configure({ inline: false, allowBase64: false }),
    ],
    content: initialContent,
    editable: !disabled,
    editorProps: {
      attributes: {
        class: "article-editor-content",
        "aria-label": "Article body",
        spellcheck: "true",
      },
    },
    onUpdate: ({ editor: currentEditor }) => onContentChangeRef.current(currentEditor.getJSON()),
    onSelectionUpdate: () => setSelectionVersion((version) => version + 1),
  }, []);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [disabled, editor]);

  useEffect(() => {
    onEditorReadyRef.current(editor);
    return () => onEditorReadyRef.current(null);
  }, [editor]);

  if (!editor) return <div className="article-editor-loading" role="status">Preparing writing area…</div>;

  const blockStyle = editor.isActive("heading", { level: 2 })
    ? "h2"
    : editor.isActive("heading", { level: 3 })
      ? "h3"
      : editor.isActive("blockquote")
        ? "quote"
        : "paragraph";

  return (
    <div className="article-editor">
      <div className="editor-toolbar" role="toolbar" aria-label="Article formatting controls">
        <div className="editor-tool-group" role="group" aria-label="Text style">
          <select
            aria-label="Block style"
            value={blockStyle}
            disabled={disabled}
            onChange={(event) => {
              const chain = editor.chain().focus();
              if (event.target.value === "h2") chain.setHeading({ level: 2 }).run();
              else if (event.target.value === "h3") chain.setHeading({ level: 3 }).run();
              else if (event.target.value === "quote") chain.setBlockquote().run();
              else chain.setParagraph().run();
            }}
          >
            <option value="paragraph">Paragraph</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="quote">Blockquote</option>
          </select>
        </div>
        <div className="editor-tool-group" role="group" aria-label="Inline formatting">
          <ToolButton label="B" title="Bold" active={editor.isActive("bold")} disabled={disabled} onClick={() => editor.chain().focus().toggleBold().run()} />
          <ToolButton label="I" title="Italic" active={editor.isActive("italic")} disabled={disabled} onClick={() => editor.chain().focus().toggleItalic().run()} />
          <ToolButton label="U" title="Underline" active={editor.isActive("underline")} disabled={disabled} onClick={() => editor.chain().focus().toggleUnderline().run()} />
          <ToolButton label="S" title="Strikethrough" active={editor.isActive("strike")} disabled={disabled} onClick={() => editor.chain().focus().toggleStrike().run()} />
        </div>
        <div className="editor-tool-group" role="group" aria-label="Lists and media">
          <ToolButton label="• List" title="Bulleted list" active={editor.isActive("bulletList")} disabled={disabled} onClick={() => editor.chain().focus().toggleBulletList().run()} />
          <ToolButton label="1. List" title="Numbered list" active={editor.isActive("orderedList")} disabled={disabled} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
          <ToolButton label="Link" title="Insert or edit link" active={editor.isActive("link")} disabled={disabled} onClick={onAddLink} />
          {allowImageInsert && <ToolButton label="Image" title="Insert image" disabled={disabled} onClick={onAddImage} />}
          <ToolButton label="HR" title="Insert horizontal divider" disabled={disabled} onClick={() => editor.chain().focus().setHorizontalRule().run()} />
        </div>
        <div className="editor-tool-group" role="group" aria-label="Text alignment">
          <ToolButton label="Left" title="Align text left" active={editor.isActive({ textAlign: "left" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("left").run()} />
          <ToolButton label="Center" title="Align text center" active={editor.isActive({ textAlign: "center" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("center").run()} />
          <ToolButton label="Right" title="Align text right" active={editor.isActive({ textAlign: "right" })} disabled={disabled} onClick={() => editor.chain().focus().setTextAlign("right").run()} />
        </div>
        <div className="editor-tool-group editor-history-tools" role="group" aria-label="History">
          <ToolButton label="Undo" title="Undo" disabled={disabled || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} />
          <ToolButton label="Redo" title="Redo" disabled={disabled || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} />
        </div>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}