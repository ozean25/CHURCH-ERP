import { API_BASE_URL } from "./workspace-context";

/**
 * Roles an Organization Administrator may grant. Mirrors ASSIGNABLE_ROLES in
 * apps/api/src/authorization/permissions.ts; the API rejects anything else.
 */
export const ASSIGNABLE_ROLES = [
  "ORGANIZATION_ADMINISTRATOR",
  "PASTOR_CHURCH_LEADER",
  "MEMBERSHIP_SECRETARY",
  "MINISTRY_LEADER",
  "COMMUNICATIONS_OFFICER",
  "READ_ONLY_AUDITOR",
] as const;

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** Roles that require the person to have an authenticator (DEC-082). */
export const MFA_REQUIRED_ROLES: readonly string[] = [
  "ORGANIZATION_ADMINISTRATOR",
  "PASTOR_CHURCH_LEADER",
];

const ROLE_LABELS: Record<string, string> = {
  ORGANIZATION_ADMINISTRATOR: "Organization Administrator",
  PASTOR_CHURCH_LEADER: "Pastor / Church Leader",
  MEMBERSHIP_SECRETARY: "Membership Secretary",
  MINISTRY_LEADER: "Ministry Leader",
  COMMUNICATIONS_OFFICER: "Communications Officer",
  READ_ONLY_AUDITOR: "Read-only Auditor",
  TREASURER: "Treasurer",
  FINANCE_APPROVER: "Finance Approver",
  MEMBER: "Member",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export type Assignment = {
  id: string;
  userAccountId: string;
  email: string;
  role: string;
  createdAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseAssignment(value: unknown): Assignment {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.userAccountId !== "string" ||
    typeof value.email !== "string" ||
    typeof value.role !== "string" ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt))
  ) {
    throw new Error("The assignment response was invalid.");
  }
  return {
    id: value.id,
    userAccountId: value.userAccountId,
    email: value.email,
    role: value.role,
    createdAt: value.createdAt,
  };
}

export class AssignmentApiError extends Error {
  constructor(readonly status: number) {
    super("The assignment operation failed.");
    this.name = "AssignmentApiError";
  }
}

async function getSession(): Promise<{ csrfToken: string; email: string }> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new AssignmentApiError(response.status);
  }
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    typeof value.csrfToken !== "string" ||
    !isRecord(value.account) ||
    typeof value.account.email !== "string"
  ) {
    throw new Error("The sign-in response was invalid.");
  }
  return { csrfToken: value.csrfToken, email: value.account.email };
}

/** The signed-in account's email, used only to mark the caller's own row. */
export async function getSignedInEmail(): Promise<string> {
  return (await getSession()).email;
}

export async function listAssignments(
  organizationId: string,
  signal: AbortSignal,
): Promise<Assignment[]> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/tenants/current/assignments`,
    {
      credentials: "include",
      cache: "no-store",
      headers: { "X-Organization-ID": organizationId },
      signal,
    },
  );
  if (!response.ok) {
    throw new AssignmentApiError(response.status);
  }
  const value: unknown = await response.json();
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("The assignment list response was invalid.");
  }
  return value.items.map(parseAssignment);
}

async function sendMutation(
  organizationId: string,
  method: "POST" | "DELETE",
  path: string,
  body?: Record<string, string>,
): Promise<unknown> {
  const { csrfToken } = await getSession();
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: {
      "X-CSRF-Token": csrfToken,
      "X-Organization-ID": organizationId,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    throw new AssignmentApiError(response.status);
  }
  return response.json();
}

export async function createAssignment(
  organizationId: string,
  input: { email: string; role: AssignableRole },
): Promise<Assignment> {
  return parseAssignment(
    await sendMutation(organizationId, "POST", "/tenants/current/assignments", input),
  );
}

export async function revokeAssignment(
  organizationId: string,
  assignmentId: string,
): Promise<void> {
  await sendMutation(
    organizationId,
    "DELETE",
    `/tenants/current/assignments/${encodeURIComponent(assignmentId)}`,
  );
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function assignmentListError(error: unknown): string {
  if (error instanceof AssignmentApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) {
      return "Managing roles requires the Organization Administrator role in this organization, with an authenticator set up.";
    }
  }
  return "We could not load the roles for this organization. Please try again.";
}

export function assignmentCreateError(error: unknown): string {
  if (!(error instanceof AssignmentApiError)) {
    return "We could not assign the role. Please try again.";
  }
  switch (error.status) {
    case 400:
      return "Check the email address and choose one of the listed roles.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "You can't change your own access, or your account can no longer manage roles here.";
    case 409:
      return "This person already has a role in this organization. Remove it first to give them a different role.";
    case 422:
      return "No eligible account was found for that email address. The person needs an active, verified account, and the Organization Administrator or Pastor roles also require them to set up an authenticator.";
    case 429:
      return "Too many role assignments were attempted. Wait a few minutes and try again.";
    default:
      return "We could not assign the role. Please try again.";
  }
}

export function assignmentRevokeError(error: unknown): string {
  if (!(error instanceof AssignmentApiError)) {
    return "We could not remove the role. Please try again.";
  }
  switch (error.status) {
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "You can't remove your own access, or your account can no longer manage roles here.";
    case 404:
      return "This role was already removed. The list has been refreshed.";
    case 409:
      return "This is the last Organization Administrator, so the role can't be removed. Assign another administrator first.";
    default:
      return "We could not remove the role. Please try again.";
  }
}

export function assignmentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date);
}
