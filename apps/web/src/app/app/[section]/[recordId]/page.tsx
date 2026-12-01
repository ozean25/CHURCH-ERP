import { notFound } from "next/navigation";
import { recordSections } from "../../workspace-sections";
import { WorkspaceRecordScreen } from "../../workspace-workflow-pages";

export default async function WorkspaceRecordPage({
  params,
}: {
  params: Promise<{ section: string; recordId: string }>;
}) {
  const { section, recordId } = await params;
  if (!recordSections.includes(section)) notFound();

  return <WorkspaceRecordScreen section={section} recordId={recordId} />;
}
