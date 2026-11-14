import { API_BASE_URL, ACTIVE_ORGANIZATION_KEY } from "./workspace-context";

export const MEMBER_STATUSES = [
  "PENDING_VERIFICATION",
  "PENDING_APPROVAL",
  "ACTIVE",
  "TRANSFER_PENDING",
  "TRANSFERRED",
  "INACTIVE",
  "REJECTED",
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
