"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  cancelEvent,
  createEvent,
  duplicateEvent,
  eventChangeError,
  eventLoadError,
  formatEventDate,
  formatEventTime,
  getEvent,
  listEvents,
  localDate,
  publishEvent,
  SIGNED_OUT_MESSAGE,
  updateEvent,
  type ChurchEvent,
  type ChurchEventDetail,
  type Creatable,
  type EventInput,
} from "./events-api";
import { getActiveOrganizationId } from "./members-api";
import { useOrganizationPermissions } from "./organization-permissions";
import { SignInAgainLink } from "./sign-in-again-link";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

const STATUS_LABEL = { DRAFT: "Draft", PUBLISHED: "Published", CANCELLED: "Cancelled" } as const;

function Heading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">ACTIVITIES · EVENTS</p>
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
        <Link href="/organizations">Choose an organization</Link> to see its events.
      </span>
    </div>
  );
}

function StatusBadge({ status }: { status: ChurchEvent["status"] }) {
  if (status === "PUBLISHED") return null;
  return <span className={`workspace-status event-status-${status.toLowerCase()}`}>{STATUS_LABEL[status]}</span>;
}

function AudienceBadge({ event }: { event: ChurchEvent }) {
  return (
    <span className="workspace-status event-audience">
      {event.ministry ? event.ministry.name : "Whole church"}
    </span>
  );
}

/* List ----------------------------------------------------------------------- */

