import { AdminRoot } from "@ded-cms/core/admin";
import { cms } from "@/cms";

export default async function AdminPage({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  return <AdminRoot meta={cms.adminMeta()} path={path} />;
}
