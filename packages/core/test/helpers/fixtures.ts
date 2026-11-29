import bcrypt from "bcryptjs";
import type { Role, User } from "../../src/server/auth";
import { createSession } from "../../src/server/auth";
import { sql } from "../../src/server/db";
import type { Node, PageContent } from "../../src/shared/config";

/** A cheap bcrypt hash (cost 4) so tests don't spend 250 ms per user. Login still verifies it. */
export async function insertUser(email: string, role: Role, password = "password123"): Promise<User> {
  const hash = await bcrypt.hash(password, 4);
  const [u] = await sql()<User[]>`
    insert into cms_users (email, name, password_hash, role) values (${email}, ${email.split("@")[0]}, ${hash}, ${role})
    returning id, email, name, role`;
  return u;
}

/** A user plus a session cookie header for handler tests. */
export async function login(role: Role, email = `${role}@example.com`) {
  const user = await insertUser(email, role);
  const s = await createSession(user.id);
  return { user, cookie: `ded_session=${s.id}` };
}

export function content(nodes: Node[], seo: PageContent["seo"] = {}): PageContent {
  return { nodes, seo };
}

let n = 0;
export function node(type: string, props: Record<string, unknown> = {}, slots?: Record<string, Node[]>): Node {
  return { id: `n${++n}`, type, props, ...(slots ? { slots } : {}) };
}
