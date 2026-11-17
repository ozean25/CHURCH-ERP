import { API_BASE_URL } from "./workspace-context";

export type AccountSession = {
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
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
  constructor(readonly status: number) {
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
    !isValidDate(value.absoluteExpiresAt)
  ) {
    throw new Error("The account session response was invalid.");
  }

  return {
    email: value.account.email,
    emailVerified: value.account.emailVerified,
    mfaEnabled: value.account.mfaEnabled,
    idleExpiresAt: value.idleExpiresAt,
    absoluteExpiresAt: value.absoluteExpiresAt,
  };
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
