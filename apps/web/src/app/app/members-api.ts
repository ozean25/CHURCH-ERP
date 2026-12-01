import { API_BASE_URL, ACTIVE_ORGANIZATION_KEY } from "./workspace-context";

export const MEMBER_STATUSES = [
  "PENDING_VERIFICATION",
  "PENDING_APPROVAL",
  "ACTIVE",
  "TRANSFER_PENDING",
  "TRANSFERRED",
  "INACTIVE",
  "TERMINATED",
  "REJECTED",
  // DEC-123: a record merged into another record of the same person.
  "MERGED",
] as const;

export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export type MemberRecord = {
  id: string;
  membershipNumber: string | null;
  status: MemberStatus;
  joinedAt: string | null;
  endedAt?: string | null;
  person: {
    id: string;
    givenName: string;
    middleName: string | null;
    familyName: string | null;
    displayName: string;
  };
};

export type MemberList = {
  items: MemberRecord[];
  page: number;
  pageSize: number;
  total: number;
};

export function isMemberStatus(value: unknown): value is MemberStatus {
  return (
    typeof value === "string" &&
    MEMBER_STATUSES.some((status) => status === value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseMember(value: unknown): MemberRecord {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    (typeof value.membershipNumber !== "string" &&
      value.membershipNumber !== null) ||
    !isMemberStatus(value.status) ||
    (typeof value.joinedAt !== "string" && value.joinedAt !== null) ||
    !isRecord(value.person) ||
    typeof value.person.id !== "string" ||
    typeof value.person.givenName !== "string" ||
    (typeof value.person.middleName !== "string" &&
      value.person.middleName !== null) ||
    (typeof value.person.familyName !== "string" &&
      value.person.familyName !== null) ||
    typeof value.person.displayName !== "string"
  ) {
    throw new Error("The member response was invalid.");
  }

  if (
    value.endedAt !== undefined &&
    typeof value.endedAt !== "string" &&
    value.endedAt !== null
  ) {
    throw new Error("The member response was invalid.");
  }

  return {
    id: value.id,
    membershipNumber: value.membershipNumber,
    status: value.status,
    joinedAt: value.joinedAt,
    ...(value.endedAt !== undefined ? { endedAt: value.endedAt } : {}),
    person: {
      id: value.person.id,
      givenName: value.person.givenName,
      middleName: value.person.middleName,
      familyName: value.person.familyName,
      displayName: value.person.displayName,
    },
  };
}

export function parseMemberList(value: unknown): MemberList {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !Number.isSafeInteger(value.page) ||
    !Number.isSafeInteger(value.pageSize) ||
    !Number.isSafeInteger(value.total) ||
    (value.page as number) < 1 ||
    (value.pageSize as number) < 1 ||
    (value.total as number) < 0
  ) {
    throw new Error("The member directory response was invalid.");
  }

  return {
    items: value.items.map(parseMember),
    page: value.page as number,
    pageSize: value.pageSize as number,
    total: value.total as number,
  };
}

export async function getMembers(
  organizationId: string,
  options: {
    page: number;
    pageSize: number;
    query: string;
    status: MemberStatus | null;
    signal: AbortSignal;
  },
): Promise<MemberList> {
  const search = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  if (options.query) search.set("q", options.query);
  if (options.status) search.set("status", options.status);

  const response = await fetch(
    `${API_BASE_URL}/api/v1/members?${search.toString()}`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal: options.signal,
    },
  );

  if (!response.ok) {
    throw new MemberApiError(response.status);
  }

  return parseMemberList(await response.json());
}