export function EventsScreen() {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId);
  const [period, setPeriod] = useState<"upcoming" | "past">("upcoming");
  const range = period === "upcoming" ? { from: localDate(0), to: localDate(365) } : { from: localDate(-365), to: localDate(-1) };
  const key = organizationId ? `${organizationId}:${range.from}:${range.to}` : null;
  const [state, setState] = useState<{ key: string; items?: ChurchEvent[]; creatable?: Creatable; error?: string } | null>(null);
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void listEvents(organizationId, range.from, range.to, controller.signal)
      .then(({ items, creatable }) => {
        if (!controller.signal.aborted) setState({ key, items, creatable });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: eventLoadError(error) });
      });
    return () => controller.abort();
  }, [key, organizationId, range.from, range.to]);

  const membersView = permissions !== null && !permissions.includes("event.read") && permissions.includes("event.read.own");
  const canCreate = Boolean(current?.creatable && (current.creatable.churchWide || current.creatable.ministries.length > 0));
  const items = period === "past" ? [...(current?.items ?? [])].reverse() : current?.items ?? [];
  const byDate = items.reduce<Array<{ date: string; events: ChurchEvent[] }>>((groups, event) => {
    const last = groups.at(-1);
    if (last?.date === event.startsOn) last.events.push(event);
    else groups.push({ date: event.startsOn, events: [event] });
    return groups;
  }, []);

  return (
    <>
      <Heading
        title="Events"
        description={membersView ? "Events for the whole church and for the ministries you take part in." : "Plan, publish and follow church and ministry events."}
        action={
          canCreate ? (
            <Link className="workspace-primary-button" href="/app/events/new">
              <span aria-hidden="true">+</span> New event
            </Link>
          ) : undefined
        }
      />
      {!organizationId ? (
        <NoOrganization />
      ) : (
        <>
          <div aria-label="Which events" className="event-period" role="group">
            {(["upcoming", "past"] as const).map((value) => (
              <button
                aria-pressed={period === value}
                className={`event-period-button${period === value ? " event-period-button-active" : ""}`}
                key={value}
                onClick={() => setPeriod(value)}
                type="button"
              >
                {value === "upcoming" ? "Upcoming" : "Past"}
              </button>
            ))}
          </div>
          {current?.error ? (
            <Notice alert message={current.error} title="Events unavailable" />
          ) : !current ? (
            <p className="workspace-loading" role="status">Loading events…</p>
          ) : byDate.length === 0 ? (
            <p className="workspace-empty-panel">
              {period === "upcoming"
                ? canCreate
                  ? "No upcoming events. Create one to start planning."
                  : "No upcoming events yet."
                : "No events in the past year."}
            </p>
          ) : (
            <div className="event-days">
              {byDate.map(({ date, events }) => (
                <section aria-label={formatEventDate(date)} className="event-day" key={date}>
                  <h2 className="event-day-title">{formatEventDate(date)}</h2>
                  <ul className="event-list">
                    {events.map((event) => (
                      <li key={event.id}>
                        <Link
                          className={`workspace-panel event-card${event.status === "CANCELLED" ? " event-card-cancelled" : ""}`}
                          href={`/app/events/${event.id}`}
                        >
                          <span aria-hidden="true" className="event-date-block">
                            <strong>{Number(event.startsOn.slice(8, 10))}</strong>
                            <small>
                              {new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" })
                                .format(new Date(`${event.startsOn}T00:00:00Z`))
                                .toUpperCase()}
                            </small>
                          </span>
                          <span className="event-card-copy">
                            <strong>{event.title}</strong>
                            <span>
                              {formatEventTime(event)}
                              {event.venue ? ` · ${event.venue}` : ""}
                            </span>
                          </span>
                          <span className="event-card-badges">
                            <StatusBadge status={event.status} />
                            <AudienceBadge event={event} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p className="workspace-preview-footnote">Times are shown in {items[0]?.timeZone}.</p>
            </div>
          )}
        </>
      )}
    </>
  );
}

/* Shared form ------------------------------------------------------------------ */

const emptyInput = (): EventInput => ({
  title: "",
  description: null,
  venue: null,
  startsOn: localDate(7),
  startTime: "09:00",
  endsOn: localDate(7),
  endTime: "11:00",
});

/**
 * `onChange` receives an updater, so quick successive edits each start from
 * the latest values instead of overwriting one another.
 */
function EventFields({
  value,
  onChange,
  idPrefix,
}: {
  value: EventInput;
  onChange: (update: (previous: EventInput) => EventInput) => void;
  idPrefix: string;
}) {
  const set = (field: keyof EventInput) => (event: { target: { value: string } }) => {
    const entered = event.target.value;
    onChange((previous) => {
      const next = { ...previous, [field]: entered };
      // Moving the start date carries a same-day end date along.
      if (field === "startsOn" && previous.endsOn === previous.startsOn) next.endsOn = entered;
      return next;
    });
  };
  return (
    <div className="workflow-fields-grid">
      <label className="workflow-field workflow-field-wide" htmlFor={`${idPrefix}-title`}>
        <span>Title <b aria-hidden="true">*</b></span>
        <input id={`${idPrefix}-title`} maxLength={150} minLength={2} onChange={set("title")} required value={value.title} />
      </label>
      <label className="workflow-field" htmlFor={`${idPrefix}-starts-on`}>
        <span>Starts on</span>
        <input id={`${idPrefix}-starts-on`} onChange={set("startsOn")} required type="date" value={value.startsOn} />
      </label>
      <label className="workflow-field" htmlFor={`${idPrefix}-start-time`}>
        <span>Start time</span>
        <input id={`${idPrefix}-start-time`} onChange={set("startTime")} required type="time" value={value.startTime} />
      </label>
      <label className="workflow-field" htmlFor={`${idPrefix}-ends-on`}>
        <span>Ends on</span>
        <input id={`${idPrefix}-ends-on`} onChange={set("endsOn")} required type="date" value={value.endsOn} />
      </label>
      <label className="workflow-field" htmlFor={`${idPrefix}-end-time`}>
        <span>End time</span>
        <input id={`${idPrefix}-end-time`} onChange={set("endTime")} required type="time" value={value.endTime} />
      </label>
      <label className="workflow-field workflow-field-wide" htmlFor={`${idPrefix}-venue`}>
        <span>Venue</span>
        <input id={`${idPrefix}-venue`} maxLength={200} onChange={set("venue")} placeholder="For example, Main hall" value={value.venue ?? ""} />
      </label>
      <label className="workflow-field workflow-field-wide" htmlFor={`${idPrefix}-description`}>
        <span>Description</span>
        <textarea id={`${idPrefix}-description`} maxLength={4000} onChange={set("description")} rows={4} value={value.description ?? ""} />
      </label>
    </div>
  );
}

const clean = (input: EventInput): EventInput => ({
  ...input,
  title: input.title.trim(),
  description: input.description?.trim() || null,
  venue: input.venue?.trim() || null,
});

const timingProblem = (input: EventInput) =>
  `${input.endsOn}T${input.endTime}` <= `${input.startsOn}T${input.startTime}` ? "The event must end after it starts." : "";

/* Create --------------------------------------------------------------------- */

export function EventCreateScreen() {
  const organizationId = useOrganizationId();
  const router = useRouter();
  const [creatable, setCreatable] = useState<{ key: string; value?: Creatable; error?: string } | null>(null);
  const [input, setInput] = useState<EventInput>(emptyInput);
  const [audience, setAudience] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const current = organizationId && creatable?.key === organizationId ? creatable : null;

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    const today = localDate(0);
    void listEvents(organizationId, today, today, controller.signal)
      .then(({ creatable: value }) => {
        if (controller.signal.aborted) return;
        setCreatable({ key: organizationId, value });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setCreatable({ key: organizationId, error: eventLoadError(caught) });
      });
    return () => controller.abort();
  }, [organizationId]);

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/events">← Back to events</Link>
    </div>
  );
  const heading = <Heading title="New event" description="Events start as drafts; publish when the details are ready." />;
  if (!organizationId) return (<>{backlink}{heading}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}{heading}<Notice alert message={current.error} title="Events unavailable" /></>);
  if (!current?.value) return (<>{backlink}{heading}<p className="workspace-loading" role="status">Checking your access…</p></>);
  const options = [
    ...(current.value.churchWide ? [{ value: "CHURCH", label: "Whole church" }] : []),
    ...current.value.ministries.map(({ id, name }) => ({ value: id, label: `${name} (ministry)` })),
  ];
  if (options.length === 0) {
    return (<>{backlink}{heading}<Notice message="Administrators, Pastors and ministry leaders plan events." title="Not available for your role" /></>);
  }
  const chosen = audience || options[0].value;
  const problem = timingProblem(input);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!organizationId || problem) return;
    setIsSaving(true);
    setError("");
    try {
      const created = await createEvent(organizationId, {
        ...clean(input),
        ...(chosen === "CHURCH" ? { audience: "CHURCH" as const } : { audience: "MINISTRY" as const, ministryId: chosen }),
      });
      router.push(`/app/events/${created.id}`);
    } catch (caught) {
      setError(eventChangeError(caught));
      setIsSaving(false);
    }
  }

  return (
    <>
      {backlink}
      {heading}
      <form className="workspace-panel workflow-form" onSubmit={save}>
        <fieldset className="workflow-fieldset" disabled={isSaving}>
          <legend>Event</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field workflow-field-wide" htmlFor="event-audience">
              <span>Who is it for?</span>
              <select id="event-audience" onChange={(e) => setAudience(e.target.value)} value={chosen}>
                {options.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
          <EventFields idPrefix="event" onChange={setInput} value={input} />
        </fieldset>
        {problem ? <p className="workflow-field-help" role="alert">{problem}</p> : null}
        {error ? <Notice alert message={error} title="Not saved" /> : null}
        <div className="workflow-form-footer">
          <Link className="workflow-cancel-link" href="/app/events">Cancel</Link>
          <button className="workspace-primary-button" disabled={isSaving || input.title.trim().length < 2 || Boolean(problem)} type="submit">
            {isSaving ? "Saving…" : "Save draft"}
          </button>
        </div>
      </form>
    </>
  );
}

