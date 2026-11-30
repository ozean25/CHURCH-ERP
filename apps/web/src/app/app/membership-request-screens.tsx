"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  decideMembershipRequest,
  createMembershipRequest,
  getMembershipRequest,
  getMembershipRequestQueue,
  getMyMembershipRequest,
  getMyMembershipRequests,
  getRequestableOrganizations,
  membershipRequestDate,
  membershipRequestError,
  membershipRequestStatusLabel,
  MembershipRequestApiError,
  type MembershipRequest,
  type MembershipRequestList,
  type OrganizationList,
  type RequestableOrganization,
} from "./membership-requests-api";
import { getActiveOrganizationId } from "./members-api";

const PAGE_SIZE = 25;
const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
type QueueStatus = "PENDING_VERIFICATION" | "PENDING_APPROVAL" | null;

function RequestStatus({ status }: { status: MembershipRequest["status"] }) {
  return (
    <span
      className={`workspace-status workspace-status-${status
        .toLowerCase()
        .replaceAll("_", "-")}`}
    >
      {membershipRequestStatusLabel(status)}
    </span>
  );
}

function RequestTable({
  result,
  showOrganization,
}: {
  result: MembershipRequestList;
  showOrganization: boolean;
}) {
  return (
    <div className="workspace-table-scroll">
      <table className="workspace-table">
        <thead>
          <tr>
            <th>Applicant</th>
            {showOrganization ? <th>Organization</th> : null}
            <th>Submitted</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((request) => (
            <tr key={request.id}>
              <td>
                <Link
                  className="workspace-record-link"
                  href={`/app/requests/${request.id}`}
                >
                  <strong>{request.person.displayName}</strong>
                </Link>
                {request.source === "STAFF_ADDED" ? (
                  <small className="request-source-label"> · Added by staff</small>
                ) : null}
              </td>
              {showOrganization ? (
                <td>{request.organizationName ?? "Current organization"}</td>
              ) : null}
              <td className="workspace-muted-cell">
                {membershipRequestDate(request.submittedAt)}
              </td>
              <td>
                <RequestStatus status={request.status} />
              </td>
            </tr>
          ))}
          {result.items.length === 0 ? (
            <tr>
              <td colSpan={showOrganization ? 4 : 3}>
                No membership requests to display.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function Pagination({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pageCount <= 1) return null;
  return (
    <div
      aria-label="Membership request pagination"
      className="workspace-list-toolbar"
      role="group"
    >
      <span>
        Page {page} of {pageCount}
      </span>
      <div>
        <button
          className="workspace-select-button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="workspace-select-button"
          disabled={page >= pageCount}
          onClick={() => onChange(page + 1)}
          type="button"
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function MembershipRequestsScreen() {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [myPage, setMyPage] = useState(1);
  const [queuePage, setQueuePage] = useState(1);
  const [queueStatus, setQueueStatus] = useState<QueueStatus>(null);
  const [refresh, setRefresh] = useState(0);
  const [myState, setMyState] = useState<{
    key: string;
    result?: MembershipRequestList;
    error?: string;
  } | null>(null);
  const [queueState, setQueueState] = useState<{
    key: string;
    result?: MembershipRequestList;
    error?: string;
  } | null>(null);

  const myKey = `${myPage}:${refresh}`;
  const queueKey = organizationId
    ? `${organizationId}:${queuePage}:${queueStatus ?? "all"}:${refresh}`
    : null;
  const myResult = myState?.key === myKey ? myState.result : undefined;
  const myError = myState?.key === myKey ? myState.error : undefined;
  const queueResult =
    queueKey && queueState?.key === queueKey ? queueState.result : undefined;
  const queueError =
    queueKey && queueState?.key === queueKey ? queueState.error : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void getMyMembershipRequests({
      page: myPage,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setMyState({ key: myKey, result });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMyState({ key: myKey, error: membershipRequestError(error) });
        }
      });
    return () => controller.abort();
  }, [myKey, myPage]);

  useEffect(() => {
    if (!organizationId || !queueKey) return;
    const controller = new AbortController();
    void getMembershipRequestQueue(organizationId, {
      page: queuePage,
      pageSize: PAGE_SIZE,
      status: queueStatus,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setQueueState({ key: queueKey, result });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setQueueState({
            key: queueKey,
            error: membershipRequestError(error),
          });
        }
      });
    return () => controller.abort();
  }, [organizationId, queueKey, queuePage, queueStatus]);

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · WORKFLOW</p>
          <h1>Membership requests</h1>
          <p className="workspace-page-description">
            Submit a request or review requests within your authorized
            organization.
          </p>
        </div>
        <Link className="workspace-primary-button" href="/app/requests/new">
          <span aria-hidden="true">+</span> Start request
        </Link>
      </div>

      <section
        aria-busy={!myResult && !myError}
        aria-labelledby="my-membership-requests-title"
        className="workspace-panel workspace-list-panel"
      >
        <div className="workspace-list-toolbar">
          <div>
            <h2 id="my-membership-requests-title">My requests</h2>
            <p>Requests submitted from your verified account.</p>
          </div>
        </div>
        {myError ? (
          <div className="workspace-inline-notice" role="alert">
            <strong>Could not load your requests</strong>
            <span>{myError}</span>
            {myError.startsWith("Your sign-in has ended") ? (
              <Link href="/login">Sign in</Link>
            ) : (
              <button
                className="workspace-select-button"
                onClick={() => setRefresh((current) => current + 1)}
                type="button"
              >
                Try again
              </button>
            )}
          </div>
        ) : myResult ? (
          <>
            <RequestTable result={myResult} showOrganization />
            <Pagination
              onChange={setMyPage}
              page={myPage}
              total={myResult.total}
            />
          </>
        ) : (
          <p className="workspace-empty-panel" role="status">
            Loading your requests…
          </p>
        )}
      </section>

      {!organizationId ? (
        <section className="workspace-panel workspace-empty-panel" role="status">
          <span aria-hidden="true">i</span>
          <h2>Choose an organization to review requests</h2>
          <p>
            Reviewer access is checked by the service for the organization you
            select.
          </p>
          <Link className="workspace-primary-button" href="/organizations">
            Choose organization
          </Link>
        </section>
      ) : (
        <section
          aria-busy={!queueResult && !queueError}
          aria-labelledby="membership-review-queue-title"
          className="workspace-panel workspace-list-panel"
        >
          <div className="workspace-list-toolbar">
            <div>
              <h2 id="membership-review-queue-title">Review queue</h2>
              <p>Current organization · reviewer access is server-authorized.</p>
            </div>
            <label className="workspace-filter-select">
              <span className="visually-hidden">
                Filter membership requests by stage
              </span>
              <select
                className="workspace-select-button"
                onChange={(event) => {
                  setQueuePage(1);
                  setQueueStatus(
                    event.target.value === "PENDING_VERIFICATION" ||
                      event.target.value === "PENDING_APPROVAL"
                      ? event.target.value
                      : null,
                  );
                }}
                value={queueStatus ?? ""}
              >
                <option value="">All review stages</option>
                <option value="PENDING_VERIFICATION">
                  Pending verification
                </option>
                <option value="PENDING_APPROVAL">Pending approval</option>
              </select>
            </label>
          </div>
          {queueError ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Review queue unavailable</strong>
              <span>
                {queueError}
                {queueError.includes("not authorized")
                  ? " Membership Secretaries can review requests for their assigned organization."
                  : ""}
              </span>
              {queueError.startsWith("Your sign-in has ended") ? (
                <Link href="/login">Sign in</Link>
              ) : !queueError.includes("not authorized") ? (
                <button
                  className="workspace-select-button"
                  onClick={() => setRefresh((current) => current + 1)}
                  type="button"
                >
                  Try again
                </button>
              ) : null}
            </div>
          ) : queueResult ? (
            <>
              <RequestTable result={queueResult} showOrganization={false} />
              <Pagination
                onChange={setQueuePage}
                page={queuePage}
                total={queueResult.total}
              />
            </>
          ) : (
            <p className="workspace-empty-panel" role="status">
              Loading review queue…
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function MembershipRequestFormScreen() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [organizationPage, setOrganizationPage] = useState(1);
  const [organizationState, setOrganizationState] = useState<{
    key: string;
    result?: OrganizationList;
    error?: string;
  } | null>(null);
  const [selectedOrganization, setSelectedOrganization] =
    useState<RequestableOrganization | null>(null);
  const [givenName, setGivenName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState<MembershipRequest | null>(null);
  const organizationKey = `${debouncedQuery}:${organizationPage}`;
  const organizationResult =
    organizationState?.key === organizationKey
      ? organizationState.result
      : undefined;
  const organizationError =
    organizationState?.key === organizationKey
      ? organizationState.error
      : undefined;

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        setOrganizationPage(1);
        setDebouncedQuery(query.trim());
      },
      250,
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    void getRequestableOrganizations({
      query: debouncedQuery,
      page: organizationPage,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setOrganizationState({ key: organizationKey, result });
        }
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setOrganizationState({
            key: organizationKey,
            error: membershipRequestError(requestError),
          });
        }
      });
    return () => controller.abort();
  }, [debouncedQuery, organizationKey, organizationPage]);

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitted(null);
    if (!selectedOrganization) {
      setError("Choose an organization before submitting your request.");
      return;
    }

    setIsSubmitting(true);
    try {
      const request = await createMembershipRequest({
        organizationId: selectedOrganization.id,
        givenName: givenName.trim(),
        ...(middleName.trim() ? { middleName: middleName.trim() } : {}),
        ...(familyName.trim() ? { familyName: familyName.trim() } : {}),
      });
      setSubmitted(request);
    } catch (requestError: unknown) {
      setError(membershipRequestError(requestError));
    } finally {
      setIsSubmitting(false);
    }
  }

  const organizations = [...(organizationResult?.items ?? [])];
  if (
    selectedOrganization &&
    !organizations.some(({ id }) => id === selectedOrganization.id)
  ) {
    organizations.unshift(selectedOrganization);
  }

  return (
    <>
      <div className="workflow-backlink">
        <Link href="/app/requests">← Back to membership requests</Link>
        <span>Secure self-service request</span>
      </div>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · WORKFLOW</p>
          <h1>Start a membership request</h1>
          <p className="workspace-page-description">
            Submit a request to an active organization. A request is not a
            membership until it has been reviewed and approved.
          </p>
        </div>
      </div>
      {submitted ? (
        <section className="workspace-panel workspace-empty-panel" role="status">
          <span aria-hidden="true">✓</span>
          <h2>Request submitted</h2>
          <p>
            Your request is pending verification at{" "}
            {selectedOrganization?.name ?? "the selected organization"}.
            Reviewers have not been notified by this service.
          </p>
          <Link className="workspace-primary-button" href="/app/requests">
            View my requests
          </Link>
        </section>
      ) : (
        <form className="workspace-panel workflow-form" onSubmit={submitRequest}>
          <div className="workflow-warning">
            <strong>Verified account required</strong>
            <span>
              Your verified account email will be associated with this request.
              Do not enter contact details or additional sensitive information.
            </span>
          </div>
          <fieldset className="workflow-fieldset">
            <legend>Organization</legend>
            <div className="workflow-fields-grid">
              <label className="workflow-field workflow-field-wide" htmlFor="request-organization-search">
                <span>Find an active organization</span>
                <input
                  autoComplete="off"
                  id="request-organization-search"
                  maxLength={100}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search organization names"
                  type="search"
                  value={query}
                />
              </label>
              <label className="workflow-field workflow-field-wide" htmlFor="request-organization">
                <span>Organization</span>
                <select
                  id="request-organization"
                  onChange={(event) => {
                    setSelectedOrganization(
                      organizations.find(
                        ({ id }) => id === event.target.value,
                      ) ?? null,
                    );
                  }}
                  value={selectedOrganization?.id ?? ""}
                >
                  <option value="">Choose an organization</option>
                  {organizations.map((organization) => (
                    <option key={organization.id} value={organization.id}>
                      {organization.name} · {organization.type}
                    </option>
                  ))}
                </select>
                {organizationError ? (
                  <small role="alert">
                    {organizationError}
                    {organizationError.startsWith(
                      "Your sign-in has ended",
                    ) ? (
                      <>
                        {" "}
                        <Link href="/login">Sign in</Link>
                      </>
                    ) : null}
                  </small>
                ) : null}
                {organizationResult?.items.length === 0 &&
                !organizationError ? (
                  <small>No active organizations match this search.</small>
                ) : null}
              </label>
            </div>
            {organizationResult ? (
              <Pagination
                onChange={setOrganizationPage}
                page={organizationPage}
                total={
                  organizationResult.hasMore
                    ? organizationPage * PAGE_SIZE + 1
                    : organizationPage * PAGE_SIZE
                }
              />
            ) : null}
          </fieldset>
          <fieldset className="workflow-fieldset">
            <legend>Applicant details</legend>
            <div className="workflow-fields-grid">
              <label className="workflow-field" htmlFor="request-given-name">
                <span>Given name<b aria-hidden="true"> *</b></span>
                <input
                  autoComplete="given-name"
                  id="request-given-name"
                  maxLength={100}
                  onChange={(event) => setGivenName(event.target.value)}
                  required
                  value={givenName}
                />
              </label>
              <label className="workflow-field" htmlFor="request-middle-name">
                <span>Middle name</span>
                <input
                  autoComplete="additional-name"
                  id="request-middle-name"
                  maxLength={100}
                  onChange={(event) => setMiddleName(event.target.value)}
                  value={middleName}
                />
              </label>
              <label className="workflow-field" htmlFor="request-family-name">
                <span>Family name</span>
                <input
                  autoComplete="family-name"
                  id="request-family-name"
                  maxLength={100}
                  onChange={(event) => setFamilyName(event.target.value)}
                  value={familyName}
                />
              </label>
            </div>
          </fieldset>
          {error ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Request not submitted</strong>
              <span>{error}</span>
              {error.startsWith("Your sign-in has ended") ? (
                <Link href="/login">Sign in</Link>
              ) : null}
            </div>
          ) : null}
          <div className="workflow-form-footer">
            <Link className="workflow-cancel-link" href="/app/requests">
              Cancel
            </Link>
            <button
              className="workspace-primary-button"
              disabled={isSubmitting || !selectedOrganization}
              type="submit"
            >
              {isSubmitting ? "Submitting…" : "Submit request"}
            </button>
          </div>
        </form>
      )}
      <p className="workflow-footnote">
        Requests move through verification and approval. Submission alone does
        not create membership or send a notification.
      </p>
    </>
  );
}

