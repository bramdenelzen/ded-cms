import postgres from "postgres";

/** Create the test database if needed and give every run an empty schema. */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://ded:ded@localhost:5433/ded_test");
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/_test$/.test(name)) {
    throw new Error(`Refusing to run database tests against "${name}": the name must end in "_test" because it gets wiped.`);
  }
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const root = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    const [exists] = await root`select 1 from pg_database where datname = ${name}`;
    if (!exists) await root.unsafe(`create database "${name.replace(/"/g, '""')}"`);
  } catch (e) {
    throw new Error(
      `Could not reach Postgres at ${url.host}. Start it with \`docker compose up -d db\` or set TEST_DATABASE_URL.\n${(e as Error).message}`,
    );
  } finally {
    await root.end();
  }
  const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
  await db.unsafe("drop schema public cascade; create schema public;");
  await db.end();
}
