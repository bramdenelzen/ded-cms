import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { matchAdminPage, roleAllows, validateAdminPages, type AdminPageDefinition } from "../../src/shared/admin-pages";
import { defineConfig, toAdminMeta } from "../../src/shared/config";
import * as kit from "../../src/admin/kit";
import { Badge, Card, Notice, Page, Stat, Table } from "../../src/admin/primitives";

const load = async () => ({ default: () => null });
const page = (path: string, extra: Partial<AdminPageDefinition> = {}): AdminPageDefinition => ({ path, label: path, load, ...extra });

describe("validateAdminPages", () => {
  it("accepts lowercase paths with nested segments", () => {
    expect(() => validateAdminPages([page("orders"), page("shop/orders-2"), page("shop")])).not.toThrow();
    expect(() => validateAdminPages(undefined)).not.toThrow();
  });

  it.each(["Orders", "/orders", "orders/", "or ders", "", "a//b", "-x", "orders?x"])("rejects the path %j", (path) => {
    expect(() => validateAdminPages([page(path)])).toThrow(/path must be/);
  });

  it.each(["pages", "collections/x", "inbox", "media", "users", "health", "account"])("rejects the built-in section %j", (path) => {
    expect(() => validateAdminPages([page(path)])).toThrow(/built-in admin section/);
  });

  it("rejects duplicates, a missing label, an unknown role and a missing loader", () => {
    expect(() => validateAdminPages([page("a"), page("a")])).toThrow(/listed twice/);
    expect(() => validateAdminPages([page("a", { label: "" })])).toThrow(/label is required/);
    expect(() => validateAdminPages([page("a", { role: "owner" as never })])).toThrow(/role must be/);
    expect(() => validateAdminPages([page("a", { load: undefined as never })])).toThrow(/load must be a function/);
  });

  it("runs from defineConfig", () => {
    expect(() => defineConfig({ components: [], admin: { pages: [page("media")] } })).toThrow(/built-in admin section/);
  });
});

describe("matchAdminPage", () => {
  const pages = [page("shop"), page("shop/orders"), page("reports")];

  it("matches a page and passes the segments below it", () => {
    expect(matchAdminPage(pages, ["reports"])).toEqual({ page: pages[2], rest: [] });
    expect(matchAdminPage(pages, ["reports", "2026", "q4"])).toEqual({ page: pages[2], rest: ["2026", "q4"] });
  });

  it("prefers the longest path, whatever the order", () => {
    expect(matchAdminPage(pages, ["shop", "orders", "7"])?.page.path).toBe("shop/orders");
    expect(matchAdminPage([...pages].reverse(), ["shop", "orders"])?.page.path).toBe("shop/orders");
    expect(matchAdminPage(pages, ["shop", "products"])).toEqual({ page: pages[0], rest: ["products"] });
  });

  it("matches whole segments only, and nothing for built-in or unknown URLs", () => {
    expect(matchAdminPage(pages, ["shopping"])).toBeNull();
    expect(matchAdminPage(pages, [])).toBeNull();
    expect(matchAdminPage(pages, ["media"])).toBeNull();
    expect(matchAdminPage(undefined, ["shop"])).toBeNull();
  });
});

describe("roleAllows", () => {
  it("ranks viewer < editor < admin, and defaults to admin", () => {
    expect(roleAllows("viewer", "viewer")).toBe(true);
    expect(roleAllows("viewer", "editor")).toBe(false);
    expect(roleAllows("editor", "editor")).toBe(true);
    expect(roleAllows("admin", "editor")).toBe(true);
    expect(roleAllows("editor")).toBe(false);
    expect(roleAllows("admin")).toBe(true);
  });
});

describe("toAdminMeta", () => {
  it("sends the pages to the browser without their loaders", () => {
    const meta = toAdminMeta({ components: [], admin: { pages: [page("orders", { group: "Shop", role: "editor" })] } });
    expect(meta.admin.pages).toEqual([{ path: "orders", label: "orders", group: "Shop", role: "editor" }]);
    expect(toAdminMeta({ components: [] }).admin.pages).toEqual([]);
  });
});

describe("admin UI kit", () => {
  // The public API of "@bramdenelzen/ded-cms/admin/ui". Changing this list is a change to the
  // package's public API: do it on purpose, document it in AGENTS.md and bump the version.
  it("exports exactly the documented parts", () => {
    expect(Object.keys(kit).sort()).toEqual([
      "AdminLink",
      "Badge",
      "Button",
      "Card",
      "Dialog",
      "Empty",
      "FormField",
      "Grid",
      "Input",
      "Loading",
      "Notice",
      "Page",
      "PageHeader",
      "Row",
      "Select",
      "Stack",
      "Stat",
      "Switch",
      "Table",
      "Textarea",
      "formatDate",
      "useAdmin",
    ]);
  });

  it("renders markup-only parts without the admin around them (Server Components)", () => {
    const out = renderToStaticMarkup(
      <Page wide>
        <Card title="Orders" padded={false}>
          <Table>
            <tbody>
              <tr>
                <td>1</td>
              </tr>
            </tbody>
          </Table>
        </Card>
        <Stat label="Open" value={3} />
        <Badge tone="success">Paid</Badge>
        <Badge>Note</Badge>
        <Notice tone="danger">Failed</Notice>
        <Notice tone="warning">Careful</Notice>
      </Page>,
    );
    expect(out).toContain('<div class="page" data-wide="true">');
    expect(out).toContain('<section class="card"><div class="card-header"><h2>Orders</h2></div><table class="table">');
    expect(out).toContain('<span class="kit-stat-value">3</span>');
    expect(out).toContain('<span class="badge tone-success">Paid</span>');
    expect(out).toContain('<span class="badge plain">Note</span>');
    expect(out).toContain('<div class="notice error" role="alert">Failed</div>');
    expect(out).toContain('<div class="notice tone-warning">Careful</div>');
  });
});
