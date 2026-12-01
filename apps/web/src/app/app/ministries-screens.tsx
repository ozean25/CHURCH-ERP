"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { getActiveOrganizationId } from "./members-api";
import {
  addMinistryLeader,
  addMinistryParticipant,
  archiveMinistry,
  createMinistry,
  getMinistry,
  listMinistries,
  listMinistryParticipants,
  ministryChangeError,
  ministryLoadError,
  removeMinistryLeader,
  removeMinistryParticipant,
  searchMinistryCandidates,
  SIGNED_OUT_MESSAGE,
  updateMinistry,
  type MinistryCandidate,
  type MinistryDetail,
  type MinistryParticipant,
  type MinistrySummary,
} from "./ministries-api";
import { useOrganizationPermissions } from "./organization-permissions";
import { SignInAgainLink } from "./sign-in-again-link";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

const number = (value: number) => new Intl.NumberFormat("en-GB").format(value);
const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", INACTIVE: "Inactive" };

function Heading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">ACTIVITIES · MINISTRIES</p>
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
        <Link href="/organizations">Choose an organization</Link> to see its ministries.
      </span>
    </div>
  );
}

function Badges({ ministry }: { ministry: MinistrySummary }) {
  return (
    <span className="ministry-badges">
      {ministry.archivedAt ? <span className="workspace-status workspace-status-archived">Archived</span> : null}
      {ministry.isLeader ? <span className="workspace-status ministry-badge-leader">You lead</span> : null}
      {ministry.isParticipant ? <span className="workspace-status ministry-badge-member">You take part</span> : null}
    </span>
  );
}

/* List ----------------------------------------------------------------------- */

