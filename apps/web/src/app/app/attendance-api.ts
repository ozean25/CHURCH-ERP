import { API_BASE_URL } from "./workspace-context";

/** Attendance (DEC-091 to DEC-094). Dates and times are organization-local. */

export type AttendanceSession = {
  id: string;
  gatheringName: string;
  occurredOn: string;
  occurredTime: string;
  timeZone: string;
  headcountTotal: number;
  visitorCount: number;
  markedMemberCount: number;
};

export type AttendanceHistoryEntry = {
  id: string;
  event: "RECORDED" | "CORRECTED" | "MEMBERS_UPDATED";
  changes: Record<string, unknown> | null;
  reason: string | null;
  occurredAt: string;
  actorEmail: string | null;
};

export type AttendanceSessionDetail = AttendanceSession & {
  /** Present only for roles that may see who attended (DEC-093). */
  members?: Array<{ membershipId: string; displayName: string; membershipNumber: string | null }>;
  history: AttendanceHistoryEntry[];
};

export type AttendanceSummary = {
  from: string;
  to: string;
  timeZone: string;
  sessions: number;
  headcountTotal: number;
  visitorCount: number;
  averageHeadcount: number;
  byGathering: Array<{ gatheringName: string; sessions: number; headcountTotal: number; averageHeadcount: number }>;
};

export type RecordSessionInput = {
  gatheringName: string;
  occurredOn: string;
  occurredTime: string;
  headcountTotal: number;
  visitorCount: number;
  membershipIds?: string[];
};

export class AttendanceApiError extends Error {
  constructor(readonly status: number) {
    super("The attendance request failed.");
    this.name = "AttendanceApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSession(value: unknown): AttendanceSession {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.gatheringName !== "string" ||
    typeof value.occurredOn !== "string" ||
    typeof value.occurredTime !== "string" ||
    typeof value.timeZone !== "string" ||
    !Number.isSafeInteger(value.headcountTotal) ||
    !Number.isSafeInteger(value.visitorCount) ||
    !Number.isSafeInteger(value.markedMemberCount)
  ) {
    throw new Error("The attendance response was invalid.");
  }
  return value as unknown as AttendanceSession;
}

function parseDetail(value: unknown): AttendanceSessionDetail {
  const session = parseSession(value);
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.history) || (record.members !== undefined && !Array.isArray(record.members))) {
    throw new Error("The attendance response was invalid.");
  }
  return { ...session, history: record.history as AttendanceHistoryEntry[], ...(record.members ? { members: record.members as AttendanceSessionDetail["members"] } : {}) };
}

async function getJson(organizationId: string, path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}/api/v1/attendance${path}`, {
    credentials: "include",
    cache: "no-store",
    headers: { "X-Organization-ID": organizationId },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new AttendanceApiError(response.status);
  return response.json();
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new AttendanceApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function send(organizationId: string, method: "POST" | "PATCH" | "PUT", path: string, body: unknown) {
  const csrfToken = await getCsrfToken();
  const response = await fetch(`${API_BASE_URL}/api/v1/attendance${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken, "X-Organization-ID": organizationId },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new AttendanceApiError(response.status);
  return parseSession(await response.json());
}

const range = (from: string, to: string) => `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

export async function getAttendanceSummary(organizationId: string, from: string, to: string, signal: AbortSignal) {
  return (await getJson(organizationId, `/summary?${range(from, to)}`, signal)) as AttendanceSummary;
}

export async function listAttendanceSessions(organizationId: string, from: string, to: string, signal: AbortSignal) {
  const value = await getJson(organizationId, `/sessions?${range(from, to)}`, signal);
  if (!isRecord(value) || !Array.isArray(value.items)) throw new Error("The attendance response was invalid.");
  return value.items.map(parseSession);
}

export async function getAttendanceSession(organizationId: string, sessionId: string, signal: AbortSignal) {
  return parseDetail(await getJson(organizationId, `/sessions/${encodeURIComponent(sessionId)}`, signal));
}

export function recordAttendanceSession(organizationId: string, input: RecordSessionInput) {
  return send(organizationId, "POST", "/sessions", input);
}

export function correctAttendanceSession(
  organizationId: string,
  sessionId: string,
  changes: Partial<Omit<RecordSessionInput, "membershipIds">>,
  reason: string,
) {
  return send(organizationId, "PATCH", `/sessions/${encodeURIComponent(sessionId)}`, { ...changes, reason });
}

export function updateAttendanceMembers(
  organizationId: string,
  sessionId: string,
  change: { add?: string[]; remove?: string[]; reason?: string },
) {
  return send(organizationId, "PUT", `/sessions/${encodeURIComponent(sessionId)}/members`, change);
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function attendanceLoadError(error: unknown): string {
  if (error instanceof AttendanceApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Attendance is not available for your role.";
    if (error.status === 404) return "This attendance record is not available.";
    if (error.status === 400) return "Choose a valid date range of at most 366 days.";
  }
  return "We could not load attendance. Please try again.";
}

export function attendanceChangeError(error: unknown): string {
  if (!(error instanceof AttendanceApiError)) return "We could not save attendance. Please try again.";
  switch (error.status) {
    case 400:
      return "Check the details: the date must be real and not more than a day ahead, and visitors plus marked members cannot be more than the headcount. A correction must change something.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this attendance change.";
    case 404:
      return "This attendance record is no longer available.";
    case 409:
      return "This gathering is already recorded at that date and time, or the headcount would be less than visitors plus marked members.";
    case 422:
      return "Only active or inactive members of this organization can be marked present.";
    default:
      return "We could not save attendance. Please try again.";
  }
}

/** First and last day of the month containing `date` (YYYY-MM-DD strings). */
export function monthRange(year: number, monthIndex: number): { from: string; to: string; label: string } {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first),
  };
}

export function formatLocalDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(parsed);
}
