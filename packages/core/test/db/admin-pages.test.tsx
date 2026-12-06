import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({ get: (k: string) => (cookieJar.has(k) ? { name: k, value: cookieJar.get(k)! } : undefined) }),
}));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/admin",
  useRouter: () => ({ push() {}, refresh() {} }),
}));

import { createCms } from "../../src/server";
import { SESSION_COOKIE, createSession, createUser, type Role } from "../../src/server/auth";
import type { AdminPageProps } from "../../src/shared/admin-pages";

const rendered = vi.fn();
const loaded = vi.fn();

async function Orders({ user, path, searchParams }: AdminPageProps) {
  rendered({ user: user.email, path, searchParams });
  return <p>{`Secret orders for ${user.email}`}</p>;
}

const cms = createCms({
  components: [],
  admin: {
    pages: [
      {
        path: "orders",
        label: "Orders",
        role: "editor",
        load: async () => {
          loaded();
          return { default: Orders };
        },
      },
      { path: "tools", label: "Tools", load: async () => ({ default: () => <p>Admin tools</p> }) },
    ],
  },
});

const g = globalThis as { __dedSynced?: unknown };
beforeEach(() => {
  g.__dedSynced = undefined;
  cookieJar.clear();
  rendered.mockClear();
  loaded.mockClear();
});

async function logIn(role: Role) {
  const user = await createUser({ email: `${role}@example.com`, password: "longenough", role });
  cookieJar.set(SESSION_COOKIE, (await createSession(user.id)).id);
  return user;
}

/**
 * What the server sends for an admin URL. A custom page arrives as the children of the (client) admin
 * root; outside the browser the root only shows "Loading…", so render those children on their own.
 */
async function admin(path: string[], search: Record<string, string> = {}) {
  const el = (await cms.AdminPage({ params: Promise.resolve({ path }), searchParams: Promise.resolve(search) })) as {
    props: { children?: React.ReactNode };
  };
  if (el.props.children === undefined) return "";
  // The page may be an async Server Component, so render with a renderer that waits for it.
  const { prelude } = await prerender(<>{el.props.children}</>);
  return new Response(prelude).text();
}

describe("custom admin pages", () => {
  it("never loads or renders the page without a session", async () => {
    const out = await admin(["orders"]);
    expect(out).not.toContain("Secret");
    expect(out).toContain("Your session has ended");
    expect(loaded).not.toHaveBeenCalled();
    expect(rendered).not.toHaveBeenCalled();
  });

  it("ignores an unknown or expired session cookie", async () => {
    cookieJar.set(SESSION_COOKIE, "not-a-session");
    expect(await admin(["orders"])).not.toContain("Secret");
    expect(loaded).not.toHaveBeenCalled();
  });

  it("refuses a role below the page's role, and defaults to admin only", async () => {
    await logIn("viewer");
    expect(await admin(["orders"])).not.toContain("Secret");
    expect(loaded).not.toHaveBeenCalled();

    cookieJar.clear();
    await logIn("editor");
    const tools = await admin(["tools"]);
    expect(tools).not.toContain("Admin tools");
    expect(tools).toContain("You don&#x27;t have access to this page");
  });

  it("renders the page for an allowed role, with the user, the rest of the path and the query", async () => {
    await logIn("editor");
    const out = await admin(["orders", "42"], { tab: "open" });
    expect(out).toContain("Secret orders for editor@example.com");
    expect(rendered).toHaveBeenCalledWith({ user: "editor@example.com", path: ["42"], searchParams: { tab: "open" } });
  });

  it("leaves built-in admin URLs to the admin", async () => {
    await logIn("admin");
    expect(await admin(["media"])).toBe("");
    expect(loaded).not.toHaveBeenCalled();
  });
});

describe("requireUser", () => {
  it("throws 401 without a session and 403 for a low role", async () => {
    await expect(cms.requireUser("viewer")).rejects.toMatchObject({ status: 401 });
    await logIn("viewer");
    await expect(cms.requireUser("editor")).rejects.toMatchObject({ status: 403 });
  });

  it("returns the user with enough rights", async () => {
    await logIn("editor");
    await expect(cms.requireUser("editor")).resolves.toMatchObject({ email: "editor@example.com", role: "editor" });
    expect(await cms.getUser()).toMatchObject({ role: "editor" });
  });
});
