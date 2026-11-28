# @bramdenelzen/ded-cms

A Next.js native CMS where developers ship React components and content marketers build pages, the site layout, collections and globals in a visual editor. Data lives in Postgres.

```bash
npm install @bramdenelzen/ded-cms
```

Requires Next.js 15 or newer, React 19 and a Postgres database (`DATABASE_URL`).

Setup takes a handful of one-line files in your app. See **Project wiring** in [AGENTS.md](./AGENTS.md), which is also the contract for writing components. A complete example app lives in the [ded-cms repository](https://github.com/bramdenelzen/ded-cms/tree/main/apps/example).

Upgrading is a version bump: all CMS logic lives in this package.
