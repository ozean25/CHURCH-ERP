import { notFound } from "next/navigation";
import { WorkspaceFormScreen } from "../../workspace-workflow-pages";

const formSections = [
  "members",
  "requests",
  "transfers",
  "attendance",
  "events",
  "ministries",
  "communications",
  "organization-setup",
  "assignments",
  "subscription",
  "reports",
  "exports",
];

export default async function WorkspaceNewPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!formSections.includes(section)) notFound();

  return <WorkspaceFormScreen section={section} />;
}
