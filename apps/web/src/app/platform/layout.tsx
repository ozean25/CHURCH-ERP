import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReactNode } from "react";
import "./platform.css";
import { PlatformShell } from "./platform-shell";

export const metadata: Metadata = {
  title: "Platform operations preview",
  robots: { index: false, follow: false },
};

export default function PlatformLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <Suspense fallback={<div aria-busy="true" className="platform-frame" />}>
      <PlatformShell>{children}</PlatformShell>
    </Suspense>
  );
}
