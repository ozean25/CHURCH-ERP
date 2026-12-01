import { isMemberStatus, type MemberStatus } from "./members-api";
import { API_BASE_URL } from "./workspace-context";

/** Duplicate review (DEC-120 to DEC-123). */

export type DuplicateReviewStatus = "OPEN" | "MERGE_PROPOSED" | "MERGED" | "NOT_DUPLICATE" | "CLOSED";

export type DuplicateRecord = {
  membershipId: string;
  displayName: string;
  givenName: string;
  middleName: string | null;
  familyName: string | null;
  status: MemberStatus;
  membershipNumber: string | null;
  joinedAt: string | null;
  addedAt: string;
  selfService: boolean;
};

export type DuplicateRecordFacts = DuplicateRecord & {
  hasSignInAccount: boolean;
  transferInProgress: boolean;
  /** Secretaries only; null for other readers. */
  attendanceMarks: number | null;
  ministryPlaces: number | null;
  /** Why this record could not be the one kept, if it could not. */
  keepProblem: string | null;
};

export type DuplicateReviewSummary = {
  id: string;
  status: DuplicateReviewStatus;
  source: "ENTRY" | "REQUEST" | "SCAN";
  flaggedAt: string;
  records: DuplicateRecord[];
  keepMembershipId: string | null;
  proposedByYou: boolean;
  proposedAt: string | null;
  decidedAt: string | null;
};

export type DuplicateReview = Omit<DuplicateReviewSummary, "records"> & {
  records: DuplicateRecordFacts[];
  proposalReason: string | null;
  decisionReason: string | null;
  decidedByYou: boolean;
  closedAt: string | null;
  can: { decide: boolean; approve: boolean; decline: boolean };
};

export type MergeResult = {
  keptMembershipId: string;
  mergedMembershipId: string;
  attendanceMarks: number;
  ministryPlaces: number;
  membershipNumber: boolean;
  signInLink: boolean;
};

export class DuplicateApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string | null = null,
  ) {
    super("The duplicate review request failed.");
    this.name = "DuplicateApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRecord(value: unknown): DuplicateRecord {
  if (
    !isRecord(value) ||
    typeof value.membershipId !== "string" ||
    typeof value.displayName !== "string" ||
    !isMemberStatus(value.status) ||
    typeof value.selfService !== "boolean"
  ) {
    throw new Error("The duplicate review response was invalid.");
  }
  return value as unknown as DuplicateRecord;
}

function parseSummary(value: unknown): DuplicateReviewSummary {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.status !== "string" || !Array.isArray(value.records)) {
    throw new Error("The duplicate review response was invalid.");
  }
  value.records.forEach(parseRecord);
  return value as unknown as DuplicateReviewSummary;
}

function parseReview(value: unknown): DuplicateReview {
  const review = parseSummary(value) as unknown as DuplicateReview;
  if (!isRecord(review.can) || review.records.length !== 2) throw new Error("The duplicate review response was invalid.");
  return review;
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new DuplicateApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function request(organizationId: string, path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) {
  const headers: Record<string, string> = { "X-Organization-ID": organizationId };
  if (init.method && init.method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = await getCsrfToken();
  }
  const response = await fetch(`${API_BASE_URL}/api/v1/duplicate-reviews${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  if (!response.ok) {
    // The API explains merge refusals (422) in plain words; keep that text.
    let detail: string | null = null;
    if (response.status === 422) {
      const body: unknown = await response.json().catch(() => null);
      if (isRecord(body) && typeof body.message === "string") detail = body.message;
    }
    throw new DuplicateApiError(response.status, detail);
  }
  return response.json() as Promise<unknown>;
}

const at = (reviewId: string) => `/${encodeURIComponent(reviewId)}`;

export async function listDuplicateReviews(organizationId: string, state: "open" | "decided", signal: AbortSignal) {
  const value = await request(organizationId, `?state=${state}`, { signal });
  if (!isRecord(value) || !Array.isArray(value.items) || typeof value.open !== "number" || typeof value.canResolve !== "boolean") {
    throw new Error("The duplicate review response was invalid.");
  }
  return { open: value.open, canResolve: value.canResolve, items: value.items.map(parseSummary) };
}

export async function getDuplicateReview(organizationId: string, reviewId: string, signal?: AbortSignal) {
  return parseReview(await request(organizationId, at(reviewId), { signal }));
}

export async function scanForDuplicates(organizationId: string) {
  const value = await request(organizationId, "/scan", { method: "POST", body: {} });
  if (!isRecord(value) || typeof value.flagged !== "number") throw new Error("The scan response was invalid.");
  return value.flagged;
}

export async function checkNames(
  organizationId: string,
  names: { givenName: string; middleName?: string; familyName?: string },
) {
  const value = await request(organizationId, "/name-check", { method: "POST", body: names });
  if (!isRecord(value) || !Array.isArray(value.matches)) throw new Error("The name check response was invalid.");
  return value.matches.map(parseRecord);
}

export async function decideNotSame(organizationId: string, reviewId: string, reason: string) {
  return parseReview(await request(organizationId, `${at(reviewId)}/not-same`, { method: "POST", body: { reason } }));
}

export async function proposeMerge(organizationId: string, reviewId: string, keepMembershipId: string, reason: string) {
  return parseReview(
    await request(organizationId, `${at(reviewId)}/propose`, { method: "POST", body: { keepMembershipId, reason } }),
  );
}

export async function declineMerge(organizationId: string, reviewId: string) {
  return parseReview(await request(organizationId, `${at(reviewId)}/decline`, { method: "POST", body: {} }));
}

export async function approveMerge(organizationId: string, reviewId: string) {
  const value = await request(organizationId, `${at(reviewId)}/approve`, { method: "POST", body: {} });
  if (!isRecord(value) || !isRecord(value.moved)) throw new Error("The merge response was invalid.");
  return { review: parseReview(value.review), moved: value.moved as MergeResult };
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function duplicateLoadError(error: unknown): string {
  if (error instanceof DuplicateApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Duplicate review is not available for your role.";
    if (error.status === 404) return "This review is not available. It may belong to another organization.";
  }
  return "We could not load possible duplicates. Please try again.";
}

export function duplicateChangeError(error: unknown): string {
  if (!(error instanceof DuplicateApiError)) return "We could not save the decision. Please try again.";
  if (error.detail) return error.detail;
  switch (error.status) {
    case 400:
      return "Give a reason of 3 to 500 characters.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Only a Membership Secretary of this organization can decide duplicates.";
    case 404:
      return "This review is no longer available. Refresh the page.";
    case 409:
      return "This review has changed: it may already be decided, or a different Secretary must approve the merge. Refresh the page.";
    default:
      return "We could not save the decision. Please try again.";
  }
}

export const SOURCE_LABEL: Record<DuplicateReviewSummary["source"], string> = {
  ENTRY: "Flagged when added",
  REQUEST: "Flagged from a membership request",
  SCAN: "Found by a scan",
};

export const REVIEW_STATUS_LABEL: Record<DuplicateReviewStatus, string> = {
  OPEN: "Waiting for review",
  MERGE_PROPOSED: "Merge proposed",
  MERGED: "Merged",
  NOT_DUPLICATE: "Not the same person",
  CLOSED: "Closed",
};
