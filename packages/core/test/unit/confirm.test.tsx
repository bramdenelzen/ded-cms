import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmDialog, createConfirmStore } from "../../src/admin/ui";

describe("createConfirmStore", () => {
  it("resolves true when confirmed and closes", async () => {
    const store = createConfirmStore();
    const answer = store.request({ title: "Delete?" });
    expect(store.get()?.title).toBe("Delete?");
    store.answer(true);
    await expect(answer).resolves.toBe(true);
    expect(store.get()).toBeNull();
  });

  it("resolves false when cancelled", async () => {
    const store = createConfirmStore();
    const answer = store.request({ title: "Delete?" });
    store.answer(false);
    await expect(answer).resolves.toBe(false);
  });

  it("a new question cancels the open one", async () => {
    const store = createConfirmStore();
    const first = store.request({ title: "First?" });
    const second = store.request({ title: "Second?" });
    await expect(first).resolves.toBe(false);
    expect(store.get()?.title).toBe("Second?");
    store.answer(true);
    await expect(second).resolves.toBe(true);
  });

  it("answering with nothing open does nothing", () => {
    const store = createConfirmStore();
    expect(() => store.answer(true)).not.toThrow();
    expect(store.get()).toBeNull();
  });

  it("notifies subscribers on open and close, and stops after unsubscribe", () => {
    const store = createConfirmStore();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.request({ title: "Q?" });
    store.answer(false);
    expect(calls).toBe(2);
    off();
    store.request({ title: "Q?" });
    expect(calls).toBe(2);
  });
});

describe("ConfirmDialog", () => {
  const html = (danger: boolean) =>
    renderToStaticMarkup(
      <ConfirmDialog
        options={{ title: "Delete “Home”?", message: "This cannot be undone.", confirmLabel: "Delete page", danger }}
        onAnswer={() => {}}
      />,
    );

  it("is a modal alertdialog named by its title and described by its message", () => {
    const out = html(true);
    expect(out).toMatch(/role="alertdialog"/);
    expect(out).toMatch(/aria-modal="true"/);
    const labelledBy = out.match(/aria-labelledby="([^"]+)"/)?.[1];
    const describedBy = out.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(out).toContain(`<h2 id="${labelledBy}">Delete “Home”?</h2>`);
    expect(out).toMatch(new RegExp(`id="${describedBy}"[^>]*>.*This cannot be undone\\.`));
  });

  it("puts Cancel before the confirm button, so it gets the initial focus", () => {
    const out = html(true);
    expect(out.indexOf(">Cancel<")).toBeGreaterThan(-1);
    expect(out.indexOf(">Cancel<")).toBeLessThan(out.indexOf(">Delete page<"));
  });

  it("styles the confirm button as destructive only when asked", () => {
    expect(html(true)).toMatch(/class="btn btn-danger"[^>]*>Delete page</);
    expect(html(false)).toMatch(/class="btn btn-primary"[^>]*>Delete page</);
  });
});
