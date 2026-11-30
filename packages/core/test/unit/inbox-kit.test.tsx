import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InboxField, InboxFields, inboxText } from "../../src/admin/inbox-kit";

describe("inboxText", () => {
  it.each([
    [null, ""],
    [undefined, ""],
    ["hi", "hi"],
    [3, "3"],
    [false, "false"],
    [{ url: "/api/cms/media/file/1/a.png", alt: "" }, "/api/cms/media/file/1/a.png"],
    [{ url: null }, ""],
    [["a", "b"], '["a","b"]'],
    [{ a: 1 }, '{"a":1}'],
  ])("%j -> %j", (value, expected) => {
    expect(inboxText(value)).toBe(expected);
  });
});

describe("InboxFields", () => {
  const entry = { id: "1", data: { name: "Ann", email: "ann@example.com", note: "" }, createdAt: "", readAt: null };
  const fields = [
    { key: "name", label: "Name", type: "text" as const },
    { key: "note", label: "Note", type: "textarea" as const },
  ];

  it("lists the given fields in order, with a dash for empty values", () => {
    const out = renderToStaticMarkup(<InboxFields entry={entry} fields={fields} />);
    expect(out).toBe(
      '<dl class="inbox-fields"><div class="inbox-field"><dt>Name</dt><dd>Ann</dd></div><div class="inbox-field"><dt>Note</dt><dd><span class="muted">–</span></dd></div></dl>',
    );
  });

  it("renders no links for values (apps add their own)", () => {
    const out = renderToStaticMarkup(<InboxFields entry={entry} fields={[{ key: "email", label: "Email", type: "text" }]} />);
    expect(out).not.toContain("<a");
    expect(out).toContain("ann@example.com");
  });

  it("escapes data from strangers", () => {
    const out = renderToStaticMarkup(
      <InboxFields entry={{ ...entry, data: { name: "<b>x</b>" } }} fields={[{ key: "name", label: "Name", type: "text" }]} />,
    );
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("appends custom fields after the listed ones", () => {
    const out = renderToStaticMarkup(
      <InboxFields entry={entry}>
        <InboxField label="Extra">yes</InboxField>
      </InboxFields>,
    );
    expect(out).toBe('<dl class="inbox-fields"><div class="inbox-field"><dt>Extra</dt><dd>yes</dd></div></dl>');
  });
});
