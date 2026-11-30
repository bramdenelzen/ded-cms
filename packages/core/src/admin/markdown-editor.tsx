"use client";

/*
 * Rich text editor for richText fields. Marketers edit formatted text; the value stays Markdown,
 * so stored content, `<RichText>` and every component that renders it keep working.
 *
 * Only what `<RichText>` renders is offered (CommonMark: headings, bold, italic, code, links,
 * lists, quotes, code blocks, rules). Strike-through and underline are left out on purpose:
 * react-markdown without GFM would show them as raw characters on the live site.
 *
 * The "Markdown" toggle shows the source for people who prefer typing it.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  Code,
  FileCode,
  Heading2,
  Heading3,
  Heading4,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  SquareCode,
  Undo2,
} from "lucide-react";

export interface MarkdownEditorProps {
  id?: string;
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
}

/** Turns what the editor emits back into the stored value. An empty document is "". */
function normalize(markdown: string): string {
  return markdown.trim() === "" ? "" : markdown;
}

export function MarkdownEditor({ id, value, onChange, placeholder }: MarkdownEditorProps) {
  const [source, setSource] = useState(false);
  // The last value this editor produced. A `value` prop equal to it is our own echo and is ignored,
  // so typing never resets the cursor. Anything else (another entry, undo in the page editor) is
  // loaded into the editor.
  const emitted = useRef(value ?? "");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        strike: false,
        underline: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      Markdown,
      Placeholder.configure({ placeholder: placeholder ?? "Start writing…" }),
    ],
    content: value ?? "",
    contentType: "markdown",
    editorProps: { attributes: { class: "md-content", ...(id ? { id } : {}), "aria-multiline": "true", role: "textbox" } },
    onUpdate: ({ editor }) => {
      const next = normalize(editor.getMarkdown());
      emitted.current = next;
      onChangeRef.current(next);
    },
  });

  useEffect(() => {
    if (!editor || source) return;
    const incoming = value ?? "";
    if (incoming === emitted.current) return;
    emitted.current = incoming;
    editor.commands.setContent(incoming, { contentType: "markdown", emitUpdate: false });
  }, [editor, value, source]);

  return (
    <div className={`md-editor${source ? " is-source" : ""}`}>
      <Toolbar editor={editor} source={source} onToggleSource={() => setSource((s) => !s)} />
      {source ? (
        <textarea
          id={id}
          className="md-source"
          rows={10}
          value={value ?? ""}
          onChange={(e) => {
            emitted.current = e.target.value;
            onChange(e.target.value);
            editor?.commands.setContent(e.target.value, { contentType: "markdown", emitUpdate: false });
          }}
        />
      ) : (
        <EditorContent editor={editor} className="md-body" />
      )}
    </div>
  );
}

function Toolbar({ editor, source, onToggleSource }: { editor: Editor | null; source: boolean; onToggleSource: () => void }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            code: e.isActive("code"),
            h2: e.isActive("heading", { level: 2 }),
            h3: e.isActive("heading", { level: 3 }),
            h4: e.isActive("heading", { level: 4 }),
            paragraph: e.isActive("paragraph"),
            bullet: e.isActive("bulletList"),
            ordered: e.isActive("orderedList"),
            quote: e.isActive("blockquote"),
            codeBlock: e.isActive("codeBlock"),
            link: e.isActive("link"),
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
          }
        : null,
  });
  const off = source || !editor || !state;
  const chain = () => editor!.chain().focus();

  const openLink = () => {
    if (!editor) return;
    setHref((editor.getAttributes("link").href as string | undefined) ?? "");
    setLinkOpen(true);
  };
  const applyLink = () => {
    if (!editor) return;
    const url = href.trim();
    if (!url) chain().extendMarkRange("link").unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive("link")) {
      // Nothing selected: insert the URL as its own linked text.
      chain().insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
    } else chain().extendMarkRange("link").setLink({ href: url }).run();
    setLinkOpen(false);
  };

  return (
    <>
      <div className="md-toolbar" role="toolbar" aria-label="Formatting">
        <Tool label="Paragraph" active={state?.paragraph && !state.bullet && !state.ordered && !state.quote} disabled={off} onClick={() => chain().setParagraph().run()}>
          <Pilcrow size={15} />
        </Tool>
        <Tool label="Heading 2" active={state?.h2} disabled={off} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          <Heading2 size={15} />
        </Tool>
        <Tool label="Heading 3" active={state?.h3} disabled={off} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          <Heading3 size={15} />
        </Tool>
        <Tool label="Heading 4" active={state?.h4} disabled={off} onClick={() => chain().toggleHeading({ level: 4 }).run()}>
          <Heading4 size={15} />
        </Tool>
        <span className="md-sep" />
        <Tool label="Bold (Ctrl+B)" active={state?.bold} disabled={off} onClick={() => chain().toggleBold().run()}>
          <Bold size={15} />
        </Tool>
        <Tool label="Italic (Ctrl+I)" active={state?.italic} disabled={off} onClick={() => chain().toggleItalic().run()}>
          <Italic size={15} />
        </Tool>
        <Tool label="Inline code" active={state?.code} disabled={off} onClick={() => chain().toggleCode().run()}>
          <Code size={15} />
        </Tool>
        <Tool label="Link" active={state?.link || linkOpen} disabled={off} onClick={() => (linkOpen ? setLinkOpen(false) : openLink())}>
          <Link2 size={15} />
        </Tool>
        <span className="md-sep" />
        <Tool label="Bulleted list" active={state?.bullet} disabled={off} onClick={() => chain().toggleBulletList().run()}>
          <List size={15} />
        </Tool>
        <Tool label="Numbered list" active={state?.ordered} disabled={off} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered size={15} />
        </Tool>
        <Tool label="Quote" active={state?.quote} disabled={off} onClick={() => chain().toggleBlockquote().run()}>
          <Quote size={15} />
        </Tool>
        <Tool label="Code block" active={state?.codeBlock} disabled={off} onClick={() => chain().toggleCodeBlock().run()}>
          <SquareCode size={15} />
        </Tool>
        <Tool label="Divider" disabled={off} onClick={() => chain().setHorizontalRule().run()}>
          <Minus size={15} />
        </Tool>
        <span className="md-sep" />
        <Tool label="Undo (Ctrl+Z)" disabled={off || !state?.canUndo} onClick={() => chain().undo().run()}>
          <Undo2 size={15} />
        </Tool>
        <Tool label="Redo (Ctrl+Shift+Z)" disabled={off || !state?.canRedo} onClick={() => chain().redo().run()}>
          <Redo2 size={15} />
        </Tool>
        <span className="md-spacer" />
        <Tool label={source ? "Back to the editor" : "Edit as Markdown"} active={source} disabled={!editor} onClick={() => { setLinkOpen(false); onToggleSource(); }}>
          <FileCode size={15} />
          <span className="md-tool-text">Markdown</span>
        </Tool>
      </div>
      {linkOpen && !source && (
        <div className="md-linkbar">
          <input
            className="input"
            autoFocus
            type="url"
            placeholder="https://… or /page"
            aria-label="Link address"
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setLinkOpen(false);
                editor?.commands.focus();
              }
            }}
          />
          <button type="button" className="btn btn-sm btn-primary" onClick={applyLink}>
            Apply
          </button>
          {state?.link && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                chain().extendMarkRange("link").unsetLink().run();
                setLinkOpen(false);
              }}
            >
              Remove link
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`md-tool${active ? " is-active" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={active ?? undefined}
      disabled={disabled}
      // Keep the text selection in the editor while clicking a tool.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
