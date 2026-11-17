"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(
      "Workspace route failed to render.",
      error.digest ?? "No error reference available.",
    );
  }, [error]);

  return (
    <main
      aria-labelledby="workspace-error-title"
      className="workspace-content workspace-error-state"
    >
      <p className="workspace-eyebrow">WORKSPACE ERROR</p>
      <h1 id="workspace-error-title">This page could not be displayed</h1>
      <p role="alert">
        Try again, or return to the workspace overview. No preview data has been
        changed.
      </p>
      <div><button className="workspace-primary-button" onClick={() => reset()} type="button">Try again</button><Link href="/app">Back to overview</Link></div>
    </main>
  );
}
