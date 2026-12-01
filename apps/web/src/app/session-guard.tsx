"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DEFAULT_SIGNED_IN_PATH, signInPath } from "./auth-navigation";

/**
 * Keeps pages in step with the sign-in state. The session cookie belongs to
 * the API (path /api/v1), so the web server cannot read it: every check asks
 * the API from the browser. These redirects are a usability aid; the API
 * still refuses every protected request without a valid session.
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const AUTH_CHANNEL = "church-erp-auth";
const ACTIVE_ORGANIZATION_KEY = "church-erp.activeOrganizationId";

type AuthEvent = "signed-in" | "signed-out";

/** Identifies this tab, so it ignores its own announcements. */
const TAB_ID = Math.random().toString(36).slice(2);

/** Tells this browser's other tabs that the sign-in state changed. */
export function announceAuthChange(event: AuthEvent): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(AUTH_CHANNEL);
  channel.postMessage({ event, tab: TAB_ID });
  channel.close();
}

function onAuthChange(listener: (event: AuthEvent) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(AUTH_CHANNEL);
  channel.onmessage = (message: MessageEvent) => {
    const data = message.data as { event?: unknown; tab?: unknown } | null;
    if (!data || data.tab === TAB_ID) return;
    if (data.event === "signed-in" || data.event === "signed-out") listener(data.event);
  };
  return () => channel.close();
}

async function hasActiveSession(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
      credentials: "include",
      cache: "no-store",
      signal,
    });
    return response.ok;
  } catch {
    // Unknown (offline, API down): stay on the page.
    return false;
  }
}

/**
 * For pages meant for signed-out visitors (home, sign-up, password reset
 * request): someone already signed in is sent to their workspace, now or
 * when they sign in from another tab. Renders nothing.
 */
export function RedirectWhenSignedIn({ to = DEFAULT_SIGNED_IN_PATH }: { to?: string }) {
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    const check = () =>
      void hasActiveSession(controller.signal).then((signedIn) => {
        if (signedIn && !controller.signal.aborted) router.replace(to);
      });
    check();
    const stopListening = onAuthChange((event) => {
      if (event === "signed-in") check();
    });
    return () => {
      controller.abort();
      stopListening();
    };
  }, [router, to]);

  return null;
}

/**
 * For signed-in pages: when this browser signs out in another tab, go to the
 * sign-in page; when the browser restores this page from its back/forward
 * cache (for example Back after signing out), reload it so the page checks
 * the session again instead of showing what it held before.
 */
export function useSignedOutElsewhere(): void {
  const router = useRouter();

  useEffect(() => {
    const stopListening = onAuthChange((event) => {
      if (event !== "signed-out") return;
      window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
      router.replace(
        signInPath(`${window.location.pathname}${window.location.search}`, "signed-out"),
      );
    });
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      stopListening();
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [router]);
}
