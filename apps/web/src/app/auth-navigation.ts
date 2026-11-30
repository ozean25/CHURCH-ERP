/** Where to go after signing in, and how to send someone to sign in. */

export const DEFAULT_SIGNED_IN_PATH = "/organizations";

/**
 * Accepts only a same-site path ("/app/members", not "//evil.example" or
 * "https://…"), so the sign-in page cannot be used as an open redirect.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  // Control characters and backslashes can be normalised by browsers into
  // another origin; refuse them outright.
  if (/[\u0000-\u001f\\]/.test(value)) return null;
  try {
    const parsed = new URL(value, "https://church-erp.invalid");
    if (parsed.origin !== "https://church-erp.invalid") return null;
    const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    // Never bounce back into the sign-in or sign-up pages.
    if (/^\/(login|register)(\/|\?|#|$)/.test(path)) return null;
    return path;
  } catch {
    return null;
  }
}

export function signInPath(next?: string | null, reason?: "signed-out"): string {
  const search = new URLSearchParams();
  const safeNext = safeNextPath(next);
  if (safeNext) search.set("next", safeNext);
  if (reason) search.set("reason", reason);
  const query = search.toString();
  return query ? `/login?${query}` : "/login";
}
