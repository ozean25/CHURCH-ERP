"use client";

import Link from "next/link";
import { SignInAgainLink } from "./sign-in-again-link";
import { useEffect, useId, useRef, useState } from "react";
import {
  changeMemberStatus,
  correctMember,
  formatMemberDate,
  getMemberHistory,
  MEMBER_STATUS_TRANSITIONS,
  memberChangeError,
  memberRequestError,
  memberStatusLabel,
  SIGNED_OUT_MESSAGE,
  type MemberHistoryEntry,
  type MemberInput,
  type MemberRecord,
  type MemberStatus,
} from "./members-api";

const ACTION_LABELS: Partial<Record<MemberStatus, string>> = {
  ACTIVE: "Reactivate",
  INACTIVE: "Make inactive",
  TERMINATED: "Terminate membership",
};

function SignInLink({ message }: { message: string }) {
  return message === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null;
}

/** DEC-089/DEC-090: status changes with a required reason and confirmation. */
export function MemberStatusActions({
  member,
  organizationId,
  onChanged,
}: {
  member: MemberRecord;
  organizationId: string;
  onChanged: () => void;
}) {
  const targets = MEMBER_STATUS_TRANSITIONS[member.status] ?? [];
  const [target, setTarget] = useState<MemberStatus | null>(null);
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const reasonId = useId();

  useEffect(() => {
    if (target) reasonRef.current?.focus();
  }, [target]);

  if (targets.length === 0) return null;

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await changeMemberStatus(organizationId, member.id, target, reason.trim());
      setTarget(null);
      setReason("");
      onChanged();
    } catch (caught) {
      setError(memberChangeError(caught, "status"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="member-status-title" className="workspace-panel workflow-detail-panel">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="member-status-title">Membership status</h2>
          <p>Changes need a reason and are kept in this member&apos;s history.</p>
        </div>
      </div>
      {target ? (
        <form className="workflow-form" onSubmit={confirm}>
          <div className="workflow-warning" role="note">
            <strong>{ACTION_LABELS[target]}</strong>
            <span>
              {target === "TERMINATED"
                ? `Termination is final. If ${member.person.displayName} rejoins later, they will need a new membership.`
                : `${member.person.displayName} will be ${memberStatusLabel(target).toLowerCase()} from now.`}
            </span>
          </div>
          <label className="workflow-field workflow-field-wide" htmlFor={reasonId}>
            <span>Reason<b aria-hidden="true"> *</b></span>
            <textarea
              id={reasonId}
              maxLength={500}
              minLength={3}
              onChange={(event) => setReason(event.target.value)}
              ref={reasonRef}
              required
              rows={3}
              value={reason}
            />
          </label>
          {error ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Status not changed</strong>
              <span>{error}</span>
              <SignInLink message={error} />
            </div>
          ) : null}
          <div className="workflow-form-footer">
            <button
              className="workspace-select-button"
              disabled={isSaving}
              onClick={() => {
                setTarget(null);
                setError(null);
              }}
              type="button"
            >
              Cancel
            </button>
            <button
              className={target === "TERMINATED" ? "workspace-danger-button" : "workspace-primary-button"}
              disabled={isSaving || reason.trim().length < 3}
              type="submit"
            >
              {isSaving ? "Saving…" : `Confirm: ${ACTION_LABELS[target]}`}
            </button>
          </div>
        </form>
      ) : (
        <div className="member-status-actions">
          {targets.map((status) => (
            <button
              className={status === "TERMINATED" ? "workspace-danger-button" : "workspace-select-button"}
              key={status}
              onClick={() => setTarget(status)}
              type="button"
            >
              {ACTION_LABELS[status]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const FIELD_LABELS: Record<string, string> = {
  givenName: "Given name",
  middleName: "Middle name",
  familyName: "Family name",
  membershipNumber: "Membership number",
  joinedOn: "Date joined",
};

/** CH-06 §7.2 corrections: only changed fields are sent, with a reason. */
export function MemberCorrectionForm({
  member,
  organizationId,
  onChanged,
}: {
  member: MemberRecord;
  organizationId: string;
  onChanged: () => void;
}) {
  const initial: MemberInput = {
    givenName: member.person.givenName,
    middleName: member.person.middleName,
    familyName: member.person.familyName,
    membershipNumber: member.membershipNumber,
    joinedOn: member.joinedAt ? member.joinedAt.slice(0, 10) : null,
  };
  const [isOpen, setIsOpen] = useState(false);
  const [values, setValues] = useState<MemberInput>(initial);
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (member.status === "TRANSFERRED" || member.status === "REJECTED" || member.status === "MERGED") return null;

  const changes = Object.fromEntries(
    (Object.keys(initial) as (keyof MemberInput)[])
      .map((key) => {
        const raw = values[key];
        const next = key === "givenName" ? (raw ?? "").trim() : raw?.trim() || null;
        return [key, next] as const;
      })
      .filter(([key, next]) => next !== initial[key]),
  ) as Partial<MemberInput>;
  const hasChanges = Object.keys(changes).length > 0;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || !hasChanges) return;
    setIsSaving(true);
    setError(null);
    try {
      await correctMember(organizationId, member.id, changes, reason.trim());
      setIsOpen(false);
      setReason("");
      onChanged();
    } catch (caught) {
      setError(memberChangeError(caught, "correct"));
    } finally {
      setIsSaving(false);
    }
  }

  const field = (key: keyof MemberInput, type = "text", required = false) => (
    <label className="workflow-field" htmlFor={`correct-${key}`} key={key}>
      <span>
        {FIELD_LABELS[key]}
        {required ? <b aria-hidden="true"> *</b> : null}
      </span>
      <input
        id={`correct-${key}`}
        max={type === "date" ? new Date().toISOString().slice(0, 10) : undefined}
        maxLength={key === "membershipNumber" ? 40 : 100}
        onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
        required={required}
        type={type}
        value={values[key] ?? ""}
      />
    </label>
  );

  return (
    <section aria-labelledby="member-correct-title" className="workspace-panel workflow-detail-panel">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="member-correct-title">Correct details</h2>
          <p>Fix errors in the record. Previous values are kept in history.</p>
        </div>
        {!isOpen ? (
          <button className="workspace-select-button" onClick={() => setIsOpen(true)} type="button">
            Correct details
          </button>
        ) : null}
      </div>
      {isOpen ? (
        <form className="workflow-form" onSubmit={save}>
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend className="visually-hidden">Member details</legend>
            <div className="workflow-fields-grid">
              {field("givenName", "text", true)}
              {field("middleName")}
              {field("familyName")}
              {field("membershipNumber")}
              {field("joinedOn", "date")}
            </div>
            <label className="workflow-field workflow-field-wide" htmlFor="correct-reason">
              <span>Reason for the correction<b aria-hidden="true"> *</b></span>
              <textarea
                id="correct-reason"
                maxLength={500}
                minLength={3}
                onChange={(event) => setReason(event.target.value)}
                required
                rows={2}
                value={reason}
              />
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
            <button
              className="workspace-select-button"
              disabled={isSaving}
              onClick={() => {
                setIsOpen(false);
                setValues(initial);
                setReason("");
                setError(null);
              }}
              type="button"
            >
              Cancel
            </button>
            <button
              className="workspace-primary-button"
              disabled={isSaving || !hasChanges || reason.trim().length < 3 || !values.givenName.trim()}
              type="submit"
            >
              {isSaving ? "Saving…" : "Save correction"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/** What a merge moved, and a link to the other record (DEC-123). */
function MergeDetails({ entry }: { entry: MemberHistoryEntry }) {
  const changes = entry.changes ?? {};
  const into = typeof changes.mergedInto === "string" ? changes.mergedInto : null;
  const from = typeof changes.mergedFrom === "string" ? changes.mergedFrom : null;
  if (entry.event === "STATUS_CHANGED" && into) {
    return (
      <p>
        Merged into <Link href={`/app/members/${into}`}>the record that was kept</Link>.
      </p>
    );
  }
  if (entry.event !== "MERGED" || !from) return null;
  const moved = [
    typeof changes.attendanceMarks === "number" && changes.attendanceMarks > 0
      ? `${changes.attendanceMarks} attendance mark${changes.attendanceMarks === 1 ? "" : "s"}`
      : null,
    typeof changes.ministryPlaces === "number" && changes.ministryPlaces > 0
      ? `${changes.ministryPlaces} ministry place${changes.ministryPlaces === 1 ? "" : "s"}`
      : null,
    changes.membershipNumber === true ? "the membership number" : null,
    changes.signInLink === true ? "the sign-in account" : null,
  ].filter(Boolean);
  return (
    <p>
      {moved.length > 0 ? `Moved here: ${moved.join(", ")}. ` : "Nothing needed to move. "}
      <Link href={`/app/members/${from}`}>See the merged record</Link>.
    </p>
  );
}

function describeEntry(entry: MemberHistoryEntry): string {
  if (entry.event === "CREATED") return "Member added (pending approval)";
  if (entry.event === "MERGED") return "A duplicate record of this person was merged into this one";
  if (entry.event === "CORRECTED") {
    const fields = Object.keys(entry.changes ?? {}).map((key) => FIELD_LABELS[key] ?? key);
    return `Details corrected: ${fields.join(", ")}`;
  }
  const from = entry.fromStatus ? memberStatusLabel(entry.fromStatus) : "—";
  const to = entry.toStatus ? memberStatusLabel(entry.toStatus) : "—";
  return `Status: ${from} → ${to}`;
}

export function MemberHistoryPanel({
  memberId,
  organizationId,
  refreshKey,
}: {
  memberId: string;
  organizationId: string;
  refreshKey: number;
}) {
  const key = `${organizationId}:${memberId}:${refreshKey}`;
  const [state, setState] = useState<{ key: string; items?: MemberHistoryEntry[]; error?: string } | null>(null);
  const current = state?.key === key ? state : null;

  useEffect(() => {
    const controller = new AbortController();
    void getMemberHistory(organizationId, memberId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setState({ key, items });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: memberRequestError(error) });
      });
    return () => controller.abort();
  }, [key, memberId, organizationId]);

  return (
    <section aria-busy={!current} aria-labelledby="member-history-title" className="workspace-panel workflow-detail-panel">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="member-history-title">Membership history</h2>
          <p>Every staff action on this membership, newest first.</p>
        </div>
      </div>
      {!current ? (
        <p className="workspace-loading" role="status">Loading history…</p>
      ) : current.error ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>History unavailable</strong>
          <span>{current.error}</span>
        </div>
      ) : current.items && current.items.length > 0 ? (
        <ol className="workflow-timeline">
          {current.items.map((entry, index) => (
            <li key={entry.id}>
              <span aria-hidden="true" className="workflow-timeline-marker">
                {current.items!.length - index}
              </span>
              <div>
                <small>
                  {formatMemberDate(entry.occurredAt)}
                  {entry.actorEmail ? ` · ${entry.actorEmail}` : ""}
                </small>
                <strong>{describeEntry(entry)}</strong>
                {entry.event === "CORRECTED" && entry.changes ? (
                  <p>
                    {Object.entries(entry.changes as Record<string, { from: string | null; to: string | null }>)
                      .map(([field, change]) => `${FIELD_LABELS[field] ?? field}: ${change.from ?? "—"} → ${change.to ?? "—"}`)
                      .join("; ")}
                  </p>
                ) : null}
                <MergeDetails entry={entry} />
                {entry.reason ? <p>Reason: {entry.reason}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="workspace-empty-panel">No history recorded yet.</p>
      )}
    </section>
  );
}
