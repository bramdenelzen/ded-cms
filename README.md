# ded-cms

A Next.js native CMS where **developers ship React components** and **content marketers build pages, collections and globals** in a visual drag-and-drop editor.

- Visual page editor with a live preview of the real site, drag and drop, undo/redo and device widths
- Component gallery with rendered previews (Storybook-style examples)
- Marketer-defined collections and globals, with a field builder. Fields can only be deleted when nothing uses them.
- Header, footer and navigation built by marketers too: a site layout around every page, with nested dropdown menus (3 levels by default)
- Collection entries can get their own pages (`/blog/my-post`) with a template marketers design themselves
- Draft and publish for pages and entries, media library, SEO settings, roles (admin, editor, viewer)
- White-label admin panel driven by design tokens
- Postgres, everything runs in Docker

## Quick start (Docker)

```bash
docker compose up          # Postgres + the example site with hot reload
```

Open http://localhost:3000/admin and create the first admin account, or load demo content:

```bash
docker compose exec app pnpm seed   # admin@example.com / admin12345
```

Production-like build:

```bash
POSTGRES_PASSWORD=something-long docker compose -f docker-compose.prod.yml up --build
```

## Quick start (without Docker for the app)

```bash
docker compose up db -d
cp .env.example apps/example/.env
pnpm install
pnpm dev
pnpm seed
```

## Repository layout

| Path | What it is |
| --- | --- |
| `packages/core` | `@bramdenelzen/ded-cms`: the CMS (server API, admin panel, editor, renderer). Shared by every client. |
| `packages/core/AGENTS.md` | **How to write components.** The contract for developers and AI agents. |
| `apps/example` | An example client site: components, config and one-line route files that re-export the CMS. Copy it to start a new client. |
| `docs/architecture.md` | How the pieces fit together and why. |
| `Dockerfile`, `docker-compose*.yml` | Development and production containers. |

## A new client

1. Copy `apps/example` (or turn it into a template repo).
2. Replace the components in `src/components/cms` with the client's own, following `packages/core/AGENTS.md`.
3. Set the white-label options in `cms.config.ts`. Give the client header and footer components (see `site-header/` and `site-footer/`); marketers build the site layout with them under Pages → Site layout.
4. Deploy. New components ship with a normal deploy; content and schemas stay in the client's database.
5. To upgrade the CMS, bump `@bramdenelzen/ded-cms`. The app holds no CMS logic, only re-exports (see "Project wiring" in `packages/core/AGENTS.md`).

## Scripts

| Command | Does |
| --- | --- |
| `pnpm dev` | Example app in development mode |
| `pnpm build` / `pnpm start` | Production build (`next build && ded-cms migrate`, needs `DATABASE_URL`) and server |
| `pnpm --filter example ded-cms migration:new <name>` | New content migration file (see "Changing a component after launch" in `packages/core/AGENTS.md`) |
| `pnpm typecheck` | Type-check every package |
| `pnpm test` | Run the core test suite (needs Postgres, see below) |
| `pnpm e2e` | Browser end-to-end tests of the example app (needs Postgres) |
| `pnpm seed` | Demo content through the API (app must be running) |

## Tests

The core package has a Vitest suite in `packages/core/test`, in two projects:

- `test/unit`: pure logic and rendering (fields, config, page tree, `RenderNodes`, `RichText`, inbox kit). No database.
- `test/db`: the server against a real Postgres: migrations (core tables and content migrations, the `ded-cms` CLI), auth and sessions, collections and the field usage check, pages and routing, template bindings, inboxes, media, the HTTP API (roles, CSRF header, cookies) and the `createCms` facade.

```bash
docker compose up -d db    # Postgres on localhost:5433
pnpm test                  # both projects
pnpm --filter @bramdenelzen/ded-cms test:unit    # unit tests only, no database needed
pnpm --filter @bramdenelzen/ded-cms test:watch   # re-run on change
```

The database tests use `TEST_DATABASE_URL` (default `postgres://ded:ded@localhost:5433/ded_test`). The database is created if missing and **wiped on every run**, so its name must end in `_test`; your dev data in `ded` is never touched. ### Browser end-to-end tests

`e2e/` drives the real admin and site in Chromium with Playwright: first-run setup, login and roles, the page editor (add, edit, reorder, undo, publish, SEO, unpublish), collections and fields (including the field-in-use check), entry pages through templates, the site layout and its menu, media uploads and inboxes.

```bash
docker compose up -d db
pnpm --filter e2e exec playwright install chromium   # once
pnpm e2e
```

It builds the example app for production and starts it on port 3100 against `E2E_DATABASE_URL` (default `postgres://ded:ded@localhost:5433/ded_e2e`), which is **wiped at the start of every run** and must end in `_e2e`. Locally an app already running on port 3100 is reused (start it against the same database), and `E2E_SKIP_BUILD=1` skips the build. Failed tests keep a trace: `pnpm --filter e2e exec playwright show-trace <path>`.

GitHub Actions runs a package check (pack + `scripts/verify-pack.mjs`), type checks, both test projects and the end-to-end tests on every pull request and on every push to main (`.github/workflows/ci.yml`, called by `release.yml` on main). A failed end-to-end run uploads the Playwright report as an artifact.

## Publishing `@bramdenelzen/ded-cms`

The package is published under the npm user scope `@bramdenelzen`, so it has to be published from the npm account named `bramdenelzen`.

The package is built to JavaScript and type declarations on pack (`packages/core/scripts/build.mjs`); inside this monorepo the example app keeps using the TypeScript source directly.

### Releasing (automatic, from main)

`.github/workflows/release.yml` runs on every push to main:

1. It runs the full CI (`ci.yml`): package check, typecheck, unit and database tests, end-to-end tests.
2. It looks up whether the `version` in `packages/core/package.json` is already on npm. If it is, it stops: a push without a version bump only runs the checks (npm refuses to publish a version twice).
3. If the version is new and every check passed, it runs `pnpm publish` with npm trusted publishing (OIDC, no token) and provenance. Versions with a prerelease part (`0.8.0-beta.1`) go to the `next` dist-tag, others to `latest`.
4. It creates the git tag `vX.Y.Z` and a GitHub release with generated notes.

So a release is: bump the version in the pull request (`cd packages/core && npm version minor --no-git-tag-version`, or edit `package.json`), merge it, done. `workflow_dispatch` lets you rerun it from the Actions tab.

One-time npm setup: on npmjs.com, open the package, **Settings → Trusted publishing → GitHub Actions**, and enter owner `bramdenelzen`, repository `ded-cms`, workflow filename `release.yml`, no environment.

### Publishing by hand (fallback)

```bash
git checkout main && git pull
pnpm install
cd packages/core
npm login                  # once
pnpm publish --access public
```

Use `pnpm publish`, not `npm publish`: pnpm swaps `exports` for the `publishConfig.exports` that point at `dist/`. A `prepublishOnly` check stops `npm publish` with a message, because npm would upload exports that point at `src/` (that is what broke 0.4.0 and 0.4.1). Run `pnpm pack` first to inspect the tarball without publishing.
