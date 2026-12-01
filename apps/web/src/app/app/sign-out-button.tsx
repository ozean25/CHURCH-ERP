"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { signInPath } from "../auth-navigation";
import { announceAuthChange } from "../session-guard";
import { accountErrorStatus, getAccountSession, signOut } from "./account-session-api";
import { ACTIVE_ORGANIZATION_KEY } from "./workspace-context";

/** Ends this session on the server, forgets the chosen organization, and returns to sign-in. */
export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");

  async function handleSignOut() {
    setState("working");
    try {
      const session = await getAccountSession(new AbortController().signal);
      await signOut(session.csrfToken);
    } catch (error) {
      // Already signed out (401) is the outcome we wanted.
      if (accountErrorStatus(error) !== 401) {
        setState("failed");
        return;
      }
    }
    window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
    announceAuthChange("signed-out");
    router.replace(signInPath(null, "signed-out"));
  }

  return (
    <>
      <button
        className={className}
        disabled={state === "working"}
        onClick={() => void handleSignOut()}
        type="button"
      >
        {state === "working" ? "Signing out…" : "Sign out"}
      </button>
      {state === "failed" ? (
        <span className="sign-out-error" role="alert">
          Sign-out failed. Check your connection and try again.
        </span>
      ) : null}
    </>
  );
}
