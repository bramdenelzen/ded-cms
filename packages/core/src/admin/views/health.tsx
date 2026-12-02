"use client";

import type { AppliedMigration } from "../../server/content-migrations";
import type { ContentHealth, PageRef } from "../../server/content-health";
import { api } from "../api";
import { Link, PageHeader, formatDate, useAdmin, useLoad } from "../ui";

type HealthReport = ContentHealth & { applied: AppliedMigration[] };

function pageName(p: PageRef) {
  if (p.isLayout) return "Site layout";
  if (p.template) return `${p.template} template`;
  return p.path ?? p.title;
}

function Pages({ pages }: { pages: PageRef[] }) {
  return (
    <>
      {pages.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ", "}
          <Link to={`pages/${p.id}`}>{pageName(p)}</Link>
        </span>
      ))}
    </>
  );
}

/**
 * Admins only: content migrations that ran, ones the build skipped, and stored content the code
 * no longer knows (a component or field renamed without a migration).
 */
export function HealthView() {
  const { user } = useAdmin();
  const { data, error } = useLoad("health", () => api.get<HealthReport>("health"));
  if (user.role !== "admin") return <div className="page"><div className="notice error">Only admins can see content health.</div></div>;
  if (error || !data) return <div className="page"><div className="notice error">{error ?? "Could not load content health."}</div></div>;
  const problems = data.unknownComponents.length + data.unknownProps.length + data.unknownSlots.length + data.unknownFields.length;
  return (
    <div className="page">
      <PageHeader title="Content health" />
      <div style={{ display: "grid", gap: "var(--cms-space-6)" }}>
        {data.pendingMigrations.length > 0 && (
          <div className="notice error" role="alert">
            {data.pendingMigrations.length} migration(s) in the code have not run on this database:{" "}
            <code>{data.pendingMigrations.join(", ")}</code>. The site's build must run <code>ded-cms migrate</code>; until it does,
            content in the old shape may not show.
          </div>
        )}

        <section>
          <h2 style={{ fontSize: "var(--cms-font-size-lg)", marginBottom: "var(--cms-space-3)" }}>Stored content the code doesn't know</h2>
          {problems === 0 ? (
            <div className="notice">Every component, prop, slot and field stored in the database exists in the code.</div>
          ) : (
            <div className="card">
              <table className="table">
                <thead>
                  <tr>
                    <th>What</th>
                    <th>Where</th>
                    <th>Effect</th>
                  </tr>
                </thead>
                <tbody>
                  {data.unknownComponents.map((c) => (
                    <tr key={`c:${c.component}`}>
                      <td>
                        Component <code>{c.component}</code> ({c.instances}×)
                      </td>
                      <td><Pages pages={c.pages} /></td>
                      <td className="muted">Not shown on the site</td>
                    </tr>
                  ))}
                  {data.unknownSlots.map((s) => (
                    <tr key={`s:${s.component}.${s.slot}`}>
                      <td>
                        Slot <code>{s.component}.{s.slot}</code> ({s.instances}×)
                      </td>
                      <td><Pages pages={s.pages} /></td>
                      <td className="muted">Its components are not shown</td>
                    </tr>
                  ))}
                  {data.unknownProps.map((p) => (
                    <tr key={`p:${p.component}.${p.prop}`}>
                      <td>
                        Setting <code>{p.component}.{p.prop}</code> ({p.instances}×)
                      </td>
                      <td><Pages pages={p.pages} /></td>
                      <td className="muted">Not used</td>
                    </tr>
                  ))}
                  {data.unknownFields.map((f) => (
                    <tr key={`f:${f.collection}.${f.field}`}>
                      <td>
                        Field <code>{f.collection}.{f.field}</code>
                      </td>
                      <td>{f.entries} entries</td>
                      <td className="muted">Not used</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {problems > 0 && (
            <p className="muted" style={{ marginTop: "var(--cms-space-3)", fontSize: "var(--cms-font-size-sm)" }}>
              Usually a developer renamed or removed something without a migration. A migration can rename it back into use; leftover
              settings and fields are harmless.
            </p>
          )}
        </section>

        <section>
          <h2 style={{ fontSize: "var(--cms-font-size-lg)", marginBottom: "var(--cms-space-3)" }}>Applied migrations</h2>
          {data.applied.length === 0 ? (
            <div className="notice">No content migrations have run on this database.</div>
          ) : (
            <div className="card">
              <table className="table">
                <thead>
                  <tr>
                    <th>Migration</th>
                    <th>Applied</th>
                    <th>Changed</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.applied].reverse().map((m) => (
                    <tr key={m.id}>
                      <td>
                        <code>{m.id}</code>
                        {m.description && <div className="muted">{m.description}</div>}
                      </td>
                      <td className="muted">{formatDate(m.appliedAt)}</td>
                      <td className="muted">
                        {m.pages} page(s), {m.entries} entry(ies)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
