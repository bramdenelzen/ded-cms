import { describe, expect, it } from "vitest";
import {
  can,
  countUsers,
  createSession,
  createUser,
  deleteSession,
  deleteUser,
  HttpError,
  listUsers,
  updateUser,
  userForSession,
  verifyLogin,
  type User,
} from "../../src/server/auth";
import { sql } from "../../src/server/db";
import { insertUser } from "../helpers/fixtures";

describe("users", () => {
  it("createUser stores a bcrypt hash and a normalized email", async () => {
    const u = await createUser({ email: "  Ann@Example.COM ", name: "Ann", password: "longenough", role: "editor" });
    expect(u).toEqual({ id: expect.any(String), email: "ann@example.com", name: "Ann", role: "editor" });
    const [row] = await sql()`select password_hash from cms_users where id = ${u.id}`;
    expect(row.password_hash).toMatch(/^\$2[aby]\$12\$/);
    expect(row.password_hash).not.toContain("longenough");
    expect(await countUsers()).toBe(1);
  });

  it("rejects short passwords and duplicate emails", async () => {
    await expect(createUser({ email: "a@b.c", password: "short", role: "admin" })).rejects.toMatchObject({ status: 400 });
    await insertUser("a@b.c", "admin");
    await expect(createUser({ email: "A@B.C", password: "longenough", role: "admin" })).rejects.toMatchObject({
      status: 409,
      message: "A user with this email already exists",
    });
  });

  it("verifyLogin checks the password and ignores email case", async () => {
    await insertUser("ann@example.com", "viewer", "correct-horse");
    expect(await verifyLogin("ANN@example.com ", "correct-horse")).toMatchObject({ email: "ann@example.com", role: "viewer" });
    expect(await verifyLogin("ann@example.com", "wrong")).toBeNull();
    expect(await verifyLogin("nobody@example.com", "correct-horse")).toBeNull();
  });

  it("verifyLogin never returns the password hash", async () => {
    await insertUser("ann@example.com", "viewer", "correct-horse");
    const u = await verifyLogin("ann@example.com", "correct-horse");
    expect(u).not.toHaveProperty("password_hash");
  });

  it("listUsers returns users in creation order without hashes", async () => {
    await insertUser("a@x.y", "admin");
    await insertUser("b@x.y", "viewer");
    const users = await listUsers();
    expect(users.map((u) => u.email)).toEqual(["a@x.y", "b@x.y"]);
    expect(Object.keys(users[0]).sort()).toEqual(["email", "id", "name", "role"]);
  });

  it("updateUser changes name and role", async () => {
    await insertUser("admin@x.y", "admin");
    const u = await insertUser("ed@x.y", "editor");
    expect(await updateUser(u.id, { name: "Ed", role: "viewer" })).toMatchObject({ name: "Ed", role: "viewer" });
  });

  it("changing a password logs out every session of that user", async () => {
    const u = await insertUser("ed@x.y", "editor", "old-password");
    const s = await createSession(u.id);
    await expect(updateUser(u.id, { password: "short" })).rejects.toMatchObject({ status: 400 });
    expect(await userForSession(s.id)).not.toBeNull();
    await updateUser(u.id, { password: "new-password" });
    expect(await userForSession(s.id)).toBeNull();
    expect(await verifyLogin("ed@x.y", "new-password")).not.toBeNull();
    expect(await verifyLogin("ed@x.y", "old-password")).toBeNull();
  });

  it("updateUser on an unknown id is a 404", async () => {
    await expect(updateUser("00000000-0000-0000-0000-000000000000", { name: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("keeps at least one admin", async () => {
    const admin = await insertUser("admin@x.y", "admin");
    await expect(updateUser(admin.id, { role: "editor" })).rejects.toMatchObject({ status: 400, message: "There must be at least one admin" });
    await expect(deleteUser(admin.id)).rejects.toMatchObject({ status: 400 });
    const second = await insertUser("admin2@x.y", "admin");
    await updateUser(admin.id, { role: "editor" });
    await expect(deleteUser(second.id)).rejects.toMatchObject({ status: 400 });
  });

  it("deleting a non-admin works and removes their sessions", async () => {
    await insertUser("admin@x.y", "admin");
    const v = await insertUser("v@x.y", "viewer");
    const s = await createSession(v.id);
    await deleteUser(v.id);
    expect(await countUsers()).toBe(1);
    expect(await userForSession(s.id)).toBeNull();
  });
});

describe("sessions", () => {
  it("creates long random ids that expire in 30 days", async () => {
    const u = await insertUser("a@x.y", "viewer");
    const a = await createSession(u.id);
    const b = await createSession(u.id);
    expect(a.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.id).not.toBe(b.id);
    const days = (a.expires.getTime() - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it("finds the user for a valid session only", async () => {
    const u = await insertUser("a@x.y", "editor");
    const s = await createSession(u.id);
    expect(await userForSession(s.id)).toEqual({ id: u.id, email: "a@x.y", name: "a", role: "editor" });
    expect(await userForSession("nope")).toBeNull();
    expect(await userForSession(undefined)).toBeNull();
    expect(await userForSession(null)).toBeNull();
    expect(await userForSession("")).toBeNull();
  });

  it("ignores expired sessions", async () => {
    const u = await insertUser("a@x.y", "editor");
    const s = await createSession(u.id);
    await sql()`update cms_sessions set expires_at = now() - interval '1 second' where id = ${s.id}`;
    expect(await userForSession(s.id)).toBeNull();
  });

  it("deleteSession logs out", async () => {
    const u = await insertUser("a@x.y", "editor");
    const s = await createSession(u.id);
    await deleteSession(s.id);
    expect(await userForSession(s.id)).toBeNull();
  });
});

describe("can", () => {
  const user = (role: User["role"]): User => ({ id: "1", email: "", name: "", role });
  it("ranks viewer < editor < admin", () => {
    expect(can(null, "viewer")).toBe(false);
    expect(can(user("viewer"), "viewer")).toBe(true);
    expect(can(user("viewer"), "editor")).toBe(false);
    expect(can(user("editor"), "editor")).toBe(true);
    expect(can(user("editor"), "admin")).toBe(false);
    expect(can(user("admin"), "admin")).toBe(true);
    expect(can(user("admin"), "viewer")).toBe(true);
  });
});

describe("HttpError", () => {
  it("carries status and details", () => {
    const e = new HttpError(409, "Busy", { a: 1 });
    expect(e).toBeInstanceOf(Error);
    expect([e.status, e.message, e.details]).toEqual([409, "Busy", { a: 1 }]);
  });
});
