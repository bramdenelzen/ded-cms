import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_DATABASE_URL } from "./env";

/** The CMS API with the admin session and the CSRF header, for arranging data quickly. */
export class Api {
  constructor(private request: APIRequestContext) {}
  async call<T = any>(method: string, path: string, data?: unknown): Promise<T> {
    const res = await this.request.fetch(`/api/cms/${path}`, { method, data, headers: { "x-ded-cms": "1" } });
    const body = await res.json().catch(() => null);
    if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${body?.error ?? ""}`);
    return body as T;
  }
  get = <T = any>(path: string) => this.call<T>("GET", path);
  post = <T = any>(path: string, data: unknown = {}) => this.call<T>("POST", path, data);
  patch = <T = any>(path: string, data: unknown) => this.call<T>("PATCH", path, data);
}

/** A short random suffix so tests don't collide on slugs and paths. */
export const uid = () => Math.random().toString(36).slice(2, 8);

let nodeN = 0;
export const node = (type: string, props: Record<string, unknown> = {}, slots?: Record<string, unknown[]>) => ({
  id: `e2e${++nodeN}${uid()}`,
  type,
  props,
  ...(slots ? { slots } : {}),
});

/** The editor canvas (the page preview iframe). */
export const canvas = (page: Page) => page.frameLocator('iframe[title="Page preview"]');

export const test = base.extend<{ api: Api; sql: postgres.Sql }>({
  api: async ({ request }, use) => {
    await use(new Api(request));
  },
  sql: async ({}, use) => {
    const db = postgres(E2E_DATABASE_URL, { max: 1, onnotice: () => {} });
    await use(db);
    await db.end();
  },
});

export { expect };
