import { API_BASE_URL } from "./workspace-context";

export const MEMBERSHIP_TRANSFER_STATUSES = [
  "PENDING_SOURCE_APPROVAL",
  "PENDING_RECEIVING_APPROVAL",
  "COMPLETED",
  "REJECTED",
] as const;

export type MembershipTransferStatus =
  (typeof MEMBERSHIP_TRANSFER_STATUSES)[number];
export type MembershipTransferAction =
  | "SOURCE_RELEASE"
  | "RECEIVING_ACCEPTANCE";
export type TransferApproval = {
  stage: "SOURCE_RELEASE" | "RECEIVING_ACCEPTANCE";
  decision: "APPROVED" | "REJECTED";
  decidedAt: string;
};

export type TransferOrganization = {
  id: string;
  name: string;
  type: string;
};

export type MembershipTransfer = {
  id: string;
  status: MembershipTransferStatus;
  initiatedAt: string;
  resolvedAt: string | null;
  sourceOrganization: TransferOrganization;
  targetOrganization: TransferOrganization;
  member: {
    name: string;
    sourceMembershipStatus: string;
  };
  approvals: TransferApproval[];
  availableAction: MembershipTransferAction | null;
};

export type MembershipTransferList = {
  items: MembershipTransfer[];
  page: number;
  pageSize: number;
  total: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseOrganization(value: unknown): TransferOrganization {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.type !== "string"
  ) {
    throw new Error("The organization response was invalid.");
  }
  return { id: value.id, name: value.name, type: value.type };
}

function parseTransfer(value: unknown): MembershipTransfer {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.status !== "string" ||
    !MEMBERSHIP_TRANSFER_STATUSES.some((status) => status === value.status) ||
    typeof value.initiatedAt !== "string" ||
    Number.isNaN(Date.parse(value.initiatedAt)) ||
    (typeof value.resolvedAt !== "string" && value.resolvedAt !== null) ||
    !isRecord(value.member) ||
    typeof value.member.name !== "string" ||
    typeof value.member.sourceMembershipStatus !== "string" ||
    !Array.isArray(value.approvals) ||
    (value.availableAction !== null &&
      value.availableAction !== "SOURCE_RELEASE" &&
      value.availableAction !== "RECEIVING_ACCEPTANCE")
  ) {
    throw new Error("The membership transfer response was invalid.");
  }
  const approvals = value.approvals.map((approval): TransferApproval => {
    if (
      !isRecord(approval) ||
      (approval.stage !== "SOURCE_RELEASE" &&
        approval.stage !== "RECEIVING_ACCEPTANCE") ||
      (approval.decision !== "APPROVED" && approval.decision !== "REJECTED") ||
      typeof approval.decidedAt !== "string" ||
      Number.isNaN(Date.parse(approval.decidedAt))
    ) {
      throw new Error("The transfer approval response was invalid.");
    }
    return {
      stage: approval.stage,
      decision: approval.decision,
      decidedAt: approval.decidedAt,
    };
  });
  return {
    id: value.id,
    status: value.status as MembershipTransferStatus,
    initiatedAt: value.initiatedAt,
    resolvedAt: value.resolvedAt,
    sourceOrganization: parseOrganization(value.sourceOrganization),
    targetOrganization: parseOrganization(value.targetOrganization),
    member: {
      name: value.member.name,
      sourceMembershipStatus: value.member.sourceMembershipStatus,
    },
    approvals,
    availableAction: value.availableAction,
  };
}

function parseTransferList(value: unknown): MembershipTransferList {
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
    throw new Error("The membership transfer list response was invalid.");
  }
  return {
    items: value.items.map(parseTransfer),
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
  if (!response.ok) throw new MembershipTransferApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function getJson(
  path: string,
  organizationId: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    credentials: "include",
    cache: "no-store",
    headers: { "X-Organization-ID": organizationId },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new MembershipTransferApiError(response.status);
  return response.json();
}

async function postJson(
  path: string,
  organizationId: string,
  body: Record<string, string | boolean>,
): Promise<MembershipTransfer> {
  const csrfToken = await getCsrfToken();
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      "X-Organization-ID": organizationId,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new MembershipTransferApiError(response.status);
  return parseTransfer(await response.json());
}

export async function getTransferOrganizations(
  organizationId: string,
  signal: AbortSignal,
): Promise<TransferOrganization[]> {
  const value: unknown = await getJson(
    "/membership-transfers/organizations",
    organizationId,
    signal,
  );
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("The organization list response was invalid.");
  }
  return value.items.map(parseOrganization);
}

export async function getMembershipTransfers(
  organizationId: string,
  options: {
    page: number;
    pageSize: number;
    signal: AbortSignal;
  },
): Promise<MembershipTransferList> {
  const query = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  return parseTransferList(
    await getJson(
      `/membership-transfers?${query}`,
      organizationId,
      options.signal,
    ),
  );
}

export async function getMembershipTransfer(
  organizationId: string,
  transferId: string,
  signal: AbortSignal,
): Promise<MembershipTransfer> {
  return parseTransfer(
    await getJson(
      `/membership-transfers/${encodeURIComponent(transferId)}`,
      organizationId,
      signal,
    ),
  );
}

export async function createMembershipTransfer(
  organizationId: string,
  input: {
    membershipId: string;
    targetOrganizationId: string;
    memberAuthorized: boolean;
  },
): Promise<MembershipTransfer> {
  return postJson("/membership-transfers", organizationId, input);
}

export async function reviewMembershipTransfer(
  organizationId: string,
  transferId: string,
  decision: "APPROVED" | "REJECTED",
): Promise<MembershipTransfer> {
  return postJson(
    `/membership-transfers/${encodeURIComponent(transferId)}/review`,
    organizationId,
    { decision },
  );
}

export class MembershipTransferApiError extends Error {
  constructor(readonly status: number) {
    super("The membership transfer operation failed.");
    this.name = "MembershipTransferApiError";
  }
}

export function membershipTransferError(error: unknown): string {
  if (!(error instanceof MembershipTransferApiError)) {
    return "We could not load membership transfer information. Please try again.";
  }
  if (error.status === 401) {
    return "Your sign-in has ended. Sign in again to continue.";
  }
  if (error.status === 403) {
    return "Your account is not authorized for this transfer operation.";
  }
  if (error.status === 404) {
    return "This transfer or organization is no longer available.";
  }
  if (error.status === 409) {
    return "The transfer or membership changed. Refresh and try again.";
  }
  if (error.status === 400) {
    return "Some transfer information is invalid. Review it and try again.";
  }
  return "We could not complete the transfer operation. Please try again.";
}

export function membershipTransferStatusLabel(
  status: MembershipTransferStatus | string,
): string {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function membershipTransferDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date);
}
