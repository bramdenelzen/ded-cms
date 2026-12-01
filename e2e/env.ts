import { tmpdir } from "node:os";
import path from "node:path";

export const PORT = Number(process.env.E2E_PORT ?? 3100);
export const BASE_URL = `http://localhost:${PORT}`;
export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://ded:ded@localhost:5433/ded_e2e";
export const MEDIA_DIR = process.env.E2E_MEDIA_DIR ?? path.join(tmpdir(), "ded-cms-e2e-uploads");
export const ADMIN = { name: "Admin", email: "admin@example.com", password: "admin12345" };
