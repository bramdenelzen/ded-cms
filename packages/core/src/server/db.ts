import postgres from "postgres";

type Sql = postgres.Sql<{}>;

const g = globalThis as unknown as { __dedSql?: Sql; __dedMigrated?: Promise<void> };

/**
 * One shared connection pool per process (survives Next.js hot reloads). On serverless hosts use the
 * database's pooled connection string (for Neon: the `-pooler` host); idle connections close after
 * 20 seconds so suspended instances don't hold them.
 */
export function sql(): Sql {
  if (!g.__dedSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("ded-cms: DATABASE_URL is not set");
    g.__dedSql = postgres(url, { max: 10, idle_timeout: 20, onnotice: () => {} });
  }
  return g.__dedSql;
}

const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: "initial schema",
    sql: /* sql */ `
      create table cms_users (
        id uuid primary key default gen_random_uuid(),
        email text not null unique,
        name text not null default '',
        password_hash text not null,
        role text not null check (role in ('admin', 'editor', 'viewer')),
        created_at timestamptz not null default now()
      );
      create table cms_sessions (
        id text primary key,
        user_id uuid not null references cms_users(id) on delete cascade,
        expires_at timestamptz not null
      );
      create table cms_collections (
        id uuid primary key default gen_random_uuid(),
        slug text not null unique,
        name text not null,
        kind text not null default 'collection' check (kind in ('collection', 'global')),
        source text not null default 'admin' check (source in ('admin', 'code')),
        fields jsonb not null default '[]',
        title_field text,
        base_path text unique,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create table cms_entries (
        id uuid primary key default gen_random_uuid(),
        collection_id uuid not null references cms_collections(id) on delete cascade,
        slug text,
        data jsonb not null default '{}',
        published_data jsonb,
        published_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (collection_id, slug)
      );
      create index cms_entries_collection_idx on cms_entries (collection_id, created_at desc);
      create table cms_pages (
        id uuid primary key default gen_random_uuid(),
        path text unique,
        title text not null,
        template_for uuid unique references cms_collections(id) on delete cascade,
        draft jsonb not null,
        published jsonb,
        published_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        check ((path is null) <> (template_for is null))
      );
      create table cms_media (
        id uuid primary key default gen_random_uuid(),
        filename text not null,
        mime text not null,
        size integer not null,
        width integer,
        height integer,
        alt text not null default '',
        created_at timestamptz not null default now()
      );
    `,
  },
  {
    id: 2,
    name: "site layout page",
    sql: `
      alter table cms_pages add column is_layout boolean not null default false;
      alter table cms_pages drop constraint if exists cms_pages_check;
      alter table cms_pages add constraint cms_pages_kind_check
        check ((path is not null)::int + (template_for is not null)::int + is_layout::int = 1);
      create unique index cms_pages_one_layout on cms_pages (is_layout) where is_layout;
    `,
  },
  {
    id: 3,
    name: "inbox for code collections",
    sql: `
      alter table cms_collections add column admin_view text not null default 'hidden'
        check (admin_view in ('hidden', 'inbox'));
      alter table cms_entries add column read_at timestamptz;
    `,
  },
  {
    id: 4,
    name: "media file versions",
    // Bumped when a file is replaced, so its URL changes and no cache serves the old file.
    sql: `alter table cms_media add column version integer not null default 1;`,
  },
  {
    id: 5,
    name: "media storage keys",
    // Where the file is stored (null: on local disk, named by id) and, for Vercel Blob, its public URL.
    sql: `alter table cms_media add column storage_key text, add column file_url text;`,
  },
];

/** Runs pending migrations once per process. Safe with several app instances (advisory lock). */
export function ensureMigrated(): Promise<void> {
  g.__dedMigrated ??= (async () => {
    const db = sql();
    await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(727274)`;
      await tx`create table if not exists cms_migrations (id integer primary key, name text not null, applied_at timestamptz not null default now())`;
      const done = new Set((await tx<{ id: number }[]>`select id from cms_migrations`).map((r) => r.id));
      for (const m of MIGRATIONS) {
        if (done.has(m.id)) continue;
        await tx.unsafe(m.sql);
        await tx`insert into cms_migrations (id, name) values (${m.id}, ${m.name})`;
      }
    });
  })().catch((err) => {
    g.__dedMigrated = undefined;
    throw err;
  });
  return g.__dedMigrated;
}
