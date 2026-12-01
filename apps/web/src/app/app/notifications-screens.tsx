"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  announceUnreadCount,
  CommunicationsApiError,
  formatDateTime,
  getEmailPreferences,
  getUnreadCount,
  listInbox,
  markAllNotificationsRead,
  markNotificationRead,
  openNotificationLink,
  safeNotificationLink,
  saveEmailPreferences,
  SIGNED_OUT_MESSAGE,
  UNREAD_CHANGED_EVENT,
  type EmailPreferences,
  type InboxItem,
} from "./communications-api";
import { SignInAgainLink } from "./sign-in-again-link";

const POLL_MILLISECONDS = 60_000;

const CATEGORY_LABEL: Record<string, string> = {
  ANNOUNCEMENT: "Announcement",
  EVENT: "Event",
  MEMBERSHIP: "Membership",
  TRANSFER: "Transfer",
  WORK_QUEUE: "Needs review",
  ROLE: "Role",
  MINISTRY: "Ministry",
};

function loadError(error: unknown) {
  return error instanceof CommunicationsApiError && error.status === 401
    ? SIGNED_OUT_MESSAGE
    : "We could not load your notifications. Please try again.";
}

/* Bell -------------------------------------------------------------------------- */

/**
 * The unread count in the top bar. It refreshes every minute while the tab is
 * visible, when the tab becomes visible again, and at once when this tab reads
 * notifications.
 */