export function MinistriesScreen() {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId);
  const [showArchived, setShowArchived] = useState(false);
  const key = organizationId ? `${organizationId}:${showArchived}` : null;
  const [state, setState] = useState<{ key: string; items?: MinistrySummary[]; canManage?: boolean; error?: string } | null>(null);
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void listMinistries(organizationId, showArchived, controller.signal)
      .then(({ items, canManage }) => {
        if (!controller.signal.aborted) setState({ key, items, canManage });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: ministryLoadError(error) });
      });
    return () => controller.abort();
  }, [key, organizationId, showArchived]);

  // Members see only their own ministries (ministry.read.own without ministry.read).
  const ownOnly = permissions !== null && !permissions.includes("ministry.read") && permissions.includes("ministry.read.own");

  return (
    <>
      <Heading
        title={ownOnly ? "My ministries" : "Ministries"}
        description={
          ownOnly
            ? "The ministries and teams you take part in."
            : "Ministry teams, their leaders and who takes part."
        }
        action={
          current?.canManage ? (
            <Link className="workspace-primary-button" href="/app/ministries/new">
              <span aria-hidden="true">+</span> New ministry
            </Link>
          ) : undefined
        }
      />
      {!organizationId ? (
        <NoOrganization />
      ) : current?.error ? (
        <Notice alert message={current.error} title="Ministries unavailable" />
      ) : !current ? (
        <p className="workspace-loading" role="status">Loading ministries…</p>
      ) : (
        <>
          {ownOnly ? null : (
            <label className="ministry-archived-toggle">
              <input checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} type="checkbox" />
              Show archived ministries
            </label>
          )}
          {current.items!.length === 0 ? (
            <p className="workspace-empty-panel">
              {ownOnly
                ? "You do not take part in any ministry yet."
                : current.canManage
                  ? "No ministries yet. Create the first one to start organizing teams."
                  : "No ministries to show. Ministries you lead or take part in will appear here."}
            </p>
          ) : (
            <ul aria-label="Ministries" className="ministry-grid">
              {current.items!.map((ministry) => (
                <li key={ministry.id}>
                  <Link className="workspace-panel ministry-card" href={`/app/ministries/${ministry.id}`}>
                    <span className="ministry-card-top">
                      <span aria-hidden="true" className="ministry-card-mark">
                        {ministry.name.charAt(0).toUpperCase()}
                      </span>
                      <Badges ministry={ministry} />
                    </span>
                    <strong>{ministry.name}</strong>
                    <span className="ministry-card-description">{ministry.description ?? "No description yet."}</span>
                    <span className="ministry-card-footer">
                      {ministry.participantCount !== null
                        ? `${number(ministry.participantCount)} ${ministry.participantCount === 1 ? "participant" : "participants"}`
                        : ministry.isParticipant
                          ? "You are part of this team"
                          : ""}
                      <span aria-hidden="true">→</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/* Create --------------------------------------------------------------------- */

export function MinistryCreateScreen() {
  const organizationId = useOrganizationId();
  const permissions = useOrganizationPermissions(organizationId);
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/ministries">← Back to ministries</Link>
    </div>
  );
  const heading = <Heading title="New ministry" description="Give the ministry a clear name; you can name its leaders next." />;

  if (!organizationId) return (<>{backlink}{heading}<NoOrganization /></>);
  if (permissions === null) return (<>{backlink}{heading}<p className="workspace-loading" role="status">Checking your access…</p></>);
  if (!permissions.includes("ministry.manage")) {
    return (<>{backlink}{heading}<Notice message="Only Organization Administrators and Pastors create ministries." title="Not available for your role" /></>);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!organizationId) return;
    setIsSaving(true);
    setError("");
    try {
      const created = await createMinistry(organizationId, { name: name.trim(), description: description.trim() || null });
      router.push(`/app/ministries/${created.id}`);
    } catch (caught) {
      setError(ministryChangeError(caught, "ministry"));
      setIsSaving(false);
    }
  }

  return (
    <>
      {backlink}
      {heading}
      <form className="workspace-panel workflow-form" onSubmit={save}>
        <fieldset className="workflow-fieldset" disabled={isSaving}>
          <legend>Ministry</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field workflow-field-wide" htmlFor="ministry-name">
              <span>Name <b aria-hidden="true">*</b></span>
              <input id="ministry-name" maxLength={120} minLength={2} onChange={(e) => setName(e.target.value)} required value={name} />
            </label>
            <label className="workflow-field workflow-field-wide" htmlFor="ministry-description">
              <span>Description</span>
              <textarea id="ministry-description" maxLength={1000} onChange={(e) => setDescription(e.target.value)} rows={4} value={description} />
            </label>
          </div>
        </fieldset>
        {error ? <Notice alert message={error} title="Not saved" /> : null}
        <div className="workflow-form-footer">
          <Link className="workflow-cancel-link" href="/app/ministries">Cancel</Link>
          <button className="workspace-primary-button" disabled={isSaving || name.trim().length < 2} type="submit">
            {isSaving ? "Creating…" : "Create ministry"}
          </button>
        </div>
      </form>
    </>
  );
}

/* Detail --------------------------------------------------------------------- */

export function MinistryDetailScreen({ ministryId }: { ministryId: string }) {
  const organizationId = useOrganizationId();
  const [state, setState] = useState<{ key: string; ministry?: MinistryDetail; error?: string } | null>(null);
  const [participants, setParticipants] = useState<{ key: string; items?: MinistryParticipant[]; error?: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const key = organizationId ? `${organizationId}:${ministryId}` : null;
  const current = key && state?.key === key ? state : null;
  const ministry = current?.ministry;
  const canReadParticipants = ministry?.canReadParticipants ?? false;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getMinistry(organizationId, ministryId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setState({ key, ministry: detail });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: ministryLoadError(error) });
      });
    return () => controller.abort();
  }, [key, ministryId, organizationId]);

  useEffect(() => {
    if (!organizationId || !key || !canReadParticipants) return;
    const controller = new AbortController();
    void listMinistryParticipants(organizationId, ministryId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setParticipants({ key, items });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setParticipants({ key, error: ministryLoadError(error) });
      });
    return () => controller.abort();
  }, [canReadParticipants, key, ministryId, organizationId]);

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/ministries">← Back to ministries</Link>
    </div>
  );
  if (!organizationId) return (<>{backlink}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}<Notice alert message={current.error} title="Ministry unavailable" /></>);
  if (!ministry || !key) return (<>{backlink}<p className="workspace-loading" role="status">Loading ministry…</p></>);

  const setMinistry = (next: MinistryDetail) => setState({ key, ministry: next });
  const currentParticipants = participants?.key === key ? participants : null;

  return (
    <>
      {backlink}
      <Heading
        title={ministry.name}
        description={ministry.description ?? "No description yet."}
        action={<Badges ministry={ministry} />}
      />
      <p aria-live="polite" className="visually-hidden">{announcement}</p>
      {ministry.archivedAt ? (
        <Notice message={`Archived on ${formatDate(ministry.archivedAt)}. Its history is kept; it can no longer be changed.`} title="Archived ministry" />
      ) : null}

      <section aria-label="Ministry totals" className="workspace-metrics-grid">
        {ministry.participantCount !== null ? (
          <article className="workspace-panel workspace-metric-card">
            <div className="workspace-metric-top"><span>Participants</span></div>
            <strong>{number(ministry.participantCount)}</strong>
            <span className="workspace-metric-note">Active and inactive members taking part</span>
          </article>
        ) : null}
        {ministry.leaders.length > 0 || ministry.canManage ? (
          <article className="workspace-panel workspace-metric-card workspace-metric-amber">
            <div className="workspace-metric-top"><span>Leaders</span></div>
            <strong>{number(ministry.leaders.length)}</strong>
            <span className="workspace-metric-note">Named by an Administrator or Pastor</span>
          </article>
        ) : null}
        <article className="workspace-panel workspace-metric-card workspace-metric-green">
          <div className="workspace-metric-top"><span>Started</span></div>
          <strong className="ministry-metric-date">{formatDate(ministry.createdAt)}</strong>
          <span className="workspace-metric-note">Date the ministry was created</span>
        </article>
      </section>

      {ministry.canManage ? (
        <MinistrySettings
          ministry={ministry}
          onChanged={(next, message) => {
            setMinistry(next);
            setAnnouncement(message);
          }}
          organizationId={organizationId}
        />
      ) : null}

      {ministry.leaders.length > 0 || ministry.canManage ? (
        <LeadersPanel
          ministry={ministry}
          onChanged={(next, message) => {
            setMinistry(next);
            setAnnouncement(message);
          }}
          organizationId={organizationId}
        />
      ) : null}

      {canReadParticipants ? (
        <ParticipantsPanel
          canManage={ministry.canManageParticipants}
          ministryId={ministry.id}
          onChanged={(items, message) => {
            setParticipants({ key, items });
            setMinistry({ ...ministry, participantCount: items.length });
            setAnnouncement(message);
          }}
          organizationId={organizationId}
          state={currentParticipants}
        />
      ) : ministry.participantCount !== null ? (
        <p className="workspace-preview-footnote">
          Your role sees how many people take part, not who they are.
        </p>
      ) : null}
    </>
  );
}

