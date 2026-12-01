import { API_BASE_URL } from "./workspace-context";

/** Events (DEC-108 to DEC-111). Dates and times are organization-local. */

export type EventStatus = "DRAFT" | "PUBLISHED" | "CANCELLED";

export type ChurchEvent = {
  id: string;
  title: string;
  venue: string | null;
  startsOn: string;
  startTime: string;
  endsOn: string;
  endTime: string;
  timeZone: string;
  audience: "CHURCH" | "MINISTRY";
  ministry: { id: string; name: string } | null;
  status: EventStatus;
  canManage: boolean;
};

export type ChurchEventDetail = ChurchEvent & {
  description: string | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
};

export type Creatable = { churchWide: boolean; ministries: Array<{ id: string; name: string }> };

export type EventInput = {
  title: string;
  description: string | null;
  venue: string | null;
  startsOn: string;
  startTime: string;
  endsOn: string;
  endTime: string;
};

export class EventApiError extends Error {
  constructor(readonly status: number) {
    super("The event request failed.");
    this.name = "EventApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseEvent(value: unknown): ChurchEvent {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.startsOn !== "string" ||
    typeof value.startTime !== "string" ||
    typeof value.endsOn !== "string" ||
    typeof value.endTime !== "string" ||
    typeof value.timeZone !== "string" ||
    (value.status !== "DRAFT" && value.status !== "PUBLISHED" && value.status !== "CANCELLED") ||
    typeof value.canManage !== "boolean"
  ) {
    throw new Error("The event response was invalid.");
  }
  return value as unknown as ChurchEvent;
}

const parseDetail = (value: unknown) => parseEvent(value) as ChurchEventDetail;

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new EventApiError(response.status);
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
  const response = await fetch(`${API_BASE_URL}/api/v1/events${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  if (!response.ok) throw new EventApiError(response.status);
  return response.json() as Promise<unknown>;
}

const at = (eventId: string) => `/${encodeURIComponent(eventId)}`;

export async function listEvents(organizationId: string, from: string, to: string, signal: AbortSignal) {
  const value = await request(organizationId, `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal });
  if (!isRecord(value) || !Array.isArray(value.items) || !isRecord(value.creatable)) {
    throw new Error("The event response was invalid.");
  }
  return { creatable: value.creatable as Creatable, items: value.items.map(parseEvent) };
}

export async function getEvent(organizationId: string, eventId: string, signal?: AbortSignal) {
  return parseDetail(await request(organizationId, at(eventId), { signal }));
}

export async function createEvent(
  organizationId: string,
  input: EventInput & { audience: "CHURCH" | "MINISTRY"; ministryId?: string },
) {
  return parseDetail(await request(organizationId, "", { method: "POST", body: input }));
}

export async function updateEvent(organizationId: string, eventId: string, input: Partial<EventInput>) {
  return parseDetail(await request(organizationId, at(eventId), { method: "PATCH", body: input }));
}

export async function publishEvent(organizationId: string, eventId: string) {
  return parseDetail(await request(organizationId, `${at(eventId)}/publish`, { method: "POST", body: {} }));
}

export async function cancelEvent(organizationId: string, eventId: string, reason: string) {
  return parseDetail(await request(organizationId, `${at(eventId)}/cancel`, { method: "POST", body: { reason } }));
}

export async function duplicateEvent(organizationId: string, eventId: string) {
  return parseDetail(await request(organizationId, `${at(eventId)}/duplicate`, { method: "POST", body: {} }));
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function eventLoadError(error: unknown): string {
  if (error instanceof EventApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Events are not available for your role.";
    if (error.status === 404) return "This event is not available to you.";
    if (error.status === 400) return "Choose a valid period of at most a year.";
  }
  return "We could not load events. Please try again.";
}

export function eventChangeError(error: unknown): string {
  if (!(error instanceof EventApiError)) return "We could not save the event. Please try again.";
  switch (error.status) {
    case 400:
      return "Check the details: the event must end after it starts and last at most 31 days, and an edit must change something.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this change to this event.";
    case 404:
      return "This event is no longer available. Refresh the page.";
    case 409:
      return "This event has been cancelled or was already published, so that change is not possible.";
    case 422:
      return "Choose a current ministry that you may plan events for.";
    default:
      return "We could not save the event. Please try again.";
  }
}

/** YYYY-MM-DD for a date in the browser's calendar, shifted by whole days. */
export function localDate(offsetDays = 0, from = new Date()): string {
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offsetDays);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatEventDate(date: string, style: "long" | "short" = "long"): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: style === "long" ? "long" : "short",
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

/** "09:00–11:30" on one day; otherwise both dates. */
export function formatEventTime(event: Pick<ChurchEvent, "startsOn" | "startTime" | "endsOn" | "endTime">): string {
  return event.startsOn === event.endsOn
    ? `${event.startTime}–${event.endTime}`
    : `${event.startTime} ${formatEventDate(event.startsOn, "short")} – ${event.endTime} ${formatEventDate(event.endsOn, "short")}`;
}
