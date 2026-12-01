import { API_BASE_URL } from "./workspace-context";

/** Ministries (DEC-102 to DEC-104). The API decides what each caller sees and may do. */

export type MinistrySummary = {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
  /** null when the caller may not see the count (members). */
  participantCount: number | null;
  isLeader: boolean;
  isParticipant: boolean;
  canManage: boolean;
  canReadParticipants: boolean;
  canManageParticipants: boolean;
};

export type MinistryDetail = MinistrySummary & {
  /** Empty for callers who may not see leaders. */
  leaders: Array<{ id: string; email: string | null; assignedAt: string }>;
};

export type MinistryParticipant = {
  id: string;
  membershipId: string;
  displayName: string;
  membershipNumber: string | null;
  membershipStatus: string;
  addedAt: string;
};

export type MinistryCandidate = {
  membershipId: string;
  displayName: string;
  membershipNumber: string | null;
  membershipStatus: string;
};

export class MinistryApiError extends Error {
  constructor(readonly status: number) {
    super("The ministry request failed.");
    this.name = "MinistryApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSummary(value: unknown): MinistrySummary {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    (value.description !== null && typeof value.description !== "string") ||
    (value.participantCount !== null && !Number.isSafeInteger(value.participantCount)) ||
    typeof value.isLeader !== "boolean" ||
    typeof value.isParticipant !== "boolean" ||
    typeof value.canManage !== "boolean" ||
    typeof value.canReadParticipants !== "boolean" ||
    typeof value.canManageParticipants !== "boolean"
  ) {
    throw new Error("The ministry response was invalid.");
  }
  return value as unknown as MinistrySummary;
}

function parseDetail(value: unknown): MinistryDetail {
  const summary = parseSummary(value);
  const leaders = (value as Record<string, unknown>).leaders;
  if (!Array.isArray(leaders) || !leaders.every((leader) => isRecord(leader) && typeof leader.id === "string")) {
    throw new Error("The ministry response was invalid.");
  }
  return { ...summary, leaders: leaders as MinistryDetail["leaders"] };
}

function parseItems<T>(value: unknown, check: (item: Record<string, unknown>) => boolean): T[] {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.every((item) => isRecord(item) && check(item))) {
    throw new Error("The ministry response was invalid.");
  }
  return value.items as T[];
}

const isParticipant = (item: Record<string, unknown>) =>
  typeof item.id === "string" && typeof item.membershipId === "string" && typeof item.displayName === "string";
const isCandidate = (item: Record<string, unknown>) =>
  typeof item.membershipId === "string" && typeof item.displayName === "string";

async function request(organizationId: string, path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) {
  const headers: Record<string, string> = { "X-Organization-ID": organizationId };
  if (init.method && init.method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = await getCsrfToken();
  }
  const response = await fetch(`${API_BASE_URL}/api/v1/ministries${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  if (!response.ok) throw new MinistryApiError(response.status);
  return response.json() as Promise<unknown>;
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new MinistryApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

const at = (ministryId: string) => `/${encodeURIComponent(ministryId)}`;

export async function listMinistries(organizationId: string, includeArchived: boolean, signal: AbortSignal) {
  const value = await request(organizationId, includeArchived ? "?includeArchived=true" : "", { signal });
  if (!isRecord(value) || !Array.isArray(value.items) || typeof value.canManage !== "boolean") {
    throw new Error("The ministry response was invalid.");
  }
  return { canManage: value.canManage, items: value.items.map(parseSummary) };
}

export async function getMinistry(organizationId: string, ministryId: string, signal?: AbortSignal) {
  return parseDetail(await request(organizationId, at(ministryId), { signal }));
}

export async function createMinistry(organizationId: string, input: { name: string; description: string | null }) {
  return parseSummary(await request(organizationId, "", { method: "POST", body: input }));
}

export async function updateMinistry(organizationId: string, ministryId: string, input: { name?: string; description?: string | null }) {
  return parseDetail(await request(organizationId, at(ministryId), { method: "PATCH", body: input }));
}

export async function archiveMinistry(organizationId: string, ministryId: string) {
  return parseDetail(await request(organizationId, `${at(ministryId)}/archive`, { method: "POST", body: {} }));
}

export async function addMinistryLeader(organizationId: string, ministryId: string, email: string) {
  return parseDetail(await request(organizationId, `${at(ministryId)}/leaders`, { method: "POST", body: { email } }));
}

export async function removeMinistryLeader(organizationId: string, ministryId: string, leaderId: string) {
  return parseDetail(
    await request(organizationId, `${at(ministryId)}/leaders/${encodeURIComponent(leaderId)}/remove`, { method: "POST", body: {} }),
  );
}

export async function listMinistryParticipants(organizationId: string, ministryId: string, signal?: AbortSignal) {
  return parseItems<MinistryParticipant>(await request(organizationId, `${at(ministryId)}/participants`, { signal }), isParticipant);
}

export async function searchMinistryCandidates(organizationId: string, ministryId: string, query: string, signal: AbortSignal) {
  return parseItems<MinistryCandidate>(
    await request(organizationId, `${at(ministryId)}/candidates?q=${encodeURIComponent(query)}`, { signal }),
    isCandidate,
  );
}

export async function addMinistryParticipant(organizationId: string, ministryId: string, membershipId: string) {
  return parseItems<MinistryParticipant>(
    await request(organizationId, `${at(ministryId)}/participants`, { method: "POST", body: { membershipId } }),
    isParticipant,
  );
}

export async function removeMinistryParticipant(organizationId: string, ministryId: string, participantId: string) {
  return parseItems<MinistryParticipant>(
    await request(organizationId, `${at(ministryId)}/participants/${encodeURIComponent(participantId)}/remove`, {
      method: "POST",
      body: {},
    }),
    isParticipant,
  );
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function ministryLoadError(error: unknown): string {
  if (error instanceof MinistryApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Ministries are not available for your role.";
    if (error.status === 404) return "This ministry is not available to you.";
  }
  return "We could not load ministries. Please try again.";
}

/** Plain-language messages for a refused change; `kind` picks the 409/422 wording. */
export function ministryChangeError(error: unknown, kind: "ministry" | "leader" | "participant"): string {
  if (!(error instanceof MinistryApiError)) return "We could not save the change. Please try again.";
  switch (error.status) {
    case 400:
      return kind === "ministry" ? "Check the name (2 to 120 characters) and make sure something changed." : "Check the details and try again.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this change.";
    case 404:
      return "This ministry, leader or participant is no longer available. Refresh the page.";
    case 409:
      return kind === "ministry"
        ? "Another current ministry already uses that name, or this ministry has been archived."
        : kind === "leader"
          ? "That person already leads this ministry, or the ministry has been archived."
          : "That member already takes part, or the ministry has been archived.";
    case 422:
      return kind === "leader"
        ? "No eligible account was found for that email address. A ministry leader needs an active, verified account with a role in this organization."
        : "Only active or inactive members of this organization can take part in a ministry.";
    case 429:
      return "Too many attempts. Wait a few minutes and try again.";
    default:
      return "We could not save the change. Please try again.";
  }
}
