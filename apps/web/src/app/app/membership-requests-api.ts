import { API_BASE_URL } from "./workspace-context";

export const MEMBERSHIP_REQUEST_STATUSES = [
  "PENDING_VERIFICATION",
  "PENDING_APPROVAL",
  "ACTIVE",
  "TRANSFER_PENDING",
  "TRANSFERRED",
  "INACTIVE",
  "TERMINATED",
  "REJECTED",
  "MERGED",
] as const;

export type MembershipRequestStatus =
  (typeof MEMBERSHIP_REQUEST_STATUSES)[number];

export type RequestableOrganization = {
  id: string;
  name: string;
  type: string;
};

export type MembershipRequest = {
  id: string;
  organizationId: string;
  organizationName?: string;
  status: MembershipRequestStatus;
  /** STAFF_ADDED: added by a Membership Secretary (DEC-087). */
  source?: "SELF_SERVICE" | "STAFF_ADDED";
  submittedAt: string;
  joinedAt: string | null;
  person: {
    id: string;
    givenName: string;
    middleName: string | null;
    familyName: string | null;
    displayName: string;
  };
};

export type MembershipRequestList = {
  items: MembershipRequest[];
  page: number;
  pageSize: number;
  total: number;
};

export type OrganizationList = {
  items: RequestableOrganization[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isMembershipRequestStatus(
  value: unknown,
): value is MembershipRequestStatus {
  return (
    typeof value === "string" &&
    MEMBERSHIP_REQUEST_STATUSES.some((status) => status === value)
  );
}

function parseMembershipRequest(value: unknown): MembershipRequest {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.organizationId !== "string" ||
    !isMembershipRequestStatus(value.status) ||
    typeof value.submittedAt !== "string" ||
    Number.isNaN(Date.parse(value.submittedAt)) ||
    (typeof value.joinedAt !== "string" && value.joinedAt !== null) ||
    !isRecord(value.person) ||
    typeof value.person.id !== "string" ||
    typeof value.person.givenName !== "string" ||
    (typeof value.person.middleName !== "string" &&
      value.person.middleName !== null) ||
    (typeof value.person.familyName !== "string" &&
      value.person.familyName !== null) ||
    typeof value.person.displayName !== "string" ||
    (value.organizationName !== undefined &&
      typeof value.organizationName !== "string")
  ) {
    throw new Error("The membership request response was invalid.");
  }

  return {
    id: value.id,
    organizationId: value.organizationId,
    ...(typeof value.organizationName === "string"
      ? { organizationName: value.organizationName }
      : {}),
    status: value.status,
    ...(value.source === "SELF_SERVICE" || value.source === "STAFF_ADDED"
      ? { source: value.source }
      : {}),
    submittedAt: value.submittedAt,
    joinedAt: value.joinedAt,
    person: {
      id: value.person.id,
      givenName: value.person.givenName,
      middleName: value.person.middleName,
      familyName: value.person.familyName,
      displayName: value.person.displayName,
    },
  };
}

function parseMembershipRequestList(value: unknown): MembershipRequestList {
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
    throw new Error("The membership request list response was invalid.");
  }

  return {
    items: value.items.map(parseMembershipRequest),
    page: value.page as number,
    pageSize: value.pageSize as number,
    total: value.total as number,
  };
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new MembershipRequestApiError(response.status);
  }

  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function sendMutation(
  path: string,
  options: {
    method: "POST";
    organizationId?: string;
    body?: Record<string, string>;
  },
): Promise<MembershipRequest> {
  const csrfToken = await getCsrfToken();
  const headers: Record<string, string> = {
    "X-CSRF-Token": csrfToken,
  };
  if (options.organizationId) {
    headers["X-Organization-ID"] = options.organizationId;
  }
  if (options.body) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method: options.method,
    credentials: "include",
    cache: "no-store",
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!response.ok) {
    throw new MembershipRequestApiError(response.status);
  }
  return parseMembershipRequest(await response.json());
}

async function getJson(
  path: string,
  options: { organizationId?: string; signal?: AbortSignal } = {},
): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    credentials: "include",
    cache: "no-store",
    ...(options.organizationId
      ? { headers: { "X-Organization-ID": options.organizationId } }
      : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) {
    throw new MembershipRequestApiError(response.status);
  }
  return response.json();
}

