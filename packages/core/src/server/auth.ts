import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { sql } from "./db";

export type Role = "admin" | "editor" | "viewer";
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export const SESSION_COOKIE = "ded_session";
const SESSION_DAYS = 30;

export async function countUsers(): Promise<number> {
  const [r] = await sql()<{ n: number }[]>`select count(*)::int as n from cms_users`;
  return r.n;
}

export async function createUser(input: { email: string; name?: string; password: string; role: Role }): Promise<User> {
  if (input.password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const hash = await bcrypt.hash(input.password, 12);
  try {
    const [u] = await sql()<User[]>`
      insert into cms_users (email, name, password_hash, role)
      values (${input.email.trim().toLowerCase()}, ${input.name ?? ""}, ${hash}, ${input.role})
      returning id, email, name, role`;
    return u;
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, "A user with this email already exists");
    throw e;
  }
}

let dummyHash: string | undefined;

export async function verifyLogin(email: string, password: string): Promise<User | null> {
  const [row] = await sql()<(User & { password_hash: string })[]>`
    select id, email, name, role, password_hash from cms_users where email = ${email.trim().toLowerCase()}`;
  if (!row) {
    // Spend comparable time so response timing does not reveal which emails exist.
    dummyHash ??= await bcrypt.hash("timing-equalizer", 12);
    await bcrypt.compare(password, dummyHash);
    return null;
  }
  if (!(await bcrypt.compare(password, row.password_hash))) return null;
  const { password_hash: _, ...user } = row;
  return user;
}

export async function createSession(userId: string): Promise<{ id: string; expires: Date }> {
  const id = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await sql()`insert into cms_sessions (id, user_id, expires_at) values (${id}, ${userId}, ${expires})`;
  return { id, expires };
}

export async function deleteSession(id: string) {
  await sql()`delete from cms_sessions where id = ${id}`;
}

export async function userForSession(id: string | undefined | null): Promise<User | null> {
  if (!id) return null;
  const [u] = await sql()<User[]>`
    select u.id, u.email, u.name, u.role from cms_sessions s
    join cms_users u on u.id = s.user_id
    where s.id = ${id} and s.expires_at > now()`;
  return u ?? null;
}

export async function listUsers(): Promise<User[]> {
  return sql()<User[]>`select id, email, name, role from cms_users order by created_at`;
}

const UUID_RE = /^[0-9a-f-]{36}$/i;

export async function updateUser(id: string, patch: { name?: string; role?: Role; password?: string }): Promise<User> {
  if (!UUID_RE.test(id)) throw new HttpError(404, "User not found");
  const db = sql();
  if (patch.role && patch.role !== "admin") await assertNotLastAdmin(id);
  if (patch.password !== undefined) {
    if (patch.password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
    const hash = await bcrypt.hash(patch.password, 12);
    await db`update cms_users set password_hash = ${hash} where id = ${id}`;
    await db`delete from cms_sessions where user_id = ${id}`;
  }
  if (patch.name !== undefined) await db`update cms_users set name = ${patch.name} where id = ${id}`;
  if (patch.role !== undefined) await db`update cms_users set role = ${patch.role} where id = ${id}`;
  const [u] = await db<User[]>`select id, email, name, role from cms_users where id = ${id}`;
  if (!u) throw new HttpError(404, "User not found");
  return u;
}

export async function deleteUser(id: string) {
  if (!UUID_RE.test(id)) throw new HttpError(404, "User not found");
  await assertNotLastAdmin(id);
  await sql()`delete from cms_users where id = ${id}`;
}

async function assertNotLastAdmin(id: string) {
  const [r] = await sql()<{ n: number; is_admin: boolean }[]>`
    select count(*) filter (where role = 'admin')::int as n,
           bool_or(id = ${id} and role = 'admin') as is_admin
    from cms_users`;
  if (r.is_admin && r.n <= 1) throw new HttpError(400, "There must be at least one admin");
}

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };
export function can(user: User | null, role: Role): boolean {
  return !!user && RANK[user.role] >= RANK[role];
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
