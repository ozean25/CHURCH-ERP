import { API_BASE_URL } from "./workspace-context";

export type AccountSession = {
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  /** Idle limit of this session in seconds; it depends on role (DEC-105). */
  idleTimeoutSeconds: number | null;
  /** Session-bound token for the X-CSRF-Token header of account changes. */
  csrfToken: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !Number.isNaN(Date.parse(value))
  );
}

export class AccountSessionApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super("The account session request failed.");
    this.name = "AccountSessionApiError";
  }
}

export async function getAccountSession(
  signal: AbortSignal,
): Promise<AccountSession> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
    credentials: "include",
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw new AccountSessionApiError(response.status);
  }

  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    !isRecord(value.account) ||
    typeof value.account.email !== "string" ||
    typeof value.account.emailVerified !== "boolean" ||
    typeof value.account.mfaEnabled !== "boolean" ||
    !isValidDate(value.idleExpiresAt) ||
    !isValidDate(value.absoluteExpiresAt) ||
    typeof value.csrfToken !== "string"
  ) {
    throw new Error("The account session response was invalid.");
  }

  return {
    email: value.account.email,
    emailVerified: value.account.emailVerified,
    mfaEnabled: value.account.mfaEnabled,
    idleExpiresAt: value.idleExpiresAt,
    absoluteExpiresAt: value.absoluteExpiresAt,
    idleTimeoutSeconds: Number.isSafeInteger(value.idleTimeoutSeconds)
      ? (value.idleTimeoutSeconds as number)
      : null,
    csrfToken: value.csrfToken,
  };
}

async function postAccount(path: string, csrfToken: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "X-CSRF-Token": csrfToken,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new AccountSessionApiError(
      response.status,
      isRecord(body) && typeof body.code === "string" ? body.code : null,
    );
  }
  return response.status === 204 ? null : response.json();
}

export async function signOut(csrfToken: string): Promise<void> {
  await postAccount("logout", csrfToken);
}

export async function requestEmailChange(
  csrfToken: string,
  newEmail: string,
  currentPassword: string,
): Promise<void> {
  await postAccount("email-change/request", csrfToken, { newEmail, currentPassword });
}

export async function startMfaEnrollment(
  csrfToken: string,
  currentPassword: string,
): Promise<{ secret: string; provisioningUri: string }> {
  const value = await postAccount("mfa/enrollment/start", csrfToken, { currentPassword });
  if (!isRecord(value) || typeof value.secret !== "string" || typeof value.provisioningUri !== "string") {
    throw new Error("The MFA setup response was invalid.");
  }
  return { secret: value.secret, provisioningUri: value.provisioningUri };
}

export async function completeMfaEnrollment(
  csrfToken: string,
  code: string,
): Promise<string[]> {
  const value = await postAccount("mfa/enrollment/complete", csrfToken, { code });
  if (!isRecord(value) || !Array.isArray(value.recoveryCodes) || !value.recoveryCodes.every((item) => typeof item === "string")) {
    throw new Error("The MFA setup response was invalid.");
  }
  return value.recoveryCodes as string[];
}

export async function changePassword(
  csrfToken: string,
  currentPassword: string,
  newPassword: string,
): Promise<{ otherSessionsSignedOut: number }> {
  const value = await postAccount("password/change", csrfToken, { currentPassword, newPassword });
  const count = isRecord(value) && Number.isSafeInteger(value.otherSessionsSignedOut) ? (value.otherSessionsSignedOut as number) : 0;
  return { otherSessionsSignedOut: count };
}

export async function regenerateRecoveryCodes(
  csrfToken: string,
  currentPassword: string,
  code: string,
): Promise<string[]> {
  const value = await postAccount("mfa/recovery-codes/regenerate", csrfToken, { currentPassword, code });
  if (!isRecord(value) || !Array.isArray(value.recoveryCodes) || !value.recoveryCodes.every((item) => typeof item === "string")) {
    throw new Error("The recovery code response was invalid.");
  }
  return value.recoveryCodes as string[];
}

export async function disableMfa(csrfToken: string, currentPassword: string, code: string): Promise<void> {
  await postAccount("mfa/disable", csrfToken, { currentPassword, code });
}

export type SignedInDevice = {
  id: string;
  deviceLabel: string | null;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
};

export async function listSignedInDevices(signal: AbortSignal): Promise<SignedInDevice[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/sessions`, {
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new AccountSessionApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("The device list response was invalid.");
  }
  return value.items.filter(
    (item): item is SignedInDevice =>
      isRecord(item) &&
      typeof item.id === "string" &&
      (item.deviceLabel === null || typeof item.deviceLabel === "string") &&
      isValidDate(item.signedInAt) &&
      isValidDate(item.lastActiveAt) &&
      typeof item.current === "boolean",
  );
}

export async function signOutDevice(csrfToken: string, sessionId: string): Promise<void> {
  await postAccount(`sessions/${encodeURIComponent(sessionId)}/revoke`, csrfToken);
}

export async function signOutOtherDevices(csrfToken: string): Promise<number> {
  const value = await postAccount("sessions/revoke-others", csrfToken);
  return isRecord(value) && Number.isSafeInteger(value.signedOut) ? (value.signedOut as number) : 0;
}

/** The status of a failed account request, or 0 for a network/parse failure. */
export function accountErrorStatus(error: unknown): number {
  return error instanceof AccountSessionApiError ? error.status : 0;
}

/** The API's machine-readable reason (for example PASSWORD_BREACHED), if any. */
export function accountErrorCode(error: unknown): string | null {
  return error instanceof AccountSessionApiError ? error.code : null;
}

export function accountSessionError(error: unknown): string {
  if (error instanceof AccountSessionApiError && error.status === 401) {
    return "Your sign-in has ended. Sign in again to view account details.";
  }
  return "We could not load your account status. Please try again.";
}

export function formatSessionExpiry(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
