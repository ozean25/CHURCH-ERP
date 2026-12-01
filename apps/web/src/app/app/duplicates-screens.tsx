"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  approveMerge,
  declineMerge,
  decideNotSame,
  duplicateChangeError,
  duplicateLoadError,
  getDuplicateReview,
  listDuplicateReviews,
  proposeMerge,
  REVIEW_STATUS_LABEL,
  scanForDuplicates,
  SIGNED_OUT_MESSAGE,
  SOURCE_LABEL,
  type DuplicateRecord,
  type DuplicateRecordFacts,
  type DuplicateReview,
  type DuplicateReviewSummary,
  type MergeResult,
} from "./duplicates-api";
import { formatMemberDate, getActiveOrganizationId, memberStatusLabel } from "./members-api";
import { SignInAgainLink } from "./sign-in-again-link";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

function Heading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">PEOPLE · DUPLICATE REVIEW</p>
        <h1>{title}</h1>
        <p className="workspace-page-description">{description}</p>
      </div>
      {action}
    </div>
  );
}

function Notice({ title, message, alert = false, success = false }: { title?: string; message: string; alert?: boolean; success?: boolean }) {
  return (
    <div className={`workspace-inline-notice${success ? " workspace-inline-notice-success" : ""}`} role={alert ? "alert" : "status"}>
      {title ? <strong>{title}</strong> : null}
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
        <Link href="/organizations">Choose an organization</Link> to review possible duplicates.
      </span>
    </div>
  );
}

function StatusBadge({ status }: { status: DuplicateReviewSummary["status"] }) {
  return <span className={`workspace-status duplicate-status-${status.toLowerCase().replaceAll("_", "-")}`}>{REVIEW_STATUS_LABEL[status]}</span>;
}

const recordLine = (record: DuplicateRecord) =>
  [memberStatusLabel(record.status), record.membershipNumber, record.selfService ? "requested online" : "added by staff"]
    .filter(Boolean)
    .join(" · ");

/* Queue ------------------------------------------------------------------------- */