export async function getMember(
  organizationId: string,
  memberId: string,
  signal: AbortSignal,
): Promise<MemberRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/members/${encodeURIComponent(memberId)}`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal,
    },
  );

  if (!response.ok) {
    throw new MemberApiError(response.status);
  }

  return parseMember(await response.json());
}

export function getActiveOrganizationId(): string | null {
  return window.sessionStorage.getItem(ACTIVE_ORGANIZATION_KEY);
}

export class MemberApiError extends Error {
  constructor(readonly status: number) {
    super("The member request failed.");
    this.name = "MemberApiError";
  }
}

export function memberStatusLabel(status: MemberStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatMemberDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date);
}

export function memberRequestError(error: unknown): string {
  if (!(error instanceof MemberApiError)) {
    return "We could not load member information. Please try again.";
  }

  if (error.status === 401) {
    return "Your sign-in has ended. Sign in again to continue.";
  }
  if (error.status === 403) {
    return "You do not have permission to view this member information.";
  }
  if (error.status === 404) {
    return "This member record was not found or is not available to your account.";
  }
  if (error.status === 400) {
    return "The member request was invalid. Review your filters and try again.";
  }
  return "We could not load member information. Please try again.";
}

/* Member record management (DEC-087 to DEC-090). */

export type MemberHistoryEntry = {
  id: string;
  /** MERGED: another record of the same person was merged into this one (DEC-123). */
  event: "CREATED" | "STATUS_CHANGED" | "CORRECTED" | "MERGED";
  fromStatus: MemberStatus | null;
  toStatus: MemberStatus | null;
  /**
   * CORRECTED: field → { from, to }. A merge records ids and what moved
   * (mergedInto / mergedFrom, attendanceMarks, ministryPlaces, …).
   */
  changes: Record<string, unknown> | null;
  reason: string | null;
  occurredAt: string;
  actorEmail: string | null;
};

export type MemberInput = {
  givenName: string;
  middleName: string | null;
  familyName: string | null;
  membershipNumber: string | null;
  joinedOn: string | null;
};

/** Lifecycle moves a Membership Secretary may make; mirrors the API table. */
export const MEMBER_STATUS_TRANSITIONS: Partial<Record<MemberStatus, MemberStatus[]>> = {
  ACTIVE: ["INACTIVE", "TERMINATED"],
  INACTIVE: ["ACTIVE", "TERMINATED"],
};

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) throw new MemberApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function sendMemberMutation(
  organizationId: string,
  method: "POST" | "PATCH",
  path: string,
  body: Record<string, unknown>,
  inspect?: (value: unknown) => void,
): Promise<MemberRecord> {
  const csrfToken = await getCsrfToken();
  const response = await fetch(`${API_BASE_URL}/api/v1/members${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      "X-Organization-ID": organizationId,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new MemberApiError(response.status);
  const value: unknown = await response.json();
  inspect?.(value);
  return parseMember(value);
}

/**
 * Adds a member. `possibleDuplicates` counts the existing records this one
 * was flagged against for review (DEC-121).
 */
export async function createMember(
  organizationId: string,
  input: MemberInput,
): Promise<MemberRecord & { possibleDuplicates: number }> {
  let possibleDuplicates = 0;
  const record = await sendMemberMutation(organizationId, "POST", "", input, (value) => {
    if (isRecord(value) && typeof value.possibleDuplicates === "number") possibleDuplicates = value.possibleDuplicates;
  });
  return { ...record, possibleDuplicates };
}

/** Send only changed fields; null clears an optional field. */
export function correctMember(
  organizationId: string,
  memberId: string,
  changes: Partial<MemberInput>,
  reason: string,
) {
  return sendMemberMutation(organizationId, "PATCH", `/${encodeURIComponent(memberId)}`, {
    ...changes,
    reason,
  });
}

export function changeMemberStatus(
  organizationId: string,
  memberId: string,
  status: MemberStatus,
  reason: string,
) {
  return sendMemberMutation(organizationId, "POST", `/${encodeURIComponent(memberId)}/status`, {
    status,
    reason,
  });
}

function parseHistoryEntry(value: unknown): MemberHistoryEntry {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !(value.event === "CREATED" || value.event === "STATUS_CHANGED" || value.event === "CORRECTED" || value.event === "MERGED") ||
    (value.fromStatus !== null && !isMemberStatus(value.fromStatus)) ||
    (value.toStatus !== null && !isMemberStatus(value.toStatus)) ||
    (value.reason !== null && typeof value.reason !== "string") ||
    typeof value.occurredAt !== "string" ||
    (value.actorEmail !== null && typeof value.actorEmail !== "string") ||
    (value.changes !== null && !isRecord(value.changes))
  ) {
    throw new Error("The membership history response was invalid.");
  }
  return value as unknown as MemberHistoryEntry;
}

export async function getMemberHistory(
  organizationId: string,
  memberId: string,
  signal: AbortSignal,
): Promise<MemberHistoryEntry[]> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/members/${encodeURIComponent(memberId)}/history`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal,
    },
  );
  if (!response.ok) throw new MemberApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("The membership history response was invalid.");
  }
  return value.items.map(parseHistoryEntry);
}

/** Messages for member record changes, by API outcome. */
export function memberChangeError(error: unknown, action: "add" | "correct" | "status"): string {
  if (!(error instanceof MemberApiError)) {
    return "We could not save the change. Please try again.";
  }
  switch (error.status) {
    case 400:
      return action === "correct"
        ? "Nothing was changed, or a value is invalid (dates cannot be in the future). Review the form and try again."
        : "Some details are invalid. Dates must be real dates and not in the future.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this change to member records.";
    case 404:
      return "This member record is no longer available.";
    case 409:
      return action === "status"
        ? "This change is not possible now. The membership may have changed, the move may not be allowed from its current status, or the person may already be active in another branch of this church. Refresh and try again."
        : "Another member in this organization already has that membership number, or the record can no longer be changed.";
    default:
      return "We could not save the change. Please try again.";
  }
}