export function NotificationBell() {
  const [unread, setUnread] = useState<number | null>(null);

  useEffect(() => {
    let controller: AbortController | null = null;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      void getUnreadCount(current.signal)
        .then((count) => {
          if (!current.signal.aborted) setUnread(count);
        })
        .catch(() => undefined); // The count is a hint; the inbox explains errors.
    };
    const changed = (event: Event) => setUnread((event as CustomEvent<number>).detail);
    refresh();
    const timer = window.setInterval(refresh, POLL_MILLISECONDS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(UNREAD_CHANGED_EVENT, changed);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(UNREAD_CHANGED_EVENT, changed);
    };
  }, []);

  const label = unread ? `Notifications, ${unread > 99 ? "more than 99" : unread} unread` : "Notifications";
  return (
    <Link aria-label={label} className="notification-bell" href="/app/notifications" title={label}>
      <svg aria-hidden="true" fill="none" height="20" viewBox="0 0 24 24" width="20">
        <path
          d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
      {unread ? (
        <span aria-hidden="true" className="notification-bell-count">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

/* Inbox ------------------------------------------------------------------------- */

export function NotificationsScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [state, setState] = useState<{ filter: string; items?: InboxItem[]; unread?: number; error?: string } | null>(null);
  const [actionError, setActionError] = useState("");
  const [liveMessage, setLiveMessage] = useState("");
  const current = state?.filter === filter ? state : null;

  const load = useCallback((signal: AbortSignal, which: "all" | "unread") => {
    void listInbox(signal, which === "unread")
      .then(({ items, unread }) => {
        if (signal.aborted) return;
        setState({ filter: which, items, unread });
        announceUnreadCount(unread);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setState({ filter: which, error: loadError(error) });
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal, filter);
    return () => controller.abort();
  }, [filter, load]);

  const markLocally = (ids: string[] | "all", unread: number) => {
    const now = new Date().toISOString();
    setState((previous) =>
      previous?.items
        ? {
            ...previous,
            unread,
            items: previous.items.map((item) =>
              ids === "all" || ids.includes(item.id) ? { ...item, readAt: item.readAt ?? now } : item,
            ),
          }
        : previous,
    );
    announceUnreadCount(unread);
  };

  async function markRead(item: InboxItem) {
    setActionError("");
    try {
      markLocally([item.id], await markNotificationRead(item.id));
      setLiveMessage("Marked as read.");
    } catch (error) {
      setActionError(loadError(error) === SIGNED_OUT_MESSAGE ? SIGNED_OUT_MESSAGE : "We could not update the notification. Please try again.");
    }
  }

  async function markAll() {
    setActionError("");
    try {
      markLocally("all", await markAllNotificationsRead());
      setLiveMessage("All notifications marked as read.");
    } catch (error) {
      setActionError(loadError(error) === SIGNED_OUT_MESSAGE ? SIGNED_OUT_MESSAGE : "We could not update your notifications. Please try again.");
    }
  }

  async function open(item: InboxItem) {
    if (!item.readAt) {
      // Opening still works if marking fails; the item stays unread.
      await markNotificationRead(item.id).then(announceUnreadCount).catch(() => undefined);
    }
    openNotificationLink(item, (path) => router.push(path));
  }

  const items = current?.items ?? [];
  const unread = current?.unread ?? 0;

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">ACCOUNT · NOTIFICATIONS</p>
          <h1>Notifications</h1>
          <p className="workspace-page-description">
            Updates from every church you belong to. Choose which ones are also emailed in{" "}
            <Link href="/app/security#security-email-preferences-title">Account security</Link>.
          </p>
        </div>
        {unread > 0 ? (
          <button className="workspace-select-button" onClick={() => void markAll()} type="button">
            Mark all as read
          </button>
        ) : null}
      </div>
      <p aria-live="polite" className="visually-hidden">{liveMessage}</p>

      <div aria-label="Which notifications" className="event-period" role="group">
        {(["all", "unread"] as const).map((value) => (
          <button
            aria-pressed={filter === value}
            className={`event-period-button${filter === value ? " event-period-button-active" : ""}`}
            key={value}
            onClick={() => setFilter(value)}
            type="button"
          >
            {value === "all" ? "All" : "Unread"}
          </button>
        ))}
      </div>

      {actionError ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Not updated</strong>
          <span>{actionError}</span>
          {actionError === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
        </div>
      ) : null}

      {current?.error ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Notifications unavailable</strong>
          <span>{current.error}</span>
          {current.error === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
        </div>
      ) : !current ? (
        <p className="workspace-loading" role="status">Loading notifications…</p>
      ) : items.length === 0 ? (
        <p className="workspace-empty-panel">
          {filter === "unread" ? "You are all caught up." : "No notifications yet. Updates about your church will appear here."}
        </p>
      ) : (
        <ul className="notification-list">
          {items.map((item) => {
            const link = safeNotificationLink(item.link);
            const isUnread = !item.readAt;
            const content = (
              <>
                <span className="notification-item-head">
                  {isUnread ? <span className="notification-dot"><span className="visually-hidden">Unread: </span></span> : null}
                  <strong>{item.title}</strong>
                </span>
                {item.body ? <span className="notification-body">{item.body.length > 280 ? `${item.body.slice(0, 279)}…` : item.body}</span> : null}
                <span className="notification-meta">
                  {CATEGORY_LABEL[item.category] ?? "Update"}
                  {item.organizationName ? ` · ${item.organizationName}` : ""} · {formatDateTime(item.createdAt)}
                </span>
              </>
            );
            return (
              <li className={`workspace-panel notification-item${isUnread ? " notification-item-unread" : ""}`} key={item.id}>
                {link ? (
                  <a
                    className="notification-link"
                    href={link}
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                      event.preventDefault();
                      void open(item);
                    }}
                  >
                    {content}
                  </a>
                ) : (
                  <div className="notification-link">{content}</div>
                )}
                {isUnread ? (
                  <button
                    aria-label={`Mark "${item.title}" as read`}
                    className="workspace-select-button notification-mark"
                    onClick={() => void markRead(item)}
                    type="button"
                  >
                    Mark read
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/* Email preferences (Account security) ------------------------------------------- */

export function EmailPreferencesSection() {
  const [stored, setStored] = useState<EmailPreferences | null>(null);
  const [value, setValue] = useState<EmailPreferences | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void getEmailPreferences(controller.signal)
      .then((preferences) => {
        if (controller.signal.aborted) return;
        setStored(preferences);
        setValue(preferences);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, []);

  const changed = Boolean(stored && value && (stored.announcementEmails !== value.announcementEmails || stored.eventEmails !== value.eventEmails));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!value) return;
    setIsSaving(true);
    setNotice(null);
    try {
      const saved = await saveEmailPreferences(value);
      setStored(saved);
      setValue(saved);
      setNotice({ tone: "success", text: "Email preferences saved." });
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof CommunicationsApiError && error.status === 401
            ? SIGNED_OUT_MESSAGE
            : "We could not save your email preferences. Please try again.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="security-email-preferences-title" className="workspace-panel workspace-security-section">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="security-email-preferences-title">Notification emails</h2>
          <p>
            Every update appears in <Link href="/app/notifications">Notifications</Link>. Choose which ones are also emailed.
            Security messages are always emailed.
          </p>
        </div>
      </div>
      {loadFailed ? (
        <div className="workspace-inline-notice" role="alert">
          <span>We could not load your email preferences. Reload the page to try again.</span>
        </div>
      ) : !value ? (
        <p className="workspace-loading" role="status">Loading email preferences…</p>
      ) : (
        <form className="workflow-form" onSubmit={save}>
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend className="visually-hidden">Emails to receive</legend>
            <label className="workflow-checkbox" htmlFor="email-preference-announcements">
              <input
                checked={value.announcementEmails}
                id="email-preference-announcements"
                onChange={(event) => {
                  const announcementEmails = event.target.checked;
                  setValue((previous) => (previous ? { ...previous, announcementEmails } : previous));
                  setNotice(null);
                }}
                type="checkbox"
              />
              <span>Announcements, when the sender chooses to email them</span>
            </label>
            <label className="workflow-checkbox" htmlFor="email-preference-events">
              <input
                checked={value.eventEmails}
                id="email-preference-events"
                onChange={(event) => {
                  const eventEmails = event.target.checked;
                  setValue((previous) => (previous ? { ...previous, eventEmails } : previous));
                  setNotice(null);
                }}
                type="checkbox"
              />
              <span>Event cancellations</span>
            </label>
          </fieldset>
          <div className="workflow-form-footer">
            <button className="workspace-primary-button" disabled={isSaving || !changed} type="submit">
              {isSaving ? "Saving…" : "Save email preferences"}
            </button>
          </div>
        </form>
      )}
      {notice ? (
        <div
          className={`workspace-inline-notice${notice.tone === "success" ? " workspace-inline-notice-success" : ""}`}
          role={notice.tone === "error" ? "alert" : "status"}
        >
          <span>{notice.text}</span>
          {notice.text === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
        </div>
      ) : null}
    </section>
  );
}
