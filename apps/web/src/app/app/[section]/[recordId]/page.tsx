import { notFound } from "next/navigation";
import { WorkspaceRecordScreen } from "../../workspace-workflow-pages";

const recordSections = [
  "members",
  "requests",
  "transfers",
  "events",
  "ministries",
  "communications",
  "duplicates",
  "reports",
  "attendance",
  "subscription",
  "exports",
];

export default async function WorkspaceRecordPage({
  params,
}: {
  params: Promise<{ section: string; recordId: string }>;
}) {
  const { section, recordId } = await params;
  if (!recordSections.includes(section)) notFound();

  return <WorkspaceRecordScreen section={section} recordId={recordId} />;
}
