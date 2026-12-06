import { AdminLink, Badge, Card, Empty, Grid, Page, PageHeader, Stat, Table, formatDate, type AdminPageProps } from "@bramdenelzen/ded-cms/admin/ui";
import { cms } from "@/cms";
import { SendTestReport } from "./send-test-report";

/**
 * A custom admin page (registered in `cms.config.ts` under `admin.pages`). It is an async Server
 * Component: it reads data on the server, and core only renders it for a logged-in editor or admin.
 * `/admin/bug-overview?page=/checkout` lists the reports of one page.
 */
export default async function BugOverview({ searchParams }: AdminPageProps) {
  const only = typeof searchParams.page === "string" ? searchParams.page : null;
  const reports = await cms.find({ collection: "bug-reports", sort: { field: "publishedAt", dir: "desc" }, limit: 50 });

  const byPage = new Map<string, number>();
  for (const r of reports) {
    const page = typeof r.data.page === "string" && r.data.page ? r.data.page : "(unknown)";
    byPage.set(page, (byPage.get(page) ?? 0) + 1);
  }
  const shown = only ? reports.filter((r) => (r.data.page || "(unknown)") === only) : reports;

  return (
    <Page>
      <PageHeader
        crumbs={only ? <AdminLink to="bug-overview">Bug overview</AdminLink> : undefined}
        title={only ? `Bugs on ${only}` : "Bug overview"}
        actions={<SendTestReport />}
      />
      <Grid min={180}>
        <Stat label="Latest reports" value={reports.length} hint="Up to the last 50" />
        <Stat label="Pages affected" value={byPage.size} />
        <Stat label="Most reports" value={[...byPage.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "–"} />
      </Grid>
      <Card title="Reports" padded={false}>
        {shown.length === 0 ? (
          <Empty title="No bug reports">New reports from the site show up here and in the Bug reports inbox.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Summary</th>
                <th>Page</th>
                <th>Browser</th>
                <th>Received</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const page = String(r.data.page || "(unknown)");
                return (
                  <tr key={r.id}>
                    <td>{String(r.data.summary ?? "")}</td>
                    <td>
                      <AdminLink to={`bug-overview?page=${encodeURIComponent(page)}`}>{page}</AdminLink>{" "}
                      <Badge tone={(byPage.get(page) ?? 0) > 2 ? "danger" : "neutral"}>{byPage.get(page)}</Badge>
                    </td>
                    <td>{String(r.data.browser ?? "")}</td>
                    <td className="muted">{formatDate(r.publishedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </Page>
  );
}