function MinistrySettings({
  ministry,
  organizationId,
  onChanged,
}: {
  ministry: MinistryDetail;
  organizationId: string;
  onChanged: (next: MinistryDetail, message: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [isConfirmingArchive, setIsConfirmingArchive] = useState(false);
  const [name, setName] = useState(ministry.name);
  const [description, setDescription] = useState(ministry.description ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const archiveButtonRef = useRef<HTMLButtonElement>(null);
  // The Archive button is unmounted while the confirmation shows; focus it
  // again once it is back.
  const returnFocusToArchive = useRef(false);
  useEffect(() => {
    if (!isConfirmingArchive && returnFocusToArchive.current) {
      returnFocusToArchive.current = false;
      archiveButtonRef.current?.focus();
    }
  }, [isConfirmingArchive]);
  const changed = name.trim() !== ministry.name || (description.trim() || null) !== ministry.description;

  async function save(event: FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    try {
      const next = await updateMinistry(organizationId, ministry.id, {
        ...(name.trim() !== ministry.name ? { name: name.trim() } : {}),
        ...((description.trim() || null) !== ministry.description ? { description: description.trim() || null } : {}),
      });
      setIsEditing(false);
      onChanged(next, "Ministry details saved.");
    } catch (caught) {
      setError(ministryChangeError(caught, "ministry"));
    } finally {
      setIsSaving(false);
    }
  }

  async function archive() {
    setIsSaving(true);
    setError("");
    try {
      const next = await archiveMinistry(organizationId, ministry.id);
      setIsConfirmingArchive(false);
      onChanged(next, "Ministry archived.");
    } catch (caught) {
      setError(ministryChangeError(caught, "ministry"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="ministry-settings-title" className="workspace-panel workspace-list-panel ministry-panel">
      <div className="workspace-list-toolbar">
        <div>
          <h2 id="ministry-settings-title">Ministry details</h2>
          <p>Rename, describe or archive this ministry.</p>
        </div>
        {!isEditing && !isConfirmingArchive ? (
          <div className="ministry-actions">
            <button className="workspace-select-button" onClick={() => setIsEditing(true)} type="button">Edit details</button>
            <button
              className="workspace-danger-button"
              onClick={() => setIsConfirmingArchive(true)}
              ref={archiveButtonRef}
              type="button"
            >
              Archive
            </button>
          </div>
        ) : null}
      </div>
      {isEditing ? (
        <form className="workflow-form" onSubmit={save}>
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend className="visually-hidden">Ministry details</legend>
            <div className="workflow-fields-grid">
              <label className="workflow-field workflow-field-wide" htmlFor="ministry-edit-name">
                <span>Name</span>
                <input id="ministry-edit-name" maxLength={120} minLength={2} onChange={(e) => setName(e.target.value)} required value={name} />
              </label>
              <label className="workflow-field workflow-field-wide" htmlFor="ministry-edit-description">
                <span>Description</span>
                <textarea id="ministry-edit-description" maxLength={1000} onChange={(e) => setDescription(e.target.value)} rows={3} value={description} />
              </label>
            </div>
          </fieldset>
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => setIsEditing(false)} type="button">Cancel</button>
            <button className="workspace-primary-button" disabled={isSaving || !changed || name.trim().length < 2} type="submit">
              {isSaving ? "Saving…" : "Save details"}
            </button>
          </div>
        </form>
      ) : null}
      {isConfirmingArchive ? (
        <div className="ministry-confirm" role="alertdialog" aria-labelledby="ministry-archive-title" aria-describedby="ministry-archive-text">
          <strong id="ministry-archive-title">Archive {ministry.name}?</strong>
          <p id="ministry-archive-text">
            Archiving is final. The ministry, its leaders and who took part stay in the records, but nobody can change them
            again, and its name becomes free for a new ministry.
          </p>
          <div className="ministry-actions">
            <button
              autoFocus
              className="workspace-select-button"
              disabled={isSaving}
              onClick={() => {
                returnFocusToArchive.current = true;
                setIsConfirmingArchive(false);
              }}
              type="button"
            >
              Keep ministry
            </button>
            <button className="workspace-danger-button" disabled={isSaving} onClick={() => void archive()} type="button">
              {isSaving ? "Archiving…" : "Archive ministry"}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <Notice alert message={error} title="Not saved" /> : null}
    </section>
  );
}

function LeadersPanel({
  ministry,
  organizationId,
  onChanged,
}: {
  ministry: MinistryDetail;
  organizationId: string;
  onChanged: (next: MinistryDetail, message: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const emailId = useId();

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy("add");
    setError("");
    try {
      const next = await addMinistryLeader(organizationId, ministry.id, email.trim());
      setEmail("");
      onChanged(next, `${email.trim()} now leads ${ministry.name}.`);
    } catch (caught) {
      setError(ministryChangeError(caught, "leader"));
    } finally {
      setBusy(null);
    }
  }

  async function remove(leaderId: string, label: string) {
    setBusy(leaderId);
    setError("");
    try {
      const next = await removeMinistryLeader(organizationId, ministry.id, leaderId);
      onChanged(next, `${label} no longer leads ${ministry.name}.`);
    } catch (caught) {
      setError(ministryChangeError(caught, "leader"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="ministry-leaders-title" className="workspace-panel workspace-list-panel ministry-panel">
      <div className="workspace-list-toolbar">
        <div>
          <h2 id="ministry-leaders-title">Leaders</h2>
          <p>Leaders see and manage who takes part in this ministry.</p>
        </div>
      </div>
      {ministry.leaders.length === 0 ? (
        <p className="workspace-empty-panel">No leaders named yet.</p>
      ) : (
        <ul aria-label="Leaders" className="ministry-people-list">
          {ministry.leaders.map((leader) => (
            <li key={leader.id}>
              <span aria-hidden="true" className="ministry-person-mark">{(leader.email ?? "?").charAt(0).toUpperCase()}</span>
              <span className="ministry-person-copy">
                <strong>{leader.email ?? "Unknown account"}</strong>
                <small>Leader since {formatDate(leader.assignedAt)}</small>
              </span>
              {ministry.canManage ? (
                <button
                  className="workspace-select-button"
                  disabled={busy !== null}
                  onClick={() => void remove(leader.id, leader.email ?? "The leader")}
                  type="button"
                >
                  Remove <span className="visually-hidden">{leader.email} as leader</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {ministry.canManage ? (
        <form className="ministry-inline-form" onSubmit={add}>
          <label className="workflow-field" htmlFor={emailId}>
            <span>Name a leader by email</span>
            <input
              autoComplete="off"
              id={emailId}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="leader@example.org"
              required
              type="email"
              value={email}
            />
            <small className="workflow-field-help">The person needs a verified account and a role in this organization.</small>
          </label>
          <button className="workspace-primary-button" disabled={busy !== null || !email.trim()} type="submit">
            {busy === "add" ? "Adding…" : "Add leader"}
          </button>
        </form>
      ) : null}
      {error ? <Notice alert message={error} title="Not saved" /> : null}
    </section>
  );
}

function ParticipantsPanel({
  ministryId,
  organizationId,
  canManage,
  state,
  onChanged,
}: {
  ministryId: string;
  organizationId: string;
  canManage: boolean;
  state: { items?: MinistryParticipant[]; error?: string } | null;
  onChanged: (items: MinistryParticipant[], message: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function remove(participant: MinistryParticipant) {
    setBusy(participant.id);
    setError("");
    try {
      const items = await removeMinistryParticipant(organizationId, ministryId, participant.id);
      onChanged(items, `${participant.displayName} removed.`);
    } catch (caught) {
      setError(ministryChangeError(caught, "participant"));
    } finally {
      setBusy(null);
    }
  }

  async function add(candidate: MinistryCandidate) {
    setBusy(candidate.membershipId);
    setError("");
    try {
      const items = await addMinistryParticipant(organizationId, ministryId, candidate.membershipId);
      onChanged(items, `${candidate.displayName} added.`);
    } catch (caught) {
      setError(ministryChangeError(caught, "participant"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="ministry-participants-title" className="workspace-panel workspace-list-panel ministry-panel">
      <div className="workspace-list-toolbar">
        <div>
          <h2 id="ministry-participants-title">Who takes part</h2>
          <p>Only Pastors, Membership Secretaries and this ministry&apos;s leaders see these names.</p>
        </div>
      </div>
      {state?.error ? (
        <Notice alert message={state.error} title="Participants unavailable" />
      ) : !state?.items ? (
        <p className="workspace-loading" role="status">Loading participants…</p>
      ) : state.items.length === 0 ? (
        <p className="workspace-empty-panel">Nobody takes part yet.</p>
      ) : (
        <ul aria-label="Participants" className="ministry-people-list">
          {state.items.map((participant) => (
            <li key={participant.id}>
              <span aria-hidden="true" className="ministry-person-mark">{participant.displayName.charAt(0).toUpperCase()}</span>
              <span className="ministry-person-copy">
                <strong>{participant.displayName}</strong>
                <small>
                  {[participant.membershipNumber, STATUS_LABEL[participant.membershipStatus] ?? participant.membershipStatus, `since ${formatDate(participant.addedAt)}`]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              {canManage ? (
                <button
                  className="workspace-select-button"
                  disabled={busy !== null}
                  onClick={() => void remove(participant)}
                  type="button"
                >
                  Remove <span className="visually-hidden">{participant.displayName}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage && state?.items ? (
        <CandidateSearch busy={busy} ministryId={ministryId} onAdd={add} organizationId={organizationId} refreshKey={state.items.length} />
      ) : null}
      {error ? <Notice alert message={error} title="Not saved" /> : null}
    </section>
  );
}

/** Finds active or inactive members not yet taking part (narrow API search). */
function CandidateSearch({
  ministryId,
  organizationId,
  busy,
  refreshKey,
  onAdd,
}: {
  ministryId: string;
  organizationId: string;
  busy: string | null;
  refreshKey: number;
  onAdd: (candidate: MinistryCandidate) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ key: string; items: MinistryCandidate[] } | null>(null);
  const searchId = useId();
  const term = query.trim();
  const key = `${term}:${refreshKey}`;

  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void searchMinistryCandidates(organizationId, ministryId, term, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) setResults({ key, items });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults({ key, items: [] });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, ministryId, organizationId, term]);

  const shown = term.length >= 2 && results?.key === key ? results.items : null;

  return (
    <div className="ministry-candidate-search">
      <label className="workflow-field" htmlFor={searchId}>
        <span>Add members</span>
        <input
          autoComplete="off"
          id={searchId}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Type at least two letters of a name or number"
          type="search"
          value={query}
        />
      </label>
      {shown && shown.length > 0 ? (
        <ul aria-label="Members who can be added" className="ministry-people-list ministry-candidates">
          {shown.map((candidate) => (
            <li key={candidate.membershipId}>
              <span aria-hidden="true" className="ministry-person-mark">{candidate.displayName.charAt(0).toUpperCase()}</span>
              <span className="ministry-person-copy">
                <strong>{candidate.displayName}</strong>
                <small>
                  {[candidate.membershipNumber, STATUS_LABEL[candidate.membershipStatus] ?? candidate.membershipStatus].filter(Boolean).join(" · ")}
                </small>
              </span>
              <button className="workspace-select-button" disabled={busy !== null} onClick={() => onAdd(candidate)} type="button">
                Add <span className="visually-hidden">{candidate.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : shown ? (
        <small className="workflow-field-help">No active or inactive members match who are not already taking part.</small>
      ) : null}
    </div>
  );
}
