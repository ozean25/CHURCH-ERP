"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  ASSIGNABLE_ROLES,
  assignmentCreateError,
  assignmentDate,
  assignmentListError,
  assignmentRevokeError,
  AssignmentApiError,
  createAssignment,
  getSignedInEmail,
  listAssignments,
  MFA_REQUIRED_ROLES,
  revokeAssignment,
  roleLabel,
  SIGNED_OUT_MESSAGE,
  type AssignableRole,
  type Assignment,
} from "./assignments-api";
import { getActiveOrganizationId } from "./members-api";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;

type ListState =
  | { key: string; status: "ready"; items: Assignment[] }
  | { key: string; status: "error"; message: string; notPermitted: boolean };

function SignInLink({ message }: { message: string }) {
  return message === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null;
}

export function AssignmentsScreen() {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [refresh, setRefresh] = useState(0);
  const [listState, setListState] = useState<ListState | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const listKey = organizationId ? `${organizationId}:${refresh}` : null;
  const current = listKey && listState?.key === listKey ? listState : null;

  useEffect(() => {
    if (!organizationId || !listKey) return;
    const controller = new AbortController();
    void listAssignments(organizationId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setListState({ key: listKey, status: "ready", items });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setListState({
            key: listKey,
            status: "error",
            message: assignmentListError(error),
            notPermitted: error instanceof AssignmentApiError && error.status === 403,
          });
        }
      });
    return () => controller.abort();
  }, [organizationId, listKey]);

  useEffect(() => {
    let cancelled = false;
    void getSignedInEmail()
      .then((email) => {
        if (!cancelled) setSignedInEmail(email.toLowerCase());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = (message: string | null) => {
    setNotice(message);
    setRefresh((value) => value + 1);
  };

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">ADMINISTRATION · ACCESS</p>
          <h1>Assignments and roles</h1>
          <p className="workspace-page-description">
            Give people a role in this organization or remove it. Changes take
            effect on their next request and are recorded in the audit history.
          </p>
        </div>
      </div>

      {!organizationId ? (
        <div className="workspace-inline-notice" role="status">
          <strong>No organization selected</strong>
          <span>
            <Link href="/organizations">Choose an organization</Link> to manage
            its roles.
          </span>
        </div>
      ) : current?.status === "error" ? (
        <div className="workspace-inline-notice" role={current.notPermitted ? "status" : "alert"}>
          <strong>{current.notPermitted ? "Not available for your role" : "Could not load roles"}</strong>
          <span>{current.message}</span>
          <SignInLink message={current.message} />
          {!current.notPermitted && current.message !== SIGNED_OUT_MESSAGE ? (
            <button className="workspace-select-button" onClick={() => reload(null)} type="button">
              Try again
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <AssignForm
            organizationId={organizationId}
            onAssigned={(assignment) =>
              reload(`${assignment.email} now has the ${roleLabel(assignment.role)} role.`)
            }
          />

          {notice ? (
            <div className="workspace-inline-notice workspace-inline-notice-success" role="status">
              <strong>Done</strong>
              <span>{notice}</span>
            </div>
          ) : null}

          <section
            aria-busy={!current}
            aria-labelledby="assignments-title"
            className="workspace-panel workspace-list-panel workspace-admin-table"
          >
            <div className="workspace-list-toolbar">
              <div>
                <h2 id="assignments-title">People with a role</h2>
                <p>Active roles in this organization.</p>
              </div>
            </div>
            {!current ? (
              <p className="workspace-empty-panel" role="status">Loading roles…</p>
            ) : current.items.length === 0 ? (
              <p className="workspace-empty-panel">No one has a role in this organization yet.</p>
            ) : (
              <div className="workspace-table-scroll">
                <table className="workspace-table workspace-table-wrap">
                  <thead>
                    <tr>
                      <th scope="col">Account</th>
                      <th scope="col">Role</th>
                      <th className="assignment-since" scope="col">Since</th>
                      <th scope="col"><span className="visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.items.map((assignment) => (
                      <AssignmentRow
                        assignment={assignment}
                        isOwn={signedInEmail === assignment.email.toLowerCase()}
                        key={assignment.id}
                        onRevoked={() =>
                          reload(`${assignment.email} no longer has the ${roleLabel(assignment.role)} role.`)
                        }
                        onStale={(message) => reload(message)}
                        organizationId={organizationId}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

function AssignForm({
  organizationId,
  onAssigned,
}: {
  organizationId: string;
  onAssigned: (assignment: Assignment) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AssignableRole | "">("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const hintId = useId();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || !role) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const assignment = await createAssignment(organizationId, {
        email: email.trim(),
        role,
      });
      setEmail("");
      setRole("");
      onAssigned(assignment);
    } catch (caught) {
      setError(assignmentCreateError(caught));
    } finally {
      setIsSubmitting(false);
    }
  }

  const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(" ");

  return (
    <form aria-labelledby="assign-role-title" className="workspace-panel workflow-form" onSubmit={submit}>
      <fieldset className="workflow-fieldset" disabled={isSubmitting}>
        <legend id="assign-role-title">Assign a role</legend>
        <div className="workflow-fields-grid">
          <label className="workflow-field" htmlFor="assignment-email">
            <span>Account email<b aria-hidden="true"> *</b></span>
            <input
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
              id="assignment-email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="workflow-field" htmlFor="assignment-role">
            <span>Role<b aria-hidden="true"> *</b></span>
            <select
              aria-describedby={describedBy}
              id="assignment-role"
              onChange={(event) => setRole(event.target.value as AssignableRole | "")}
              required
              value={role}
            >
              <option value="">Choose a role</option>
              {ASSIGNABLE_ROLES.map((value) => (
                <option key={value} value={value}>
                  {roleLabel(value)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <small className="workflow-field-help" id={hintId}>
          The person must already have a verified account.
          {role && MFA_REQUIRED_ROLES.includes(role)
            ? ` The ${roleLabel(role)} role also requires them to have set up an authenticator.`
            : ""}
        </small>
      </fieldset>
      {error ? (
        <div className="workspace-inline-notice" id={errorId} role="alert">
          <strong>Role not assigned</strong>
          <span>{error}</span>
          <SignInLink message={error} />
        </div>
      ) : null}
      <div className="workflow-form-footer">
        <button className="workspace-primary-button" disabled={isSubmitting || !role || !email.trim()} type="submit">
          {isSubmitting ? "Assigning…" : "Assign role"}
        </button>
      </div>
    </form>
  );
}

function AssignmentRow({
  assignment,
  isOwn,
  organizationId,
  onRevoked,
  onStale,
}: {
  assignment: Assignment;
  isOwn: boolean;
  organizationId: string;
  onRevoked: () => void;
  onStale: (message: string) => void;
}) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  // Focus moves into the confirmation and, on cancel, back to its trigger.
  const returnFocus = useRef(false);
  const label = roleLabel(assignment.role);

  useEffect(() => {
    if (isConfirming) {
      confirmRef.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      removeRef.current?.focus();
    }
  }, [isConfirming]);

  async function revoke() {
    setIsRevoking(true);
    setError(null);
    try {
      await revokeAssignment(organizationId, assignment.id);
      onRevoked();
    } catch (caught) {
      const message = assignmentRevokeError(caught);
      if (caught instanceof AssignmentApiError && caught.status === 404) {
        onStale(message);
        return;
      }
      setError(message);
      setIsRevoking(false);
    }
  }

  function cancel() {
    returnFocus.current = true;
    setIsConfirming(false);
    setError(null);
  }

  return (
    <tr>
      <td>
        <span className="workspace-assignment-person">
          <strong className="assignment-email">{assignment.email}</strong>
          {isOwn ? <small>You</small> : null}
        </span>
      </td>
      <td>{label}</td>
      <td className="assignment-since">{assignmentDate(assignment.createdAt)}</td>
      <td>
        {isOwn ? (
          <small>Your own access can&apos;t be changed here.</small>
        ) : isConfirming ? (
          <div
            aria-label={`Confirm removing ${label} from ${assignment.email}`}
            className="assignment-confirm"
            role="group"
          >
            <span>
              Remove {label} from {assignment.email}? They lose this access on
              their next request.
            </span>
            <button
              className="workspace-danger-button"
              disabled={isRevoking}
              onClick={revoke}
              ref={confirmRef}
              type="button"
            >
              {isRevoking ? "Removing…" : "Remove role"}
            </button>
            <button className="workspace-select-button" disabled={isRevoking} onClick={cancel} type="button">
              Cancel
            </button>
            {error ? (
              <span className="assignment-confirm-error" role="alert">
                {error} <SignInLink message={error} />
              </span>
            ) : null}
          </div>
        ) : (
          <button
            aria-label={`Remove ${label} from ${assignment.email}`}
            className="workspace-select-button"
            onClick={() => setIsConfirming(true)}
            ref={removeRef}
            type="button"
          >
            Remove
          </button>
        )}
      </td>
    </tr>
  );
}
