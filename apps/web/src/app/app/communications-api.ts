import { ACTIVE_ORGANIZATION_KEY, API_BASE_URL } from "./workspace-context";

/** Announcements, notifications and email preferences (DEC-116 to DEC-119). */

export type AnnouncementStatus = "DRAFT" | "PUBLISHED" | "WITHDRAWN";
export type AnnouncementAudience = "CHURCH" | "MINISTRY" | "STAFF";

export type Announcement = {
  id: string;
  title: string;
  audience: AnnouncementAudience;
  ministry: { id: string; name: string } | null;
  status: AnnouncementStatus;
  emailRequested: boolean;
  publishedAt: string | null;
  createdAt: string;
  canManage: boolean;
  excerpt?: string;
};

export type AnnouncementDetail = Announcement & {
  body: string;
  withdrawnAt: string | null;
  withdrawReason: string | null;
};

export type AnnouncementCreatable = {
  churchWide: boolean;
  staff: boolean;
  ministries: Array<{ id: string; name: string }>;
};

export type AnnouncementInput = { title: string; body: string; emailRequested: boolean };

export type InboxItem = {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  category: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
};

export type EmailPreferences = { announcementEmails: boolean; eventEmails: boolean };

export class CommunicationsApiError extends Error {
  constructor(readonly status: number) {
    super("The communications request failed.");
    this.name = "CommunicationsApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function getCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/api/v1/auth/session`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new CommunicationsApiError(response.status);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.csrfToken !== "string") {
    throw new Error("The sign-in response did not contain a valid CSRF token.");
  }
  return value.csrfToken;
}

async function request(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal; organizationId?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (init.organizationId) headers["X-Organization-ID"] = init.organizationId;
  if (init.method && init.method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = await getCsrfToken();
  }
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  if (!response.ok) throw new CommunicationsApiError(response.status);
  return response.json() as Promise<unknown>;
}

function parseAnnouncement(value: unknown): Announcement {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    (value.audience !== "CHURCH" && value.audience !== "MINISTRY" && value.audience !== "STAFF") ||
    (value.status !== "DRAFT" && value.status !== "PUBLISHED" && value.status !== "WITHDRAWN") ||
    typeof value.canManage !== "boolean" ||
    typeof value.emailRequested !== "boolean"
  ) {
    throw new Error("The announcement response was invalid.");
  }
  return value as unknown as Announcement;
}

function parseDetail(value: unknown): AnnouncementDetail {
  const announcement = parseAnnouncement(value);
  if (typeof (announcement as AnnouncementDetail).body !== "string") throw new Error("The announcement response was invalid.");
  return announcement as AnnouncementDetail;
}

const at = (id: string) => `/announcements/${encodeURIComponent(id)}`;

export async function listAnnouncements(organizationId: string, signal: AbortSignal) {
  const value = await request("/announcements", { organizationId, signal });
  if (!isRecord(value) || !Array.isArray(value.items) || !isRecord(value.creatable)) {
    throw new Error("The announcement response was invalid.");
  }
  return { creatable: value.creatable as AnnouncementCreatable, items: value.items.map(parseAnnouncement) };
}

export async function getAnnouncement(organizationId: string, id: string, signal?: AbortSignal) {
  return parseDetail(await request(at(id), { organizationId, signal }));
}

export async function createAnnouncement(
  organizationId: string,
  input: AnnouncementInput & { audience: AnnouncementAudience; ministryId?: string },
) {
  return parseDetail(await request("/announcements", { organizationId, method: "POST", body: input }));
}

export async function updateAnnouncement(organizationId: string, id: string, input: Partial<AnnouncementInput>) {
  return parseDetail(await request(at(id), { organizationId, method: "PATCH", body: input }));
}

export async function publishAnnouncement(organizationId: string, id: string) {
  return parseDetail(await request(`${at(id)}/publish`, { organizationId, method: "POST", body: {} }));
}

export async function withdrawAnnouncement(organizationId: string, id: string, reason: string) {
  return parseDetail(await request(`${at(id)}/withdraw`, { organizationId, method: "POST", body: { reason } }));
}

