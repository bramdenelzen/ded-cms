# Working in this repository

- Read `packages/core/AGENTS.md` before writing or changing CMS components. It is the component contract.
- Read `docs/architecture.md` before changing `packages/core`.
- `apps/example` is a client site; its `AGENTS.md` also carries Next.js version notes.
- Run `pnpm typecheck` before you finish. Start the stack with `docker compose up` and check changes in the browser at `/admin`.
- Never rename a component `name` or field key that may already be stored in a database.