export function DuplicatesScreen() {
  const organizationId = useOrganizationId();
  const [state, setState] = useState<"open" | "decided">("open");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items?: DuplicateReviewSummary[];
    open?: number;
    canResolve?: boolean;
    error?: string;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<{ text: string; error: boolean } | null>(null);
  const key = organizationId ? `${organizationId}:${state}:${reload}` : null;
  const current = key && result?.key === key ? result : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void listDuplicateReviews(organizationId, state, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult({ key, ...value });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ key, error: duplicateLoadError(error) });
      });
    return () => controller.abort();
  }, [key, organizationId, state]);

  async function scan() {
    if (!organizationId) return;
    setScanning(true);
    setScanMessage(null);
    try {
      const flagged = await scanForDuplicates(organizationId);
      setScanMessage({
        text:
          flagged === 0
            ? "No new possible duplicates were found."
            : `Found ${flagged} new possible duplicate${flagged === 1 ? "" : "s"} to review.`,
        error: false,
      });
      setState("open");
      setReload((value) => value + 1);
    } catch (error) {
      setScanMessage({ text: duplicateChangeError(error), error: true });
    } finally {
      setScanning(false);
    }
  }

  return (
    <>
      <Heading
        title="Possible duplicates"
        description="Records whose names match. Similar names are not proof: a Membership Secretary decides, and a merge needs a second Secretary."
        action={
          current?.canResolve ? (
            <button className="workspace-primary-button" disabled={scanning} onClick={() => void scan()} type="button">
              {scanning ? "Searching…" : "Find possible duplicates"}
            </button>
          ) : undefined
        }
      />
      {!organizationId ? (
        <NoOrganization />
      ) : (
        <>
          {scanMessage ? <Notice alert={scanMessage.error} message={scanMessage.text} success={!scanMessage.error} /> : null}
          <div aria-label="Which reviews" className="event-period" role="group">
            {(["open", "decided"] as const).map((value) => (
              <button
                aria-pressed={state === value}
                className={`event-period-button${state === value ? " event-period-button-active" : ""}`}
                key={value}
                onClick={() => setState(value)}
                type="button"
              >
                {value === "open" ? `To review${current?.open !== undefined && state === "open" ? ` (${current.open})` : ""}` : "Decided"}
              </button>
            ))}
          </div>
          {current?.error ? (
            <Notice alert message={current.error} title="Possible duplicates unavailable" />
          ) : !current ? (
            <p className="workspace-loading" role="status">Loading possible duplicates…</p>
          ) : current.items!.length === 0 ? (
            <p className="workspace-empty-panel">
              {state === "open"
                ? current.canResolve
                  ? "Nothing to review. New records are checked as they are added; you can also search existing records."
                  : "Nothing to review."
                : "No decisions yet."}
            </p>
          ) : (
            <ul className="duplicate-list">
              {current.items!.map((review) => (
                <li key={review.id}>
                  <Link className="workspace-panel duplicate-card" href={`/app/duplicates/${review.id}`}>
                    <span className="duplicate-card-pair">
                      {review.records.map((record, index) => (
                        <span className="duplicate-card-record" key={record.membershipId}>
                          {index === 1 ? <span aria-hidden="true" className="duplicate-card-vs">≈</span> : null}
                          <strong>{record.displayName}</strong>
                          <small>{recordLine(record)}</small>
                        </span>
                      ))}
                    </span>
                    <span className="duplicate-card-meta">
                      <StatusBadge status={review.status} />
                      <small>
                        {review.status === "MERGE_PROPOSED"
                          ? review.proposedByYou
                            ? "You proposed this merge; another Secretary approves it"
                            : "Waiting for a second Secretary"
                          : review.decidedAt
                            ? `Decided ${formatMemberDate(review.decidedAt)}`
                            : `${SOURCE_LABEL[review.source]} · ${formatMemberDate(review.flaggedAt)}`}
                      </small>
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

/* Review ------------------------------------------------------------------------- */

function RecordCard({ record, keep, label }: { record: DuplicateRecordFacts; keep: boolean; label: string }) {
  return (
    <section aria-label={label} className={`workspace-panel duplicate-record${keep ? " duplicate-record-keep" : ""}`}>
      <div className="duplicate-record-head">
        <h2>{record.displayName}</h2>
        {keep ? <span className="workspace-status duplicate-keep-badge">To keep</span> : null}
      </div>
      <dl className="event-facts">
        <div><dt>Status</dt><dd>{memberStatusLabel(record.status)}</dd></div>
        <div><dt>Membership number</dt><dd>{record.membershipNumber ?? "None"}</dd></div>
        <div><dt>Joined</dt><dd>{formatMemberDate(record.joinedAt)}</dd></div>
        <div><dt>Record created</dt><dd>{formatMemberDate(record.addedAt)} · {record.selfService ? "requested online" : "added by staff"}</dd></div>
        <div><dt>Sign-in account</dt><dd>{record.hasSignInAccount ? "Yes" : "No"}</dd></div>
        {record.attendanceMarks !== null ? (
          <div><dt>Attendance marks</dt><dd>{record.attendanceMarks}</dd></div>
        ) : null}
        {record.ministryPlaces !== null ? (
          <div><dt>Current ministries</dt><dd>{record.ministryPlaces}</dd></div>
        ) : null}
        {record.transferInProgress ? (
          <div className="event-facts-wide"><dt>Transfer</dt><dd>A transfer is in progress</dd></div>
        ) : null}
      </dl>
      <p className="duplicate-record-link">
        <Link href={`/app/members/${record.membershipId}`}>Open member record</Link>
      </p>
    </section>
  );
}

function describeMoved(moved: MergeResult) {
  const parts = [
    moved.attendanceMarks > 0 ? `${moved.attendanceMarks} attendance mark${moved.attendanceMarks === 1 ? "" : "s"}` : null,
    moved.ministryPlaces > 0 ? `${moved.ministryPlaces} ministry place${moved.ministryPlaces === 1 ? "" : "s"}` : null,
    moved.membershipNumber ? "the membership number" : null,
    moved.signInLink ? "the sign-in account" : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Moved to the kept record: ${parts.join(", ")}.` : "Nothing else needed to move.";
}

export function DuplicateReviewScreen({ reviewId }: { reviewId: string }) {
  const organizationId = useOrganizationId();
  const [state, setState] = useState<{ key: string; review?: DuplicateReview; error?: string } | null>(null);
  const [mode, setMode] = useState<"view" | "not-same" | "merge" | "approve" | "decline">("view");
  const [reason, setReason] = useState("");
  const [keep, setKeep] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string>("");
  const actionsRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const key = organizationId ? `${organizationId}:${reviewId}` : null;
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getDuplicateReview(organizationId, reviewId, controller.signal)
      .then((review) => {
        if (!controller.signal.aborted) setState({ key, review });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: duplicateLoadError(caught) });
      });
    return () => controller.abort();
  }, [key, organizationId, reviewId]);

  useEffect(() => {
    if (mode === "view" && returnFocus.current) {
      returnFocus.current = false;
      actionsRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }, [mode]);

  const backlink = (
    <div className="workflow-backlink">
      <Link href="/app/duplicates">← Back to possible duplicates</Link>
    </div>
  );
  if (!organizationId) return (<>{backlink}<NoOrganization /></>);
  if (current?.error) return (<>{backlink}<Notice alert message={current.error} title="Review unavailable" /></>);
  if (!current?.review || !key) return (<>{backlink}<p className="workspace-loading" role="status">Loading review…</p></>);
  const review = current.review;
  const [first, second] = review.records;
  const keepable = review.records.filter(({ keepProblem }) => !keepProblem);
  const chosenKeep = keep || (keepable.length === 1 ? keepable[0].membershipId : "");
  const kept = review.records.find(({ membershipId }) => membershipId === review.keepMembershipId);

  const close = () => {
    returnFocus.current = true;
    setMode("view");
    setError("");
    setReason("");
  };

  async function run(action: () => Promise<DuplicateReview>, message: string) {
    setIsSaving(true);
    setError("");
    try {
      const next = await action();
      setState({ key: key!, review: next });
      setDone(message);
      close();
    } catch (caught) {
      setError(duplicateChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  async function approve() {
    setIsSaving(true);
    setError("");
    try {
      const { review: next, moved } = await approveMerge(organizationId!, review.id);
      setState({ key: key!, review: next });
      setDone(`The records were merged. ${describeMoved(moved)}`);
      close();
    } catch (caught) {
      setError(duplicateChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  const reasonField = (id: string, label: string) => (
    <label className="workflow-field" htmlFor={id}>
      <span>{label}</span>
      <input
        autoFocus
        id={id}
        maxLength={500}
        minLength={3}
        onChange={(event) => setReason(event.target.value)}
        required
        value={reason}
      />
    </label>
  );

  return (
    <>
      {backlink}
      <Heading
        title={`${first.displayName} and ${second.displayName}`}
        description={`${SOURCE_LABEL[review.source]} on ${formatMemberDate(review.flaggedAt)}. Similar names are not proof that these are the same person.`}
        action={<StatusBadge status={review.status} />}
      />
      {done ? <Notice message={done} success /> : null}

      {review.status === "MERGE_PROPOSED" && kept ? (
        <Notice
          message={`Keep ${kept.displayName} (${memberStatusLabel(kept.status)}${kept.membershipNumber ? `, ${kept.membershipNumber}` : ""}). Reason: ${review.proposalReason}.${review.proposedByYou ? " A different Membership Secretary must approve it." : ""}`}
          title={review.proposedByYou ? "You proposed this merge" : "A merge is proposed"}
        />
      ) : review.status === "NOT_DUPLICATE" ? (
        <Notice message={`Reason: ${review.decisionReason}. This pair will not be flagged again.`} title="Not the same person" />
      ) : review.status === "MERGED" && kept ? (
        <Notice
          message={`${kept.displayName}'s record was kept; the other record is now Merged and kept as history. Reason: ${review.proposalReason}.`}
          title="Merged"
        />
      ) : review.status === "CLOSED" ? (
        <Notice message="One of the records stopped being current (for example it was rejected or transferred), so this review closed." title="Closed" />
      ) : null}

      <div className="duplicate-records">
        <RecordCard keep={review.keepMembershipId === first.membershipId} label="First record" record={first} />
        <RecordCard keep={review.keepMembershipId === second.membershipId} label="Second record" record={second} />
      </div>

      {review.can.decide || review.can.approve || review.can.decline ? (
        <section aria-labelledby="duplicate-decision-title" className="workspace-panel workspace-list-panel ministry-panel">
          <div className="workspace-list-toolbar">
            <div>
              <h2 id="duplicate-decision-title">Decision</h2>
              <p>
                {review.can.decide
                  ? "Decide whether these records are the same person. A merge needs a second Membership Secretary."
                  : review.can.approve
                    ? "Check the proposal, then approve or decline it."
                    : "Waiting for another Membership Secretary. You can withdraw your proposal."}
              </p>
            </div>
            {mode === "view" ? (
              <div className="ministry-actions" ref={actionsRef}>
                {review.can.decide ? (
                  <>
                    <button className="workspace-select-button" onClick={() => setMode("not-same")} type="button">
                      Not the same person
                    </button>
                    <button className="workspace-primary-button" disabled={keepable.length === 0} onClick={() => setMode("merge")} type="button">
                      Propose merge
                    </button>
                  </>
                ) : null}
                {review.can.approve ? (
                  <button className="workspace-primary-button" onClick={() => setMode("approve")} type="button">
                    Approve merge
                  </button>
                ) : null}
                {review.can.decline ? (
                  <button className="workspace-select-button" onClick={() => setMode("decline")} type="button">
                    {review.proposedByYou ? "Withdraw proposal" : "Decline"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {review.can.decide && keepable.length === 0 && mode === "view" ? (
            <p className="workflow-field-help">These records cannot be merged: {first.keepProblem}</p>
          ) : null}

          {mode === "not-same" ? (
            <form
              aria-labelledby="duplicate-not-same-title"
              className="ministry-confirm event-confirm"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void run(() => decideNotSame(organizationId, review.id, reason.trim()), "Recorded as not the same person.");
              }}
              role="alertdialog"
            >
              <strong id="duplicate-not-same-title">These are different people?</strong>
              <p>Both records stay as they are, and this pair will not be flagged again.</p>
              {reasonField("duplicate-not-same-reason", "Reason")}
              <div className="ministry-actions">
                <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Back</button>
                <button className="workspace-primary-button" disabled={isSaving || reason.trim().length < 3} type="submit">
                  {isSaving ? "Saving…" : "Not the same person"}
                </button>
              </div>
            </form>
          ) : null}

          {mode === "merge" ? (
            <form
              aria-labelledby="duplicate-merge-title"
              className="ministry-confirm event-confirm"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                if (!chosenKeep) return;
                void run(
                  () => proposeMerge(organizationId, review.id, chosenKeep, reason.trim()),
                  "Merge proposed. Another Membership Secretary must approve it.",
                );
              }}
              role="alertdialog"
            >
              <strong id="duplicate-merge-title">Propose a merge</strong>
              <p>
                The record you keep stays; the other becomes Merged. Its attendance marks, current ministries, membership number
                (if the kept record has none) and sign-in account move across. Another Membership Secretary must approve.
              </p>
              <fieldset className="workflow-fieldset">
                <legend>Which record should be kept?</legend>
                {review.records.map((record) => (
                  <label className="workflow-checkbox" htmlFor={`keep-${record.membershipId}`} key={record.membershipId}>
                    <input
                      checked={chosenKeep === record.membershipId}
                      disabled={Boolean(record.keepProblem)}
                      id={`keep-${record.membershipId}`}
                      name="keep"
                      onChange={() => setKeep(record.membershipId)}
                      type="radio"
                    />
                    <span>
                      Keep {record.displayName} ({recordLine(record)})
                      {record.keepProblem ? <small className="duplicate-keep-problem"> — {record.keepProblem}</small> : null}
                    </span>
                  </label>
                ))}
              </fieldset>
              {reasonField("duplicate-merge-reason", "Why are these the same person?")}
              <div className="ministry-actions">
                <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Back</button>
                <button className="workspace-primary-button" disabled={isSaving || !chosenKeep || reason.trim().length < 3} type="submit">
                  {isSaving ? "Proposing…" : "Propose merge"}
                </button>
              </div>
            </form>
          ) : null}

          {mode === "approve" && kept ? (
            <div aria-describedby="duplicate-approve-text" aria-labelledby="duplicate-approve-title" className="ministry-confirm event-confirm" role="alertdialog">
              <strong id="duplicate-approve-title">Merge into {kept.displayName}&apos;s record?</strong>
              <p id="duplicate-approve-text">
                This cannot be undone. The other record becomes Merged and is kept as history; its attendance marks, current
                ministries, membership number (if needed) and sign-in account move to the kept record.
              </p>
              <div className="ministry-actions">
                <button autoFocus className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Not yet</button>
                <button className="workspace-primary-button" disabled={isSaving} onClick={() => void approve()} type="button">
                  {isSaving ? "Merging…" : "Merge records"}
                </button>
              </div>
            </div>
          ) : null}

          {mode === "decline" ? (
            <div aria-labelledby="duplicate-decline-title" className="ministry-confirm" role="alertdialog">
              <strong id="duplicate-decline-title">{review.proposedByYou ? "Withdraw your proposal?" : "Decline this merge?"}</strong>
              <p>The review goes back to waiting for a decision. Nothing is changed.</p>
              <div className="ministry-actions">
                <button autoFocus className="workspace-select-button" disabled={isSaving} onClick={close} type="button">Back</button>
                <button
                  className="workspace-danger-button"
                  disabled={isSaving}
                  onClick={() =>
                    void run(
                      () => declineMerge(organizationId, review.id),
                      review.proposedByYou ? "Proposal withdrawn." : "Merge declined. The review is open again.",
                    )
                  }
                  type="button"
                >
                  {isSaving ? "Saving…" : review.proposedByYou ? "Withdraw proposal" : "Decline merge"}
                </button>
              </div>
            </div>
          ) : null}
          {error ? <Notice alert message={error} title="Not saved" /> : null}
        </section>
      ) : null}
    </>
  );
}
