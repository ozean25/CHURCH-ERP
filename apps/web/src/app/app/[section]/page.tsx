import { notFound } from "next/navigation";
import { WorkspaceScreen } from "../workspace-screen";
import { workspaceSections } from "../workspace-sections";

export function generateStaticParams() {
  return workspaceSections
    .filter((section) => section.slug !== "dashboard")
    .map(({ slug }) => ({ section: slug }));
}

export default async function WorkspaceSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!workspaceSections.some((item) => item.slug === section)) {
    notFound();
  }

  return <WorkspaceScreen section={section} />;
}