export async function getRequestableOrganizations(options: {
  query: string;
  page: number;
  pageSize: number;
  signal: AbortSignal;
}): Promise<OrganizationList> {
  const search = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  if (options.query) search.set("q", options.query);

  const response = await fetch(
    `${API_BASE_URL}/api/v1/membership-requests/organizations?${search}`,
    {
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    },
  );
  if (!response.ok) {
    throw new MembershipRequestApiError(response.status);
  }
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !Number.isSafeInteger(value.page) ||
    !Number.isSafeInteger(value.pageSize) ||
    typeof value.hasMore !== "boolean"
  ) {
    throw new Error("The organization list response was invalid.");
  }

  const items = value.items.map((item): RequestableOrganization => {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.name !== "string" ||
      typeof item.type !== "string"
    ) {
      throw new Error("The organization list response was invalid.");
    }
    return { id: item.id, name: item.name, type: item.type };
  });

  return {
    items,
    page: value.page as number,
    pageSize: value.pageSize as number,
    hasMore: value.hasMore,
  };
}

export async function getMyMembershipRequests(
  options: { page: number; pageSize: number; signal: AbortSignal },
): Promise<MembershipRequestList> {
  const query = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  const response = await fetch(
    `${API_BASE_URL}/api/v1/membership-requests/mine?${query}`,
    {
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    },
  );
  if (!response.ok) {
    throw new MembershipRequestApiError(response.status);
  }
  return parseMembershipRequestList(await response.json());
}

export async function getMembershipRequestQueue(
  organizationId: string,
  options: {
    page: number;
    pageSize: number;
    status: "PENDING_VERIFICATION" | "PENDING_APPROVAL" | null;
    signal: AbortSignal;
  },
): Promise<MembershipRequestList> {
  const query = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  if (options.status) query.set("status", options.status);
  return parseMembershipRequestList(
    await getJson(
      `/membership-requests?${query}`,
      { organizationId, signal: options.signal },
    ),
  );
}

export async function getMembershipRequest(
  organizationId: string,
  requestId: string,
  signal: AbortSignal,
): Promise<MembershipRequest> {
  const value = await fetch(
    `${API_BASE_URL}/api/v1/membership-requests/${encodeURIComponent(requestId)}`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal,
    },
  );
  if (!value.ok) {
    throw new MembershipRequestApiError(value.status);
  }
  return parseMembershipRequest(await value.json());
}

export async function getMyMembershipRequest(
  requestId: string,
  signal: AbortSignal,
): Promise<MembershipRequest> {
  return parseMembershipRequest(
    await getJson(
      `/membership-requests/mine/${encodeURIComponent(requestId)}`,
      { signal },
    ),
  );
}

export async function createMembershipRequest(
  input: {
    organizationId: string;
    givenName: string;
    middleName?: string;
    familyName?: string;
  },
): Promise<MembershipRequest> {
  return sendMutation("/membership-requests", {
    method: "POST",
    body: input,
  });
}

export async function decideMembershipRequest(
  organizationId: string,
  requestId: string,
  action: "verify" | "approve" | "reject",
): Promise<MembershipRequest> {
  return sendMutation(
    `/membership-requests/${encodeURIComponent(requestId)}/${action}`,
    { method: "POST", organizationId },
  );
}

export class MembershipRequestApiError extends Error {
  constructor(readonly status: number) {
    super("The membership request operation failed.");
    this.name = "MembershipRequestApiError";
  }
}

export function membershipRequestError(error: unknown): string {
  if (!(error instanceof MembershipRequestApiError)) {
    return "We could not load membership request information. Please try again.";
  }
  if (error.status === 401) {
    return "Your sign-in has ended. Sign in again to continue.";
  }
  if (error.status === 403) {
    return "Your account is not authorized for this operation. You cannot decide a request you submitted or a member you added; another Membership Secretary must review it.";
  }
  if (error.status === 404) {
    return "This membership request or organization is no longer available.";
  }
  if (error.status === 409) {
    return "This request has changed or a membership already exists. Refresh and try again.";
  }
  if (error.status === 400) {
    return "Some request information is invalid. Review it and try again.";
  }
  return "We could not complete the membership request operation. Please try again.";
}

export function membershipRequestStatusLabel(
  status: MembershipRequestStatus,
): string {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function membershipRequestDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date);
}
