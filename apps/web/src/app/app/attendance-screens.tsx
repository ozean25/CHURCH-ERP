"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  attendanceChangeError,
  attendanceLoadError,
  correctAttendanceSession,
  formatLocalDate,
  getAttendanceSession,
  getAttendanceSummary,
  listAttendanceSessions,
  monthRange,
  recordAttendanceSession,
  SIGNED_OUT_MESSAGE,
  updateAttendanceMembers,
  type AttendanceHistoryEntry,
  type AttendanceSession,
  type AttendanceSessionDetail,
  type AttendanceSummary,
} from "./attendance-api";
import { getActiveOrganizationId, getMembers } from "./members-api";
import { useOrganizationPermissions } from "./organization-permissions";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

const number = (value: number) => new Intl.NumberFormat("en-GB").format(value);

function SignInLink({ message }: { message: string }) {
  return message === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null;
}

function Heading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">ACTIVITIES · ATTENDANCE</p>
        <h1>{title}</h1>
        <p className="workspace-page-description">{description}</p>
      </div>
      {action}
    </div>
  );
}

function NoOrganization() {
  return (
    <div className="workspace-inline-notice" role="status">
      <strong>No organization selected</strong>
      <span>
        <Link href="/organizations">Choose an organization</Link> to see its attendance.
      </span>
    </div>
  );
}

type PickedMember = { id: string; displayName: string };

