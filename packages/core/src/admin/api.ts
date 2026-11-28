export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: any,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`/api/cms/${path}`, {
    method,
    credentials: "same-origin",
    headers: {
      "x-ded-cms": "1",
      ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};

/* Types mirrored from the server (kept in sync by hand, they are plain JSON). */
import type { CollectionField } from "../shared/fields";
import type { PageContent } from "../shared/config";

export type Role = "admin" | "editor" | "viewer";
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}
export interface Collection {
  id: string;
  slug: string;
  name: string;
  kind: "collection" | "global";
  fields: CollectionField[];
  titleField: string | null;
  basePath: string | null;
  templatePageId: string | null;
  /** Entries are live at basePath/slug only once the template page is published. */
  templatePublished: boolean;
  entryCount: number;
}
export interface EntryRecord {
  id: string;
  slug: string | null;
  data: Record<string, unknown>;
  publishedData: Record<string, unknown> | null;
  publishedAt: string | null;
  updatedAt: string;
  status: "draft" | "published" | "changed";
}
export interface PageRecord {
  id: string;
  path: string | null;
  title: string;
  templateFor: string | null;
  templateForSlug: string | null;
  isLayout: boolean;
  draft: PageContent;
  published: PageContent | null;
  publishedAt: string | null;
  updatedAt: string;
  status: "draft" | "published" | "changed";
}
export interface MediaRecord {
  id: string;
  filename: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  url: string;
}
export interface FieldUsage {
  inUse: boolean;
  entries: number;
  pages: { id: string; title: string }[];
  isTitleField: boolean;
}
/** A code collection shown read-only in the admin (`admin: "inbox"`). */
export interface Inbox {
  slug: string;
  name: string;
  fields: CollectionField[];
  total: number;
  unread: number;
}
export interface InboxEntry {
  id: string;
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}
