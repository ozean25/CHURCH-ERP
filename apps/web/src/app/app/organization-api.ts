import { API_BASE_URL } from "./workspace-context";

/** The selected organization's profile and units (DEC-112 to DEC-114). */

export type OrganizationProfile = {
  id: string;
  name: string;
  canEdit: boolean;
  /** Present for staff with organization.profile.read. */
  type?: string;
  status?: string;
  timezone?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
};

export type OrganizationUnit = { id: string; name: string; type: string; status: string; youHaveAccess: boolean };

export type OrganizationUnits = { parent: OrganizationUnit | null; units: OrganizationUnit[]; canCreate: boolean };

export type ProfileChanges = Partial<{
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  timezone: string;
}>;

export class OrganizationApiError extends Error {
  constructor(readonly status: number) {
    super("The organization request failed.");
    this.name = "OrganizationApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseProfile(value: unknown): OrganizationProfile {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string" || typeof value.canEdit !== "boolean") {
    throw new Error("The organization response was invalid.");
  }
  return value as unknown as OrganizationProfile;
}

function parseUnits(value: unknown): OrganizationUnits {
  if (!isRecord(value) || !Array.isArray(value.units) || typeof value.canCreate !== "boolean") {
    throw new Error("The organization response was invalid.");
  }
  return value as unknown as OrganizationUnits;
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new OrganizationApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") throw new Error("The sign-in response did not contain a valid CSRF token.");
  return value.csrfToken;
}

async function request(organizationId: string, path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) {
  const headers: Record<string, string> = { "X-Organization-ID": organizationId };
  if (init.method && init.method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = await getCsrfToken();
  }
  const response = await fetch(`${API_BASE_URL}/api/v1/organization${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  if (!response.ok) throw new OrganizationApiError(response.status);
  return response.json() as Promise<unknown>;
}

export const getOrganizationProfile = async (organizationId: string, signal?: AbortSignal) =>
  parseProfile(await request(organizationId, "/profile", { signal }));

export const updateOrganizationProfile = async (organizationId: string, changes: ProfileChanges) =>
  parseProfile(await request(organizationId, "/profile", { method: "PATCH", body: changes }));

export const getOrganizationUnits = async (organizationId: string, signal?: AbortSignal) =>
  parseUnits(await request(organizationId, "/units", { signal }));

export async function createOrganizationUnit(organizationId: string, input: { name: string; type: "BRANCH" | "CONGREGATION"; timezone?: string }) {
  const value = await request(organizationId, "/units", { method: "POST", body: input });
  const units = parseUnits(value);
  return { ...units, createdId: (value as { createdId?: string }).createdId ?? "" };
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function organizationLoadError(error: unknown): string {
  if (error instanceof OrganizationApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Organization settings are not available for your role.";
  }
  return "We could not load the organization. Please try again.";
}

export function organizationChangeError(error: unknown): string {
  if (!(error instanceof OrganizationApiError)) return "We could not save the change. Please try again.";
  switch (error.status) {
    case 400:
      return "Check the details: a valid email, a phone number of 6 to 40 digits, a known time zone, and at least one change.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this change.";
    case 409:
      return "Another organization of this church already uses that name, or units can only be created under an active church.";
    default:
      return "We could not save the change. Please try again.";
  }
}

const TYPE_LABEL: Record<string, string> = {
  CHURCH: "Church",
  BRANCH: "Branch",
  CONGREGATION: "Congregation",
  DENOMINATION: "Denomination",
  OTHER_APPROVED_UNIT: "Other unit",
};
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  CLOSED: "Closed",
  PENDING_SETUP: "Setting up",
  PENDING_VERIFICATION: "Awaiting verification",
  SEPARATION_PENDING: "Separation pending",
};
export const typeLabel = (type?: string) => (type ? TYPE_LABEL[type] ?? type : "");
export const statusLabel = (status?: string) => (status ? STATUS_LABEL[status] ?? status : "");

/** IANA time zones the browser knows, with the current one first if missing. */
export function timeZones(current?: string): string[] {
  const supported =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Africa/Lusaka", "Africa/Harare", "UTC"];
  return current && !supported.includes(current) ? [current, ...supported] : supported;
}
