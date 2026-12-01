import { notFound } from "next/navigation";
import { formSections } from "../../workspace-sections";
import { WorkspaceFormScreen } from "../../workspace-workflow-pages";

export default async function WorkspaceNewPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!formSections.includes(section)) notFound();

  return <WorkspaceFormScreen section={section} />;
}