/** Search the directory and pick members who may be marked present. */
function MemberPicker({
  organizationId,
  selected,
  excludeIds = [],
  onChange,
}: {
  organizationId: string;
  selected: PickedMember[];
  excludeIds?: string[];
  onChange: (members: PickedMember[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedMember[] | null>(null);
  const searchId = useId();

  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void getMembers(organizationId, { page: 1, pageSize: 10, query: query.trim(), status: null, signal: controller.signal })
        .then((list) => {
          if (controller.signal.aborted) return;
          setResults(
            list.items
              // Only current members can be marked (enforced by the API too).
              .filter((member) => member.status === "ACTIVE" || member.status === "INACTIVE")
              .map((member) => ({ id: member.id, displayName: member.person.displayName })),
          );
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [organizationId, query]);

  const taken = new Set([...selected.map(({ id }) => id), ...excludeIds]);
  const shown = query.trim().length < 2 ? [] : (results ?? []).filter(({ id }) => !taken.has(id));

  return (
    <div className="attendance-member-picker">
      <label className="workflow-field" htmlFor={searchId}>
        <span>Find members present</span>
        <input
          autoComplete="off"
          id={searchId}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Type at least two letters of a name or number"
          type="search"
          value={query}
        />
      </label>
      {shown.length > 0 ? (
        <ul aria-label="Matching members" className="attendance-member-list">
          {shown.map((member) => (
            <li key={member.id}>
              <span>{member.displayName}</span>
              <button className="workspace-select-button" onClick={() => onChange([...selected, member])} type="button">
                Add <span className="visually-hidden">{member.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim().length >= 2 && results !== null ? (
        <small>No matching current members.</small>
      ) : null}
      {selected.length > 0 ? (
        <ul aria-label="Members to mark present" className="attendance-member-list">
          {selected.map((member) => (
            <li key={member.id}>
              <strong>{member.displayName}</strong>
              <button
                className="workspace-select-button"
                onClick={() => onChange(selected.filter(({ id }) => id !== member.id))}
                type="button"
              >
                Remove <span className="visually-hidden">{member.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* Overview ------------------------------------------------------------------ */

export function AttendanceScreen() {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId) ?? [];
  const today = new Date();
  const [month, setMonth] = useState({ year: today.getFullYear(), index: today.getMonth() });
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [draft, setDraft] = useState({ from: "", to: "" });
  const period = custom ?? monthRange(month.year, month.index);
  const key = organizationId ? `${organizationId}:${period.from}:${period.to}` : null;
  const [state, setState] = useState<{ key: string; summary?: AttendanceSummary; sessions?: AttendanceSession[]; error?: string } | null>(null);
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void Promise.all([
      getAttendanceSummary(organizationId, period.from, period.to, controller.signal),
      listAttendanceSessions(organizationId, period.from, period.to, controller.signal),
    ])
      .then(([summary, sessions]) => {
        if (!controller.signal.aborted) setState({ key, summary, sessions });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: attendanceLoadError(error) });
      });
    return () => controller.abort();
  }, [key, organizationId, period.from, period.to]);

  const shiftMonth = (delta: number) => {
    setCustom(null);
    setMonth(({ year, index }) => {
      const next = new Date(Date.UTC(year, index + delta, 1));
      return { year: next.getUTCFullYear(), index: next.getUTCMonth() };
    });
  };

  const canRecord = permissions.includes("attendance.record");
  const label = custom ? `${formatLocalDate(custom.from)} – ${formatLocalDate(custom.to)}` : monthRange(month.year, month.index).label;

  return (
    <>
      <Heading
        title="Attendance"
        description="Headcounts and visitors for each gathering, in the organization's time zone."
        action={
          canRecord ? (
            <Link className="workspace-primary-button" href="/app/attendance/new">
              <span aria-hidden="true">+</span> Record attendance
            </Link>
          ) : undefined
        }
      />
      {!organizationId ? (
        <NoOrganization />
      ) : (
        <>
          <div aria-label="Period" className="attendance-period" role="group">
            <button aria-label="Previous month" className="workspace-select-button" onClick={() => shiftMonth(-1)} type="button">
              ←
            </button>
            <strong aria-live="polite">{label}</strong>
            <button aria-label="Next month" className="workspace-select-button" onClick={() => shiftMonth(1)} type="button">
              →
            </button>
            <form
              className="attendance-custom-range"
              onSubmit={(event) => {
                event.preventDefault();
                if (draft.from && draft.to) setCustom({ ...draft });
              }}
            >
              <label htmlFor="attendance-from">From</label>
              <input id="attendance-from" onChange={(event) => setDraft((d) => ({ ...d, from: event.target.value }))} type="date" value={draft.from} />
              <label htmlFor="attendance-to">To</label>
              <input id="attendance-to" onChange={(event) => setDraft((d) => ({ ...d, to: event.target.value }))} type="date" value={draft.to} />
              <button className="workspace-select-button" disabled={!draft.from || !draft.to} type="submit">
                Show range
              </button>
            </form>
          </div>

          {current?.error ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Attendance unavailable</strong>
              <span>{current.error}</span>
              <SignInLink message={current.error} />
            </div>
          ) : !current ? (
            <p className="workspace-loading" role="status">Loading attendance…</p>
          ) : (
            <>
              <section aria-label="Attendance summary" className="workspace-metrics-grid">
                {[
                  ["Gatherings", number(current.summary!.sessions)],
                  ["Total headcount", number(current.summary!.headcountTotal)],
                  ["Average per gathering", number(current.summary!.averageHeadcount)],
                  ["Visitors", number(current.summary!.visitorCount)],
                ].map(([title, value]) => (
                  <article className="workspace-panel workspace-metric-card" key={title}>
                    <div className="workspace-metric-top"><span>{title}</span></div>
                    <strong>{value}</strong>
                  </article>
                ))}
              </section>

              <section aria-labelledby="attendance-sessions-title" className="workspace-panel workspace-list-panel">
                <div className="workspace-list-toolbar">
                  <div>
                    <h2 id="attendance-sessions-title">Gatherings</h2>
                    <p>Times are shown in {current.summary!.timeZone}.</p>
                  </div>
                </div>
                {current.sessions!.length === 0 ? (
                  <p className="workspace-empty-panel">No attendance recorded for this period.</p>
                ) : (
                  <div className="workspace-table-scroll">
                    <table className="workspace-table workspace-table-wrap">
                      <thead>
                        <tr>
                          <th scope="col">Gathering</th>
                          <th scope="col">Date and time</th>
                          <th scope="col">Headcount</th>
                          <th scope="col">Visitors</th>
                          <th scope="col">Members marked</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.sessions!.map((session) => (
                          <tr key={session.id}>
                            <td>
                              <Link className="workspace-record-link" href={`/app/attendance/${session.id}`}>
                                <strong>{session.gatheringName}</strong>
                              </Link>
                            </td>
                            <td>
                              {formatLocalDate(session.occurredOn)} · {session.occurredTime}
                            </td>
                            <td>{number(session.headcountTotal)}</td>
                            <td>{number(session.visitorCount)}</td>
                            <td>{number(session.markedMemberCount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {current.summary!.byGathering.length > 1 ? (
                <section aria-labelledby="attendance-by-gathering-title" className="workspace-panel workspace-list-panel">
                  <div className="workspace-list-toolbar">
                    <div>
                      <h2 id="attendance-by-gathering-title">By gathering</h2>
                    </div>
                  </div>
                  <div className="workspace-table-scroll">
                    <table className="workspace-table workspace-table-wrap">
                      <thead>
                        <tr>
                          <th scope="col">Gathering</th>
                          <th scope="col">Times held</th>
                          <th scope="col">Total headcount</th>
                          <th scope="col">Average</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.summary!.byGathering.map((row) => (
                          <tr key={row.gatheringName}>
                            <td>{row.gatheringName}</td>
                            <td>{number(row.sessions)}</td>
                            <td>{number(row.headcountTotal)}</td>
                            <td>{number(row.averageHeadcount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}
            </>
          )}
        </>
      )}
    </>
  );
}

/* Record -------------------------------------------------------------------- */

export function AttendanceRecordScreen() {
  const router = useRouter();
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId);
  const [gatheringName, setGatheringName] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [occurredTime, setOccurredTime] = useState("");
  const [headcount, setHeadcount] = useState("");
  const [visitors, setVisitors] = useState("0");
  const [members, setMembers] = useState<PickedMember[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countsId = useId();

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/attendance">← Back to attendance</Link>
    </div>
  );
  const heading = <Heading title="Record attendance" description="Enter the headcount for one gathering. Visitors are counted, never named." />;

  if (!organizationId) return (<>{backlink}{heading}<NoOrganization /></>);
  if (permissions === null) return (<>{backlink}{heading}<p className="workspace-loading" role="status">Checking your access…</p></>);
  if (!permissions.includes("attendance.record")) {
    return (
      <>
        {backlink}
        {heading}
        <div className="workspace-inline-notice" role="status">
          <strong>Not available for your role</strong>
          <span>Attendance is recorded by Administrators, Pastors and Membership Secretaries.</span>
        </div>
      </>
    );
  }

  const canMark = permissions.includes("attendance.member.mark");
  const total = Number(headcount);
  const visitorCount = Number(visitors || 0);
  const countsInvalid =
    headcount !== "" && (visitorCount + members.length > total || !Number.isInteger(total) || total < 0);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId || isSaving || countsInvalid) return;
    setIsSaving(true);
    setError(null);
    try {
      const session = await recordAttendanceSession(organizationId, {
        gatheringName: gatheringName.trim(),
        occurredOn,
        occurredTime,
        headcountTotal: total,
        visitorCount,
        ...(members.length ? { membershipIds: members.map(({ id }) => id) } : {}),
      });
      router.push(`/app/attendance/${session.id}`);
    } catch (caught) {
      setError(attendanceChangeError(caught));
      setIsSaving(false);
    }
  }

  return (
    <>
      {backlink}
      {heading}
      <form className="workspace-panel workflow-form" onSubmit={submit}>
        <fieldset className="workflow-fieldset" disabled={isSaving}>
          <legend>Gathering</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field workflow-field-wide" htmlFor="attendance-gathering">
              <span>Gathering name<b aria-hidden="true"> *</b></span>
              <input id="attendance-gathering" maxLength={120} onChange={(e) => setGatheringName(e.target.value)} placeholder="For example, Sunday service" required value={gatheringName} />
            </label>
            <label className="workflow-field" htmlFor="attendance-date">
              <span>Date<b aria-hidden="true"> *</b></span>
              <input id="attendance-date" onChange={(e) => setOccurredOn(e.target.value)} required type="date" value={occurredOn} />
            </label>
            <label className="workflow-field" htmlFor="attendance-time">
              <span>Start time<b aria-hidden="true"> *</b></span>
              <input id="attendance-time" onChange={(e) => setOccurredTime(e.target.value)} required type="time" value={occurredTime} />
            </label>
          </div>
        </fieldset>
        <fieldset className="workflow-fieldset" disabled={isSaving}>
          <legend>Counts</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field" htmlFor="attendance-headcount">
              <span>Total headcount<b aria-hidden="true"> *</b></span>
              <input aria-describedby={countsId} id="attendance-headcount" inputMode="numeric" min={0} onChange={(e) => setHeadcount(e.target.value)} required type="number" value={headcount} />
            </label>
            <label className="workflow-field" htmlFor="attendance-visitors">
              <span>Visitors</span>
              <input aria-describedby={countsId} id="attendance-visitors" inputMode="numeric" min={0} onChange={(e) => setVisitors(e.target.value)} type="number" value={visitors} />
            </label>
          </div>
          <small className="workflow-field-help" id={countsId} role={countsInvalid ? "alert" : undefined}>
            {countsInvalid
              ? "Visitors plus members marked present cannot be more than the total headcount."
              : "The total includes everyone present: members, visitors and children."}
          </small>
        </fieldset>
        {canMark ? (
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend>Members present (optional)</legend>
            <MemberPicker onChange={setMembers} organizationId={organizationId} selected={members} />
          </fieldset>
        ) : null}
        {error ? (
          <div className="workspace-inline-notice" role="alert">
            <strong>Attendance not recorded</strong>
            <span>{error}</span>
            <SignInLink message={error} />
          </div>
        ) : null}
        <div className="workflow-form-footer">
          <Link className="workflow-cancel-link" href="/app/attendance">Cancel</Link>
          <button className="workspace-primary-button" disabled={isSaving || countsInvalid} type="submit">
            {isSaving ? "Recording…" : "Record attendance"}
          </button>
        </div>
      </form>
    </>
  );
}

/* Session detail ------------------------------------------------------------ */

function describeHistory(entry: AttendanceHistoryEntry): string {
  const changes = entry.changes ?? {};
  if (entry.event === "RECORDED") return "Attendance recorded";
  if (entry.event === "MEMBERS_UPDATED") {
    const parts = [];
    if (typeof changes.added === "number") parts.push(`${changes.added} added`);
    if (typeof changes.removed === "number") parts.push(`${changes.removed} removed`);
    return `Members present: ${parts.join(", ")}`;
  }
  const labels: Record<string, string> = { gatheringName: "Gathering", occurred: "Date and time", headcountTotal: "Headcount", visitorCount: "Visitors" };
  return `Corrected: ${Object.entries(changes)
    .map(([field, value]) => {
      const change = value as { from?: unknown; to?: unknown };
      return `${labels[field] ?? field} ${String(change.from)} → ${String(change.to)}`;
    })
    .join("; ")}`;
}

export function AttendanceSessionScreen({ sessionId }: { sessionId: string }) {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId) ?? [];
  const [refresh, setRefresh] = useState(0);
  const key = organizationId ? `${organizationId}:${sessionId}:${refresh}` : null;
  const [state, setState] = useState<{ key: string; session?: AttendanceSessionDetail; error?: string } | null>(null);
  const current = key && state?.key === key ? state : null;
  const reload = () => setRefresh((value) => value + 1);

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getAttendanceSession(organizationId, sessionId, controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) setState({ key, session });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: attendanceLoadError(error) });
      });
    return () => controller.abort();
  }, [key, organizationId, sessionId]);

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/attendance">← Back to attendance</Link>
    </div>
  );
  if (!organizationId) return (<>{backlink}<NoOrganization /></>);
  if (!current) return (<>{backlink}<p className="workspace-loading" role="status">Loading gathering…</p></>);
  if (current.error || !current.session) {
    return (
      <>
        {backlink}
        <div className="workspace-inline-notice" role="alert">
          <strong>Gathering unavailable</strong>
          <span>{current.error}</span>
          <SignInLink message={current.error ?? ""} />
        </div>
      </>
    );
  }

  const session = current.session;
  return (
    <>
      {backlink}
      <Heading
        title={session.gatheringName}
        description={`${formatLocalDate(session.occurredOn)} · ${session.occurredTime} (${session.timeZone})`}
      />
      <section aria-label="Totals" className="workspace-metrics-grid">
        {[
          ["Headcount", session.headcountTotal],
          ["Visitors", session.visitorCount],
          ["Members marked", session.markedMemberCount],
        ].map(([title, value]) => (
          <article className="workspace-panel workspace-metric-card" key={title}>
            <div className="workspace-metric-top"><span>{title}</span></div>
            <strong>{number(value as number)}</strong>
          </article>
        ))}
      </section>
      {session.members ? (
        <SessionMembers
          canMark={permissions.includes("attendance.member.mark")}
          key={`members-${refresh}`}
          onChanged={reload}
          organizationId={organizationId}
          session={session}
        />
      ) : null}
      {permissions.includes("attendance.update") ? (
        <SessionCorrection key={`correct-${refresh}`} onChanged={reload} organizationId={organizationId} session={session} />
      ) : null}
      <section aria-labelledby="attendance-history-title" className="workspace-panel workflow-detail-panel">
        <div className="workspace-panel-heading">
          <div>
            <h2 id="attendance-history-title">Attendance history</h2>
            <p>Recording and corrections, newest first. Names of members are not kept here.</p>
          </div>
        </div>
        <ol className="workflow-timeline">
          {session.history.map((entry, index) => (
            <li key={entry.id}>
              <span aria-hidden="true" className="workflow-timeline-marker">{session.history.length - index}</span>
              <div>
                <small>
                  {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: session.timeZone }).format(new Date(entry.occurredAt))}
                  {entry.actorEmail ? ` · ${entry.actorEmail}` : ""}
                </small>
                <strong>{describeHistory(entry)}</strong>
                {entry.reason ? <p>Reason: {entry.reason}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function SessionMembers({
  session,
  organizationId,
  canMark,
  onChanged,
}: {
  session: AttendanceSessionDetail;
  organizationId: string;
  canMark: boolean;
  onChanged: () => void;
}) {
  const members = session.members ?? [];
  const [adding, setAdding] = useState<PickedMember[]>([]);
  const [removing, setRemoving] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(change: { add?: string[]; remove?: string[]; reason?: string }) {
    setIsSaving(true);
    setError(null);
    try {
      await updateAttendanceMembers(organizationId, session.id, change);
      onChanged();
    } catch (caught) {
      setError(attendanceChangeError(caught));
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="attendance-members-title" className="workspace-panel workflow-detail-panel">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="attendance-members-title">Members present</h2>
          <p>Visible only to Pastors and Membership Secretaries.</p>
        </div>
      </div>
      {members.length === 0 ? (
        <p className="workspace-empty-panel">No members marked for this gathering.</p>
      ) : (
        <ul aria-label="Members marked present" className="attendance-member-list">
          {members.map((member) => (
            <li key={member.membershipId}>
              {canMark ? (
                <label>
                  <input
                    checked={removing.includes(member.membershipId)}
                    onChange={(event) =>
                      setRemoving((current) =>
                        event.target.checked ? [...current, member.membershipId] : current.filter((id) => id !== member.membershipId),
                      )
                    }
                    type="checkbox"
                  />{" "}
                  {member.displayName}
                </label>
              ) : (
                <span>{member.displayName}</span>
              )}
              {member.membershipNumber ? <small>{member.membershipNumber}</small> : null}
            </li>
          ))}
        </ul>
      )}
      {canMark && removing.length > 0 ? (
        <div className="workflow-form">
          <label className="workflow-field workflow-field-wide" htmlFor="attendance-remove-reason">
            <span>Reason for removing {removing.length} {removing.length === 1 ? "member" : "members"}<b aria-hidden="true"> *</b></span>
            <textarea id="attendance-remove-reason" maxLength={500} onChange={(e) => setReason(e.target.value)} rows={2} value={reason} />
          </label>
          <div className="workflow-form-footer">
            <button
              className="workspace-danger-button"
              disabled={isSaving || reason.trim().length < 3}
              onClick={() => void save({ remove: removing, reason: reason.trim() })}
              type="button"
            >
              Remove selected
            </button>
          </div>
        </div>
      ) : null}
      {canMark ? (
        <div className="workflow-form">
          <MemberPicker
            excludeIds={members.map(({ membershipId }) => membershipId)}
            onChange={setAdding}
            organizationId={organizationId}
            selected={adding}
          />
          {adding.length > 0 ? (
            <div className="workflow-form-footer">
              <button
                className="workspace-primary-button"
                disabled={isSaving}
                onClick={() => void save({ add: adding.map(({ id }) => id) })}
                type="button"
              >
                Mark {adding.length} present
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Members not updated</strong>
          <span>{error}</span>
          <SignInLink message={error} />
        </div>
      ) : null}
    </section>
  );
}

function SessionCorrection({
  session,
  organizationId,
  onChanged,
}: {
  session: AttendanceSessionDetail;
  organizationId: string;
  onChanged: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [values, setValues] = useState({
    gatheringName: session.gatheringName,
    occurredOn: session.occurredOn,
    occurredTime: session.occurredTime,
    headcountTotal: String(session.headcountTotal),
    visitorCount: String(session.visitorCount),
  });
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changes: Record<string, string | number> = {};
  if (values.gatheringName.trim() !== session.gatheringName) changes.gatheringName = values.gatheringName.trim();
  if (values.occurredOn !== session.occurredOn) changes.occurredOn = values.occurredOn;
  if (values.occurredTime !== session.occurredTime) changes.occurredTime = values.occurredTime;
  if (Number(values.headcountTotal) !== session.headcountTotal) changes.headcountTotal = Number(values.headcountTotal);
  if (Number(values.visitorCount) !== session.visitorCount) changes.visitorCount = Number(values.visitorCount);
  const hasChanges = Object.keys(changes).length > 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || !hasChanges) return;
    setIsSaving(true);
    setError(null);
    try {
      await correctAttendanceSession(organizationId, session.id, changes, reason.trim());
      onChanged();
    } catch (caught) {
      setError(attendanceChangeError(caught));
      setIsSaving(false);
    }
  }

  const input = (key: keyof typeof values, label: string, type = "text") => (
    <label className="workflow-field" htmlFor={`correct-${key}`} key={key}>
      <span>{label}</span>
      <input
        id={`correct-${key}`}
        min={type === "number" ? 0 : undefined}
        onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
        type={type}
        value={values[key]}
      />
    </label>
  );

  return (
    <section aria-labelledby="attendance-correct-title" className="workspace-panel workflow-detail-panel">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="attendance-correct-title">Correct this record</h2>
          <p>Corrections need a reason and are kept in the history.</p>
        </div>
        {!isOpen ? (
          <button className="workspace-select-button" onClick={() => setIsOpen(true)} type="button">
            Correct record
          </button>
        ) : null}
      </div>
      {isOpen ? (
        <form className="workflow-form" onSubmit={save}>
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend className="visually-hidden">Gathering and counts</legend>
            <div className="workflow-fields-grid">
              {input("gatheringName", "Gathering name")}
              {input("occurredOn", "Date", "date")}
              {input("occurredTime", "Start time", "time")}
              {input("headcountTotal", "Total headcount", "number")}
              {input("visitorCount", "Visitors", "number")}
            </div>
            <label className="workflow-field workflow-field-wide" htmlFor="correct-attendance-reason">
              <span>Reason for the correction<b aria-hidden="true"> *</b></span>
              <textarea id="correct-attendance-reason" maxLength={500} onChange={(e) => setReason(e.target.value)} required rows={2} value={reason} />
            </label>
          </fieldset>
          {error ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Correction not saved</strong>
              <span>{error}</span>
              <SignInLink message={error} />
            </div>
          ) : null}
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => setIsOpen(false)} type="button">
              Cancel
            </button>
            <button className="workspace-primary-button" disabled={isSaving || !hasChanges || reason.trim().length < 3} type="submit">
              {isSaving ? "Saving…" : "Save correction"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
