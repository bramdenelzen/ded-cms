import type postgres from "postgres";
import { answerConfirm, expect, test } from "../fixtures";

async function receive(sql: postgres.Sql, slug: string, data: Record<string, unknown>, minutesAgo = 0) {
  const [c] = await sql`select id from cms_collections where slug = ${slug}`;
  await sql`
    insert into cms_entries (collection_id, data, published_data, published_at, created_at)
    values (${c.id}, ${sql.json(data as never)}, ${sql.json(data as never)}, now(), now() - ${minutesAgo + " minutes"}::interval)`;
}

test("messages arrive in the inbox, can be read, marked unread, searched and deleted", async ({ page, sql }) => {
  await sql`delete from cms_entries where collection_id in (select id from cms_collections where slug = 'contact-messages')`;
  await receive(sql, "contact-messages", { name: "Ann Smith", email: "ann@example.com", message: "Can I book a table for six?" }, 5);
  await receive(sql, "contact-messages", { name: "Bob <b>Bold</b>", email: "bob@example.com", message: "Do you deliver?" }, 1);

  await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByLabel("2 unread")).toBeVisible();

  await nav.getByRole("link", { name: /Contact messages/ }).click();
  await expect(page.getByText("2 messages")).toBeVisible();
  const items = page.getByRole("listitem");
  // Newest first, with the preview field.
  await expect(items.first()).toContainText("Bob <b>Bold</b>");
  await expect(items.first()).toContainText("Do you deliver?");

  // Opening a message marks it read and shows the app's own detail view (with its Reply link).
  await items.filter({ hasText: "Ann Smith" }).click();
  const detail = page.locator(".inbox-detail");
  await expect(detail.getByRole("heading", { name: "Ann Smith" })).toBeVisible();
  await expect(detail.getByText("Can I book a table for six?")).toBeVisible();
  await expect(detail.getByRole("link", { name: "Reply" })).toHaveAttribute("href", /^mailto:ann@example\.com\?subject=/);
  await expect(nav.getByLabel("1 unread")).toBeVisible();

  await detail.getByRole("button", { name: "Mark unread" }).click();
  await expect(nav.getByLabel("2 unread")).toBeVisible();

  // Data from strangers is shown as text, never as HTML.
  await items.filter({ hasText: "Bob" }).click();
  await expect(detail.getByRole("heading", { name: "Bob <b>Bold</b>" })).toBeVisible();
  await expect(detail.locator("b")).toHaveCount(0);

  // Search.
  await page.getByRole("textbox", { name: "Search messages" }).fill("table");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Ann Smith");
  await page.getByRole("textbox", { name: "Search messages" }).fill("");
  await expect(items).toHaveCount(2);

  // Delete.
  await items.filter({ hasText: "Ann Smith" }).click();
  await detail.getByRole("button", { name: "Delete message" }).click();
  await answerConfirm(page, "Delete this message?", "Delete message");
  await expect(items).toHaveCount(1);
  await expect(page.getByText("1 message", { exact: false })).toBeVisible();
});

test("an inbox with its own detail view per collection", async ({ page, sql }) => {
  await receive(sql, "bug-reports", { summary: "Checkout button broken", page: "/checkout", browser: "Firefox", stack: "TypeError: x is undefined" });
  await page.goto("/admin/inbox/bug-reports");
  await page.getByRole("listitem").filter({ hasText: "Checkout button broken" }).click();
  // The app renders the stack trace as code.
  await expect(page.locator(".inbox-detail pre")).toHaveText("TypeError: x is undefined");
  await expect(page.locator(".inbox-detail")).toContainText("Firefox");
});