/* Detail --------------------------------------------------------------------- */

export function EventDetailScreen({ eventId }: { eventId: string }) {
  const organizationId = useOrganizationId();
  const router = useRouter();
  const [state, setState] = useState<{ key: string; event?: ChurchEventDetail; error?: string } | null>(null);
  const [mode, setMode] = useState<"view" | "edit" | "publish" | "cancel">("view");
  const [draft, setDraft] = useState<EventInput | null>(null);
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const actionsRef = useRef<HTMLDivElement>(null);
  const key = organizationId ? `${organizationId}:${eventId}` : null;
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getEvent(organizationId, eventId, controller.signal)
      .then((event) => {
        if (!controller.signal.aborted) setState({ key, event });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: eventLoadError(caught) });
      });
    return () => controller.abort();
  }, [eventId, key, organizationId]);

  // Return focus to the actions when a confirmation or edit closes.
  const returnFocus = useRef(false);
  useEffect(() => {
    if (mode === "view" && returnFocus.current) {
      returnFocus.current = false;
      actionsRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [mode]);

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/events">← Back to events</Link>
    </div>
  );
  if (!organizationId) return (<>{backlink}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}<Notice alert message={current.error} title="Event unavailable" /></>);
  if (!current?.event || !key) return (<>{backlink}<p className="workspace-loading" role="status">Loading event…</p></>);
  const event = current.event;

  const close = () => {
    returnFocus.current = true;
    setMode("view");
    setError("");
  };

  async function run(action: () => Promise<ChurchEventDetail>, message: string) {
    setIsSaving(true);
    setError("");
    try {
      const next = await action();
      setState({ key: key!, event: next });
      setAnnouncement(message);
      close();
    } catch (caught) {
      setError(eventChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  async function saveEdit(formEvent: FormEvent) {
    formEvent.preventDefault();
    if (!draft || !organizationId) return;
    const next = clean(draft);
    const changes: Partial<EventInput> = {};
    (Object.keys(next) as Array<keyof EventInput>).forEach((field) => {
      if ((next[field] ?? null) !== (event[field] ?? null)) (changes as Record<string, unknown>)[field] = next[field];
    });
    await run(() => updateEvent(organizationId, event.id, changes), "Event details saved.");
  }

  async function duplicate() {
    if (!organizationId) return;
    setIsSaving(true);
    setError("");
    try {
      const copy = await duplicateEvent(organizationId, event.id);
      router.push(`/app/events/${copy.id}`);
    } catch (caught) {
      setError(eventChangeError(caught));
      setIsSaving(false);
    }
  }

  const editProblem = draft ? timingProblem(draft) : "";

  return (
    <>
      {backlink}
      <Heading
        title={event.title}
        description={`${formatEventDate(event.startsOn)} · ${formatEventTime(event)} (${event.timeZone})`}
        action={
          <span className="event-card-badges">
            <StatusBadge status={event.status} />
            <AudienceBadge event={event} />
          </span>
        }
      />
      <p aria-live="polite" className="visually-hidden">{announcement}</p>

      {event.status === "CANCELLED" ? (
        <Notice message={`Reason: ${event.cancelReason ?? "Not given"}.`} title="This event was cancelled" />
      ) : event.status === "DRAFT" ? (
        <Notice message="Only staff who plan or oversee events can see it until it is published." title="Draft" />
      ) : null}

      <section aria-labelledby="event-details-title" className="workspace-panel workspace-list-panel ministry-panel">
        <div className="workspace-list-toolbar">
          <div>
            <h2 id="event-details-title">Details</h2>
            <p>{event.ministry ? `For the ${event.ministry.name} ministry.` : "For the whole church."}</p>
          </div>
          {event.canManage && mode === "view" ? (
            <div className="ministry-actions" ref={actionsRef}>
              <button
                className="workspace-select-button"
                onClick={() => {
                  setDraft({
                    title: event.title,
                    description: event.description,
                    venue: event.venue,
                    startsOn: event.startsOn,
                    startTime: event.startTime,
                    endsOn: event.endsOn,
                    endTime: event.endTime,
                  });
                  setMode("edit");
                }}
                type="button"
              >
                Edit
              </button>
              <button className="workspace-select-button" disabled={isSaving} onClick={() => void duplicate()} type="button">
                Duplicate
              </button>
              {event.status === "DRAFT" ? (
                <button className="workspace-primary-button" onClick={() => setMode("publish")} type="button">Publish</button>
              ) : null}
              <button className="workspace-danger-button" onClick={() => setMode("cancel")} type="button">Cancel event</button>
            </div>
          ) : null}
        </div>

        {mode === "edit" && draft ? (
          <form className="workflow-form event-edit-form" onSubmit={saveEdit}>
            <fieldset className="workflow-fieldset" disabled={isSaving}>
              <legend className="visually-hidden">Event details</legend>
              <EventFields idPrefix="event-edit" onChange={(update) => setDraft((previous) => (previous ? update(previous) : previous))} value={draft} />
            </fieldset>
            {editProblem ? <p className="workflow-field-help" role="alert">{editProblem}</p> : null}
            <div className="workflow-form-footer">
              <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Discard changes</button>
              <button className="workspace-primary-button" disabled={isSaving || Boolean(editProblem) || draft.title.trim().length < 2} type="submit">
                {isSaving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="event-facts">
            <div><dt>When</dt><dd>{formatEventDate(event.startsOn)} · {formatEventTime(event)}</dd></div>
            <div><dt>Where</dt><dd>{event.venue ?? "Not set"}</dd></div>
            <div><dt>Status</dt><dd>{STATUS_LABEL[event.status]}</dd></div>
            {event.description ? <div className="event-facts-wide"><dt>About</dt><dd>{event.description}</dd></div> : null}
          </dl>
        )}

        {mode === "publish" ? (
          <div aria-describedby="event-publish-text" aria-labelledby="event-publish-title" className="ministry-confirm event-confirm" role="alertdialog">
            <strong id="event-publish-title">Publish {event.title}?</strong>
            <p id="event-publish-text">
              {event.ministry
                ? `Members taking part in ${event.ministry.name} will see it.`
                : "Every member of the church will see it."}{" "}
              A published event can still be edited or cancelled, but not returned to draft.
            </p>
            <div className="ministry-actions">
              <button autoFocus className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Not yet</button>
              <button
                className="workspace-primary-button"
                disabled={isSaving}
                onClick={() => void run(() => publishEvent(organizationId, event.id), "Event published.")}
                type="button"
              >
                {isSaving ? "Publishing…" : "Publish event"}
              </button>
            </div>
          </div>
        ) : null}

        {mode === "cancel" ? (
          <form
            aria-labelledby="event-cancel-title"
            className="ministry-confirm"
            onSubmit={(formEvent) => {
              formEvent.preventDefault();
              void run(() => cancelEvent(organizationId, event.id, reason.trim()), "Event cancelled.");
            }}
            role="alertdialog"
          >
            <strong id="event-cancel-title">Cancel {event.title}?</strong>
            <p>Cancelling is final. Anyone who could see the event will see that it was cancelled, and why.</p>
            <label className="workflow-field" htmlFor="event-cancel-reason">
              <span>Reason</span>
              <input
                autoFocus
                id="event-cancel-reason"
                maxLength={500}
                minLength={3}
                onChange={(e) => setReason(e.target.value)}
                required
                value={reason}
              />
            </label>
            <div className="ministry-actions">
              <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Keep event</button>
              <button className="workspace-danger-button" disabled={isSaving || reason.trim().length < 3} type="submit">
                {isSaving ? "Cancelling…" : "Cancel event"}
              </button>
            </div>
          </form>
        ) : null}
        {error ? <Notice alert message={error} title="Not saved" /> : null}
      </section>
    </>
  );
}
