import { notFound } from "next/navigation";
import { PlatformScreen } from "../platform-screen";
import { platformSections } from "../platform-sections";

export function generateStaticParams() {
  return platformSections
    .filter((section) => section.slug !== "overview")
    .map(({ slug }) => ({ section: slug }));
}

export default async function PlatformSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!platformSections.some((item) => item.slug === section)) notFound();

  return <PlatformScreen section={section} />;
}
