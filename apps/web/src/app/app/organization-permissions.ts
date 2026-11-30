"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "./workspace-context";

/**
 * The verified permissions of the selected organization, from
 * GET /tenants/current/context. Used only to decide which actions to offer:
 * the API enforces every permission. null while loading; an empty list on any
 * failure, so actions are hidden rather than shown (fail closed).
 */
export function useOrganizationPermissions(organizationId: string | null): string[] | null {
  const [state, setState] = useState<{ key: string; permissions: string[] } | null>(null);

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    void fetch(`${API_BASE_URL}/api/v1/tenants/current/context`, {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal: controller.signal,
    })
      .then(async (response) => {
        const value: unknown = response.ok ? await response.json() : null;
        const raw =
          typeof value === "object" && value !== null
            ? (value as { permissions?: unknown }).permissions
            : undefined;
        const permissions = Array.isArray(raw)
          ? raw.filter((permission): permission is string => typeof permission === "string")
          : [];
        if (!controller.signal.aborted) setState({ key: organizationId, permissions });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key: organizationId, permissions: [] });
      });
    return () => controller.abort();
  }, [organizationId]);

  if (!organizationId) return [];
  return state?.key === organizationId ? state.permissions : null;
}