function parseInboxItem(value: unknown): InboxItem {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.category !== "string" ||
    typeof value.createdAt !== "string" ||
    !(value.readAt === null || typeof value.readAt === "string") ||
    !(value.link === null || typeof value.link === "string")
  ) {
    throw new Error("The notification response was invalid.");
  }
  return value as unknown as InboxItem;
}

function parseUnread(value: unknown): number {
  if (!isRecord(value) || typeof value.unread !== "number") throw new Error("The notification response was invalid.");
  return value.unread;
}

export async function listInbox(signal: AbortSignal, unreadOnly = false) {
  const value = await request(`/notifications?limit=50${unreadOnly ? "&unreadOnly=true" : ""}`, { signal });
  if (!isRecord(value) || !Array.isArray(value.items)) throw new Error("The notification response was invalid.");
  return { unread: parseUnread(value), items: value.items.map(parseInboxItem) };
}

export async function getUnreadCount(signal?: AbortSignal) {
  return parseUnread(await request("/notifications/unread-count", { signal }));
}

export async function markNotificationRead(id: string) {
  return parseUnread(await request(`/notifications/${encodeURIComponent(id)}/read`, { method: "POST", body: {} }));
}

export async function markAllNotificationsRead() {
  return parseUnread(await request("/notifications/read-all", { method: "POST", body: {} }));
}

function parsePreferences(value: unknown): EmailPreferences {
  if (!isRecord(value) || typeof value.announcementEmails !== "boolean" || typeof value.eventEmails !== "boolean") {
    throw new Error("The email preference response was invalid.");
  }
  return { announcementEmails: value.announcementEmails, eventEmails: value.eventEmails };
}

export async function getEmailPreferences(signal?: AbortSignal) {
  return parsePreferences(await request("/account/email-preferences", { signal }));
}

export async function saveEmailPreferences(input: EmailPreferences) {
  return parsePreferences(await request("/account/email-preferences", { method: "PUT", body: input }));
}

/** Tells the notification bell that the unread count changed in this tab. */
export const UNREAD_CHANGED_EVENT = "church-erp:unread-changed";
export function announceUnreadCount(unread: number) {
  window.dispatchEvent(new CustomEvent<number>(UNREAD_CHANGED_EVENT, { detail: unread }));
}

/**
 * Where a notification leads. Links are paths inside the workspace of the
 * organization the notification came from; anything else is ignored. When
 * that organization is not the selected one, it is selected first, with a
 * full page load so every screen reads the new context.
 */
export function safeNotificationLink(link: string | null): string | null {
  return link && /^\/app(\/[A-Za-z0-9_-]+){0,2}$/.test(link) ? link : null;
}

export function openNotificationLink(item: Pick<InboxItem, "link" | "organizationId">, navigate: (path: string) => void) {
  const link = safeNotificationLink(item.link);
  if (!link) return;
  const active = window.sessionStorage.getItem(ACTIVE_ORGANIZATION_KEY);
  if (item.organizationId && item.organizationId !== active) {
    window.sessionStorage.setItem(ACTIVE_ORGANIZATION_KEY, item.organizationId);
    window.location.assign(new URL(link, window.location.origin).toString());
    return;
  }
  navigate(link);
}

export const SIGNED_OUT_MESSAGE = "Your sign-in has ended. Sign in again to continue.";

export function announcementLoadError(error: unknown): string {
  if (error instanceof CommunicationsApiError) {
    if (error.status === 401) return SIGNED_OUT_MESSAGE;
    if (error.status === 403) return "Announcements are not available for your role.";
    if (error.status === 404) return "This announcement is not available to you.";
  }
  return "We could not load announcements. Please try again.";
}

export function announcementChangeError(error: unknown): string {
  if (!(error instanceof CommunicationsApiError)) return "We could not save the announcement. Please try again.";
  switch (error.status) {
    case 400:
      return "Check the details: a title of 2 to 150 characters and a message are needed, and an edit must change something.";
    case 401:
      return SIGNED_OUT_MESSAGE;
    case 403:
      return "Your role does not allow this change to this announcement.";
    case 404:
      return "This announcement is no longer available. Refresh the page.";
    case 409:
      return "This announcement was already published or withdrawn, so that change is not possible.";
    case 422:
      return "Choose a current ministry that you may write to.";
    default:
      return "We could not save the announcement. Please try again.";
  }
}

export function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(parsed);
}
