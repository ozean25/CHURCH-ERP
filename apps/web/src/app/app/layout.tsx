import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { WorkspaceShell } from "./workspace-shell";
import "./workspace.css";

export const metadata: Metadata = {
  title: "Workspace preview",
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <Suspense fallback={<div aria-busy="true" className="workspace-frame" />}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Suspense>
  );
}
