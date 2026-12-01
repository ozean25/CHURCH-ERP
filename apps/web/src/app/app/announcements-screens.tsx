"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  announcementChangeError,
  announcementLoadError,
  createAnnouncement,
  formatDateTime,
  getAnnouncement,
  listAnnouncements,
  publishAnnouncement,
  SIGNED_OUT_MESSAGE,
  updateAnnouncement,
  withdrawAnnouncement,
  type Announcement,
  type AnnouncementCreatable,
  type AnnouncementDetail,
  type AnnouncementInput,
} from "./communications-api";
import { getActiveOrganizationId } from "./members-api";
import { useOrganizationPermissions } from "./organization-permissions";
import { SignInAgainLink } from "./sign-in-again-link";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

const STATUS_LABEL = { DRAFT: "Draft", PUBLISHED: "Published", WITHDRAWN: "Withdrawn" } as const;
const TITLE_MIN = 2;

function Heading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">COMMUNICATION · ANNOUNCEMENTS</p>
        <h1>{title}</h1>
        <p className="workspace-page-description">{description}</p>
      </div>
      {action}
    </div>
  );
}

function Notice({ title, message, alert = false }: { title: string; message: string; alert?: boolean }) {
  return (
    <div className="workspace-inline-notice" role={alert ? "alert" : "status"}>
      <strong>{title}</strong>
      <span>{message}</span>
      {message === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
    </div>
  );
}

function NoOrganization() {
  return (
    <div className="workspace-inline-notice" role="status">
      <strong>No organization selected</strong>
      <span>
        <Link href="/organizations">Choose an organization</Link> to see its announcements.
      </span>
    </div>
  );
}

function audienceLabel(announcement: Pick<Announcement, "audience" | "ministry">) {
  if (announcement.audience === "STAFF") return "Staff only";
  if (announcement.audience === "MINISTRY") return announcement.ministry?.name ?? "Ministry";
  return "Whole church";
}

function Badges({ announcement }: { announcement: Announcement }) {
  return (
    <span className="event-card-badges">
      {announcement.status !== "PUBLISHED" ? (
        <span className={`workspace-status announcement-status-${announcement.status.toLowerCase()}`}>
          {STATUS_LABEL[announcement.status]}
        </span>
      ) : null}
      <span className="workspace-status event-audience">{audienceLabel(announcement)}</span>
    </span>
  );
}

const backlink = (
  <div className="workflow-backlink">
    <Link href="/app/announcements">← Back to announcements</Link>
  </div>
);

/* List ----------------------------------------------------------------------- */

export function AnnouncementsScreen() {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId);
  const [state, setState] = useState<{ key: string; items?: Announcement[]; creatable?: AnnouncementCreatable; error?: string } | null>(null);
  const current = organizationId && state?.key === organizationId ? state : null;

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    void listAnnouncements(organizationId, controller.signal)
      .then(({ items, creatable }) => {
        if (!controller.signal.aborted) setState({ key: organizationId, items, creatable });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key: organizationId, error: announcementLoadError(error) });
      });
    return () => controller.abort();
  }, [organizationId]);

  const membersView =
    permissions !== null && !permissions.includes("announcement.read") && permissions.includes("announcement.read.own");
  const creatable = current?.creatable;
  const canCreate = Boolean(creatable && (creatable.churchWide || creatable.staff || creatable.ministries.length > 0));
  const items = current?.items ?? [];
  const drafts = items.filter(({ status }) => status === "DRAFT");
  const published = items.filter(({ status }) => status !== "DRAFT");

  const list = (entries: Announcement[]) => (
    <ul className="announcement-list">
      {entries.map((announcement) => (
        <li key={announcement.id}>
          <Link
            className={`workspace-panel announcement-card${announcement.status === "WITHDRAWN" ? " announcement-card-withdrawn" : ""}`}
            href={`/app/announcements/${announcement.id}`}
          >
            <span className="announcement-card-head">
              <strong>{announcement.title}</strong>
              <Badges announcement={announcement} />
            </span>
            {announcement.excerpt ? <span className="announcement-excerpt">{announcement.excerpt}</span> : null}
            <span className="announcement-meta">
              {announcement.publishedAt ? `Published ${formatDateTime(announcement.publishedAt)}` : `Drafted ${formatDateTime(announcement.createdAt)}`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <Heading
        title="Announcements"
        description={
          membersView
            ? "News for the whole church and for the ministries you take part in."
            : "Write, publish and follow church, ministry and staff announcements."
        }
        action={
          canCreate ? (
            <Link className="workspace-primary-button" href="/app/announcements/new">
              <span aria-hidden="true">+</span> New announcement
            </Link>
          ) : undefined
        }
      />
      {!organizationId ? (
        <NoOrganization />
      ) : current?.error ? (
        <Notice alert message={current.error} title="Announcements unavailable" />
      ) : !current ? (
        <p className="workspace-loading" role="status">Loading announcements…</p>
      ) : items.length === 0 ? (
        <p className="workspace-empty-panel">
          {canCreate ? "No announcements yet. Write one to share news with your church." : "No announcements yet."}
        </p>
      ) : (
        <div className="announcement-sections">
          {drafts.length > 0 ? (
            <section aria-labelledby="announcement-drafts-title">
              <h2 className="event-day-title" id="announcement-drafts-title">Drafts</h2>
              {list(drafts)}
            </section>
          ) : null}
          {published.length > 0 ? (
            <section aria-labelledby="announcement-published-title">
              <h2 className="event-day-title" id="announcement-published-title">Published</h2>
              {list(published)}
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}

/* Shared fields ---------------------------------------------------------------- */

function AnnouncementFields({
  value,
  onChange,
  idPrefix,
}: {
  value: AnnouncementInput;
  onChange: (update: (previous: AnnouncementInput) => AnnouncementInput) => void;
  idPrefix: string;
}) {
  return (
    <div className="workflow-fields-grid">
      <label className="workflow-field workflow-field-wide" htmlFor={`${idPrefix}-title`}>
        <span>Title <b aria-hidden="true">*</b></span>
        <input
          id={`${idPrefix}-title`}
          maxLength={150}
          minLength={TITLE_MIN}
          onChange={(event) => {
            const title = event.target.value;
            onChange((previous) => ({ ...previous, title }));
          }}
          required
          value={value.title}
        />
      </label>
      <label className="workflow-field workflow-field-wide" htmlFor={`${idPrefix}-body`}>
        <span>Message <b aria-hidden="true">*</b></span>
        <textarea
          id={`${idPrefix}-body`}
          maxLength={10000}
          onChange={(event) => {
            const body = event.target.value;
            onChange((previous) => ({ ...previous, body }));
          }}
          required
          rows={8}
          value={value.body}
        />
      </label>
      <label className="workflow-checkbox workflow-field-wide" htmlFor={`${idPrefix}-email`}>
        <input
          checked={value.emailRequested}
          id={`${idPrefix}-email`}
          onChange={(event) => {
            const emailRequested = event.target.checked;
            onChange((previous) => ({ ...previous, emailRequested }));
          }}
          type="checkbox"
        />
        <span>Also send by email when published (people who turned announcement emails off are not emailed)</span>
      </label>
    </div>
  );
}

const isComplete = (input: AnnouncementInput) => input.title.trim().length >= TITLE_MIN && input.body.trim().length > 0;

/* Create ----------------------------------------------------------------------- */

export function AnnouncementCreateScreen() {
  const organizationId = useOrganizationId();
  const router = useRouter();
  const [creatable, setCreatable] = useState<{ key: string; value?: AnnouncementCreatable; error?: string } | null>(null);
  const [input, setInput] = useState<AnnouncementInput>({ title: "", body: "", emailRequested: false });
  const [audience, setAudience] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const current = organizationId && creatable?.key === organizationId ? creatable : null;

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    void listAnnouncements(organizationId, controller.signal)
      .then(({ creatable: value }) => {
        if (!controller.signal.aborted) setCreatable({ key: organizationId, value });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setCreatable({ key: organizationId, error: announcementLoadError(caught) });
      });
    return () => controller.abort();
  }, [organizationId]);

  const heading = <Heading title="New announcement" description="Announcements start as drafts; publish when the message is ready." />;
  if (!organizationId) return (<>{backlink}{heading}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}{heading}<Notice alert message={current.error} title="Announcements unavailable" /></>);
  if (!current?.value) return (<>{backlink}{heading}<p className="workspace-loading" role="status">Checking your access…</p></>);
  const options = [
    ...(current.value.churchWide ? [{ value: "CHURCH", label: "Whole church" }] : []),
    ...(current.value.staff ? [{ value: "STAFF", label: "Staff only" }] : []),
    ...current.value.ministries.map(({ id, name }) => ({ value: id, label: `${name} (ministry)` })),
  ];
  if (options.length === 0) {
    return (
      <>
        {backlink}
        {heading}
        <Notice message="Administrators, Pastors, Communications Officers and ministry leaders write announcements." title="Not available for your role" />
      </>
    );
  }
  const chosen = audience || options[0].value;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!organizationId || !isComplete(input)) return;
    setIsSaving(true);
    setError("");
    try {
      const created = await createAnnouncement(organizationId, {
        title: input.title.trim(),
        body: input.body.trim(),
        emailRequested: input.emailRequested,
        ...(chosen === "CHURCH" || chosen === "STAFF"
          ? { audience: chosen }
          : { audience: "MINISTRY" as const, ministryId: chosen }),
      });
      router.push(`/app/announcements/${created.id}`);
    } catch (caught) {
      setError(announcementChangeError(caught));
      setIsSaving(false);
    }
  }

  return (
    <>
      {backlink}
      {heading}
      <form className="workspace-panel workflow-form" onSubmit={save}>
        <fieldset className="workflow-fieldset" disabled={isSaving}>
          <legend>Announcement</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field workflow-field-wide" htmlFor="announcement-audience">
              <span>Who is it for?</span>
              <select id="announcement-audience" onChange={(event) => setAudience(event.target.value)} value={chosen}>
                {options.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
          <AnnouncementFields idPrefix="announcement" onChange={setInput} value={input} />
        </fieldset>
        {error ? <Notice alert message={error} title="Not saved" /> : null}
        <div className="workflow-form-footer">
          <Link className="workflow-cancel-link" href="/app/announcements">Cancel</Link>
          <button className="workspace-primary-button" disabled={isSaving || !isComplete(input)} type="submit">
            {isSaving ? "Saving…" : "Save draft"}
          </button>
        </div>
      </form>
    </>
  );
}

/* Detail ----------------------------------------------------------------------- */

export function AnnouncementDetailScreen({ announcementId }: { announcementId: string }) {
  const organizationId = useOrganizationId();
  const [state, setState] = useState<{ key: string; announcement?: AnnouncementDetail; error?: string } | null>(null);
  const [mode, setMode] = useState<"view" | "edit" | "publish" | "withdraw">("view");
  const [draft, setDraft] = useState<AnnouncementInput | null>(null);
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [liveMessage, setLiveMessage] = useState("");
  const actionsRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const key = organizationId ? `${organizationId}:${announcementId}` : null;
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getAnnouncement(organizationId, announcementId, controller.signal)
      .then((announcement) => {
        if (!controller.signal.aborted) setState({ key, announcement });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: announcementLoadError(caught) });
      });
    return () => controller.abort();
  }, [announcementId, key, organizationId]);

  // Return focus to the actions when a confirmation or edit closes.
  useEffect(() => {
    if (mode === "view" && returnFocus.current) {
      returnFocus.current = false;
      actionsRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [mode]);

  if (!organizationId) return (<>{backlink}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}<Notice alert message={current.error} title="Announcement unavailable" /></>);
  if (!current?.announcement || !key) return (<>{backlink}<p className="workspace-loading" role="status">Loading announcement…</p></>);
  const announcement = current.announcement;

  const close = () => {
    returnFocus.current = true;
    setMode("view");
    setError("");
  };

  async function run(action: () => Promise<AnnouncementDetail>, message: string) {
    setIsSaving(true);
    setError("");
    try {
      const next = await action();
      setState({ key: key!, announcement: next });
      setLiveMessage(message);
      close();
    } catch (caught) {
      setError(announcementChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  async function saveEdit(formEvent: FormEvent) {
    formEvent.preventDefault();
    if (!draft || !organizationId) return;
    const next = { title: draft.title.trim(), body: draft.body.trim(), emailRequested: draft.emailRequested };
    const changes: Partial<AnnouncementInput> = {};
    if (next.title !== announcement.title) changes.title = next.title;
    if (next.body !== announcement.body) changes.body = next.body;
    if (next.emailRequested !== announcement.emailRequested) changes.emailRequested = next.emailRequested;
    if (Object.keys(changes).length === 0) {
      close();
      return;
    }
    await run(() => updateAnnouncement(organizationId, announcement.id, changes), "Announcement saved.");
  }

  const reach =
    announcement.audience === "STAFF"
      ? "Staff of this church"
      : announcement.audience === "MINISTRY"
        ? `People taking part in ${announcement.ministry?.name ?? "the ministry"} and its leaders`
        : "Everyone in the church";

  return (
    <>
      {backlink}
      <Heading
        title={announcement.title}
        description={
          announcement.publishedAt
            ? `Published ${formatDateTime(announcement.publishedAt)} · ${audienceLabel(announcement)}`
            : `Draft · ${audienceLabel(announcement)}`
        }
        action={<Badges announcement={announcement} />}
      />
      <p aria-live="polite" className="visually-hidden">{liveMessage}</p>

      {announcement.status === "WITHDRAWN" ? (
        <Notice message={`Reason: ${announcement.withdrawReason ?? "Not given"}.`} title="This announcement was withdrawn" />
      ) : announcement.status === "DRAFT" ? (
        <Notice message="Only people who may write announcements can see it until it is published." title="Draft" />
      ) : null}

      <section aria-labelledby="announcement-message-title" className="workspace-panel workspace-list-panel ministry-panel">
        <div className="workspace-list-toolbar">
          <div>
            <h2 id="announcement-message-title">Message</h2>
            <p>
              {reach}
              {announcement.emailRequested ? " · also sent by email" : ""}
            </p>
          </div>
          {announcement.canManage && mode === "view" ? (
            <div className="ministry-actions" ref={actionsRef}>
              {announcement.status === "DRAFT" ? (
                <>
                  <button
                    className="workspace-select-button"
                    onClick={() => {
                      setDraft({ title: announcement.title, body: announcement.body, emailRequested: announcement.emailRequested });
                      setMode("edit");
                    }}
                    type="button"
                  >
                    Edit
                  </button>
                  <button className="workspace-primary-button" onClick={() => setMode("publish")} type="button">Publish</button>
                </>
              ) : null}
              <button className="workspace-danger-button" onClick={() => setMode("withdraw")} type="button">
                {announcement.status === "DRAFT" ? "Discard draft" : "Withdraw"}
              </button>
            </div>
          ) : null}
        </div>

        {mode === "edit" && draft ? (
          <form className="workflow-form event-edit-form" onSubmit={saveEdit}>
            <fieldset className="workflow-fieldset" disabled={isSaving}>
              <legend className="visually-hidden">Announcement details</legend>
              <AnnouncementFields
                idPrefix="announcement-edit"
                onChange={(update) => setDraft((previous) => (previous ? update(previous) : previous))}
                value={draft}
              />
            </fieldset>
            <div className="workflow-form-footer">
              <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Discard changes</button>
              <button className="workspace-primary-button" disabled={isSaving || !isComplete(draft)} type="submit">
                {isSaving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        ) : (
          <div className="announcement-body">{announcement.body}</div>
        )}

        {mode === "publish" ? (
          <div aria-describedby="announcement-publish-text" aria-labelledby="announcement-publish-title" className="ministry-confirm event-confirm" role="alertdialog">
            <strong id="announcement-publish-title">Publish {announcement.title}?</strong>
            <p id="announcement-publish-text">
              {reach} will be notified
              {announcement.emailRequested ? ", and emailed unless they turned announcement emails off" : ""}. A published
              announcement cannot be edited; it can be withdrawn.
            </p>
            <div className="ministry-actions">
              <button autoFocus className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Not yet</button>
              <button
                className="workspace-primary-button"
                disabled={isSaving}
                onClick={() => void run(() => publishAnnouncement(organizationId, announcement.id), "Announcement published.")}
                type="button"
              >
                {isSaving ? "Publishing…" : "Publish announcement"}
              </button>
            </div>
          </div>
        ) : null}

        {mode === "withdraw" ? (
          <form
            aria-labelledby="announcement-withdraw-title"
            className="ministry-confirm"
            onSubmit={(formEvent) => {
              formEvent.preventDefault();
              void run(() => withdrawAnnouncement(organizationId, announcement.id, reason.trim()), "Announcement withdrawn.");
            }}
            role="alertdialog"
          >
            <strong id="announcement-withdraw-title">
              {announcement.status === "DRAFT" ? "Discard this draft?" : `Withdraw ${announcement.title}?`}
            </strong>
            <p>
              {announcement.status === "DRAFT"
                ? "The draft is kept as withdrawn and can no longer be published."
                : "Withdrawing is final. People who could see it will see that it was withdrawn, and why. Emails already sent cannot be recalled."}
            </p>
            <label className="workflow-field" htmlFor="announcement-withdraw-reason">
              <span>Reason</span>
              <input
                autoFocus
                id="announcement-withdraw-reason"
                maxLength={500}
                minLength={3}
                onChange={(event) => setReason(event.target.value)}
                required
                value={reason}
              />
            </label>
            <div className="ministry-actions">
              <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Keep it</button>
              <button className="workspace-danger-button" disabled={isSaving || reason.trim().length < 3} type="submit">
                {isSaving ? "Withdrawing…" : announcement.status === "DRAFT" ? "Discard draft" : "Withdraw announcement"}
              </button>
            </div>
          </form>
        ) : null}
        {error ? <Notice alert message={error} title="Not saved" /> : null}
      </section>
    </>
  );
}
