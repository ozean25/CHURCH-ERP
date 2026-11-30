import { API_BASE_URL } from "./workspace-context";

export type DashboardAttentionItem = {
  label: string;
  count: number;
  description: string;
  tone: "amber" | "blue";
};

export type DashboardSummary = {
  totalMembers: number;
  pendingRequests: number;
  activeAssignments: number;
  attentionItems: DashboardAttentionItem[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseDashboardSummary(value: unknown): DashboardSummary {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.totalMembers) ||
    !Number.isSafeInteger(value.pendingRequests) ||
    !Number.isSafeInteger(value.activeAssignments) ||
    !Array.isArray(value.attentionItems)
  ) {
    throw new Error("The dashboard response was invalid.");
  }

  return {
    totalMembers: value.totalMembers as number,
    pendingRequests: value.pendingRequests as number,
    activeAssignments: value.activeAssignments as number,
    attentionItems: value.attentionItems.map((item) => {
      if (
        !isRecord(item) ||
        typeof item.label !== "string" ||
        !Number.isSafeInteger(item.count) ||
        typeof item.description !== "string" ||
        (item.tone !== "amber" && item.tone !== "blue")
      ) {
        throw new Error("The dashboard response was invalid.");
      }

      return {
        label: item.label,
        count: item.count as number,
        description: item.description,
        tone: item.tone,
      };
    }),
  };
}

/** The caller's role does not include the organization summary (HTTP 403). */
export class DashboardAccessDeniedError extends Error {
  constructor() {
    super("The organization summary is not part of your role.");
    this.name = "DashboardAccessDeniedError";
  }
}

export async function getDashboardSummary(
  organizationId: string,
  signal: AbortSignal,
): Promise<DashboardSummary> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/dashboard/summary`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal,
    },
  );

  if (response.status === 403) {
    throw new DashboardAccessDeniedError();
  }
  if (!response.ok) {
    throw new Error(`Dashboard request failed: ${response.status}`);
  }

  return parseDashboardSummary(await response.json());
}