export function MembershipRequestRecordScreen({
  requestId,
}: {
  requestId: string;
}) {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [state, setState] = useState<{
    key: string;
    request?: MembershipRequest;
    ownerView?: boolean;
    error?: string;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const [isActing, setIsActing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const requestKey = `${requestId}:${organizationId ?? ""}:${refresh}`;
  const current = state?.key === requestKey ? state : null;

  useEffect(() => {
    const controller = new AbortController();
    void getMyMembershipRequest(requestId, controller.signal)
      .then((request) => {
        if (!controller.signal.aborted) {
          setState({ key: requestKey, request, ownerView: true });
        }
      })
      .catch(async (ownerError: unknown) => {
        if (controller.signal.aborted) return;
        if (
          !(ownerError instanceof MembershipRequestApiError) ||
          ownerError.status !== 404
        ) {
          setState({
            key: requestKey,
            error: membershipRequestError(ownerError),
          });
          return;
        }
        if (!organizationId) {
          setState({
            key: requestKey,
            error:
              "Choose the request’s organization to access reviewer details.",
          });
          return;
        }
        try {
          const request = await getMembershipRequest(
            organizationId,
            requestId,
            controller.signal,
          );
          if (!controller.signal.aborted) {
            setState({ key: requestKey, request, ownerView: false });
          }
        } catch (reviewError: unknown) {
          if (!controller.signal.aborted) {
            setState({
              key: requestKey,
              error: membershipRequestError(reviewError),
            });
          }
        }
      });
    return () => controller.abort();
  }, [organizationId, requestId, requestKey]);

  async function decide(action: "verify" | "approve" | "reject") {
    if (!organizationId || !current?.request) return;
    if (
      (action === "approve" || action === "reject") &&
      !window.confirm(
        action === "approve"
          ? "Approve this membership request?"
          : "Reject this membership request?",
      )
    ) {
      return;
    }

    setIsActing(true);
    setActionError("");
    try {
      const request = await decideMembershipRequest(
        organizationId,
        requestId,
        action,
      );
      setState({ key: requestKey, request, ownerView: false });
    } catch (error: unknown) {
      setActionError(membershipRequestError(error));
    } finally {
      setIsActing(false);
    }
  }

  if (!current) {
    return <p className="workspace-empty-panel" role="status">Loading membership request…</p>;
  }
  if (current.error) {
    return (
      <>
        <div className="workflow-backlink">
          <Link href="/app/requests">← Back to membership requests</Link>
        </div>
        <div className="workspace-inline-notice" role="alert">
          <strong>Request unavailable</strong>
          <span>{current.error}</span>
          {current.error.startsWith("Your sign-in has ended") ? (
            <Link href="/login">Sign in</Link>
          ) : (
            <button
              className="workspace-select-button"
              onClick={() => setRefresh((value) => value + 1)}
              type="button"
            >
              Try again
            </button>
          )}
        </div>
      </>
    );
  }
  if (!current.request) return null;

  const request = current.request;
  const canVerify =
    !current.ownerView && request.status === "PENDING_VERIFICATION";
  const canDecide =
    !current.ownerView && request.status === "PENDING_APPROVAL";
  return (
    <>
      <div className="workflow-backlink">
        <Link href="/app/requests">← Back to membership requests</Link>
        <span>{current.ownerView ? "Your request" : "Authorized review"}</span>
      </div>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · MEMBERSHIP REQUEST</p>
          <h1>{request.person.displayName}</h1>
          <p className="workspace-page-description">
            {request.organizationName ?? "Current organization"} ·{" "}
            {request.source === "STAFF_ADDED" ? "Added by staff" : "Submitted"}{" "}
            {membershipRequestDate(request.submittedAt)}
          </p>
        </div>
        <RequestStatus status={request.status} />
      </div>
      <section className="workspace-panel workflow-detail-panel">
        <div className="workspace-panel-heading">
          <div>
            <h2>Request details</h2>
            <p>
              {current.ownerView
                ? "Status updates are shown here."
                : "Review only the minimum information needed for this decision."}
            </p>
          </div>
        </div>
        <dl className="workspace-settings-list">
          <div>
            <dt>Given name</dt>
            <dd>{request.person.givenName}</dd>
          </div>
          <div>
            <dt>Middle name</dt>
            <dd>{request.person.middleName || "—"}</dd>
          </div>
          <div>
            <dt>Family name</dt>
            <dd>{request.person.familyName || "—"}</dd>
          </div>
          <div>
            <dt>Submitted</dt>
            <dd>{membershipRequestDate(request.submittedAt)}</dd>
          </div>
        </dl>
      </section>
      {actionError ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Action not completed</strong>
          <span>{actionError}</span>
        </div>
      ) : null}
      {canVerify || canDecide ? (
        <section className="workspace-panel workflow-specific-panel">
          <div className="workspace-panel-heading">
            <div>
              <h2>Available decision</h2>
              <p>
                Decisions are checked and recorded by the service in your
                organization’s scope.
              </p>
            </div>
          </div>
          <div className="workflow-disabled-actions">
            {canVerify ? (
              <button
                className="workspace-primary-button"
                disabled={isActing}
                onClick={() => void decide("verify")}
                type="button"
              >
                Verify request
              </button>
            ) : null}
            {canDecide ? (
              <>
                <button
                  disabled={isActing}
                  onClick={() => void decide("reject")}
                  type="button"
                >
                  Reject request
                </button>
                <button
                  className="workspace-primary-button"
                  disabled={isActing}
                  onClick={() => void decide("approve")}
                  type="button"
                >
                  Approve request
                </button>
              </>
            ) : null}
          </div>
        </section>
      ) : null}
      <p className="workflow-footnote">
        Membership Secretary review is required. Submission or verification
        alone does not grant membership.
      </p>
    </>
  );
}
