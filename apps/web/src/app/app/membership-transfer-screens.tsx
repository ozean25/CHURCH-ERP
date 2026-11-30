"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import {
  getActiveOrganizationId,
  getMembers,
  memberRequestError,
  type MemberRecord,
} from "./members-api";
import {
  createMembershipTransfer,
  getMembershipTransfer,
  getMembershipTransfers,
  getTransferOrganizations,
  membershipTransferDate,
  membershipTransferError,
  membershipTransferStatusLabel,
  reviewMembershipTransfer,
  type MembershipTransfer,
  type MembershipTransferList,
  type TransferOrganization,
} from "./membership-transfers-api";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const PAGE_SIZE = 25;

function OrganizationRequired() {
  return (
    <section className="workspace-panel workspace-empty-panel" role="status">
      <span aria-hidden="true">i</span>
      <h2>Choose an organization</h2>
      <p>Select and verify an organization before managing its transfers.</p>
      <Link className="workspace-primary-button" href="/organizations">
        Choose organization
      </Link>
    </section>
  );
}

function TransferStatus({ status }: { status: string }) {
  const tone =
    status === "COMPLETED"
      ? "workspace-status-completed"
      : status === "REJECTED"
        ? "workspace-status-rejected"
        : "workspace-status-pending";
  return (
    <span className={`workspace-status ${tone}`}>
      {membershipTransferStatusLabel(status)}
    </span>
  );
}

function TransferTable({ result }: { result: MembershipTransferList }) {
  if (result.items.length === 0) {
    return (
      <div className="workspace-empty-panel" role="status">
        <h3>No transfers found</h3>
        <p>Transfers for this organization will appear here.</p>
      </div>
    );
  }
  return (
    <div className="workspace-table-scroll">
      <table className="workspace-table">
        <thead>
          <tr>
            <th>Member</th>
            <th>From</th>
            <th>To</th>
            <th>Source status</th>
            <th>Transfer status</th>
            <th>Initiated</th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((transfer) => (
            <tr key={transfer.id}>
              <td>
                <Link
                  className="workspace-record-link"
                  href={`/app/transfers/${transfer.id}`}
                >
                  <strong>{transfer.member.name}</strong>
                </Link>
              </td>
              <td>{transfer.sourceOrganization.name}</td>
              <td>{transfer.targetOrganization.name}</td>
              <td>
                {membershipTransferStatusLabel(
                  transfer.member.sourceMembershipStatus,
                )}
              </td>
              <td>
                <TransferStatus status={transfer.status} />
              </td>
              <td>{membershipTransferDate(transfer.initiatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MembershipTransfersScreen() {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [refresh, setRefresh] = useState(0);
  const [pageSelection, setPageSelection] = useState<{
    organizationId: string | null;
    page: number;
  }>({ organizationId: null, page: 1 });
  const page =
    pageSelection.organizationId === organizationId
      ? pageSelection.page
      : 1;
  const [state, setState] = useState<{
    key: string;
    result?: MembershipTransferList;
    error?: string;
  } | null>(null);
  const key = organizationId ? `${organizationId}:${page}:${refresh}` : null;
  const result = key && state?.key === key ? state.result : undefined;
  const error = key && state?.key === key ? state.error : undefined;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getMembershipTransfers(organizationId, {
      page,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted) setState({ key, result: response });
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setState({ key, error: membershipTransferError(requestError) });
        }
      });
    return () => controller.abort();
  }, [key, organizationId, page]);

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · WORKFLOW</p>
          <h1>Membership transfers</h1>
          <p className="workspace-page-description">
            Review same-tenant transfers while keeping membership data limited
            to the approved workflow.
          </p>
        </div>
        <Link className="workspace-primary-button" href="/app/transfers/new">
          <span aria-hidden="true">+</span> Initiate transfer
        </Link>
      </div>
      <div className="workspace-section-caption">
        <span>Transfers visible to you in the selected organization</span>
        <span>Receiving reviewers see only the member name and source status</span>
      </div>
      {!organizationId ? (
        <OrganizationRequired />
      ) : error ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Could not load transfers</strong>
          <span>{error}</span>
          {error.startsWith("Your sign-in has ended") ? (
            <SignInAgainLink />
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
      ) : result ? (
        <section
          aria-busy="false"
          aria-label="Membership transfers"
          className="workspace-panel workspace-list-panel"
        >
          <div className="workspace-list-toolbar">
            <div>
              <h2>Transfer queue</h2>
              <p>{result.total} transfer(s) available in this organization.</p>
            </div>
          </div>
          <TransferTable result={result} />
          {result.total > PAGE_SIZE ? (
            <div
              aria-label="Membership transfer pagination"
              className="workspace-list-toolbar"
              role="group"
            >
              <span>
                Page {page} of {Math.max(1, Math.ceil(result.total / PAGE_SIZE))}
              </span>
              <div>
                <button
                  className="workspace-select-button"
                  disabled={page <= 1}
                  onClick={() =>
                    setPageSelection({
                      organizationId,
                      page: Math.max(1, page - 1),
                    })
                  }
                  type="button"
                >
                  Previous
                </button>
                <button
                  className="workspace-select-button"
                  disabled={page >= Math.ceil(result.total / PAGE_SIZE)}
                  onClick={() =>
                    setPageSelection({ organizationId, page: page + 1 })
                  }
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <p className="workspace-loading" role="status">
          Loading transfers…
        </p>
      )}
    </>
  );
}

export function MembershipTransferFormScreen() {
  const router = useRouter();
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [memberQuery, setMemberQuery] = useState("");
  const [optionsState, setOptionsState] = useState<{
    key: string;
    members?: MemberRecord[];
    organizations?: TransferOrganization[];
    error?: string;
  } | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [targetOrganizationId, setTargetOrganizationId] = useState("");
  const [memberAuthorized, setMemberAuthorized] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const optionsKey = organizationId
    ? `${organizationId}:${memberQuery.trim()}`
    : null;
  const currentOptions =
    optionsKey && optionsState?.key === optionsKey ? optionsState : null;
  const members = currentOptions?.members ?? [];
  const organizations = currentOptions?.organizations ?? [];
  const loading = Boolean(optionsKey && !currentOptions);
  const loadError = currentOptions?.error ?? "";

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    void Promise.all([
      getMembers(organizationId, {
        page: 1,
        pageSize: 100,
        query: memberQuery.trim(),
        status: "ACTIVE",
        signal: controller.signal,
      }),
      getTransferOrganizations(organizationId, controller.signal),
    ])
      .then(([memberList, availableOrganizations]) => {
        if (controller.signal.aborted) return;
        const key = `${organizationId}:${memberQuery.trim()}`;
        setOptionsState({
          key,
          members: memberList.items,
          organizations: availableOrganizations,
        });
        setSelectedMemberId(
          memberList.items.length === 1 ? memberList.items[0].id : "",
        );
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setOptionsState({
            key: `${organizationId}:${memberQuery.trim()}`,
            error:
              error instanceof Error && error.name === "MemberApiError"
                ? memberRequestError(error)
                : membershipTransferError(error),
          });
        }
      });
    return () => controller.abort();
  }, [memberQuery, organizationId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId || !selectedMemberId || !targetOrganizationId) {
      setSubmitError("Choose an active membership and receiving organization.");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const transfer = await createMembershipTransfer(organizationId, {
        membershipId: selectedMemberId,
        targetOrganizationId,
        memberAuthorized,
      });
      router.push(`/app/transfers/${transfer.id}`);
    } catch (error) {
      setSubmitError(membershipTransferError(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="workflow-backlink">
        <Link href="/app/transfers">← Back to transfers</Link>
        <span>Same-tenant transfer</span>
      </div>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · WORKFLOW</p>
          <h1>Initiate a transfer</h1>
          <p className="workspace-page-description">
            The source membership remains active until the receiving
            Membership Secretary accepts the transfer.
          </p>
        </div>
      </div>
      {!organizationId ? (
        <OrganizationRequired />
      ) : loading ? (
        <p className="workspace-loading" role="status">
          Loading eligible memberships and organizations…
        </p>
      ) : loadError ? (
        <div className="workspace-inline-notice" role="alert">
          <strong>Could not load transfer options</strong>
          <span>{loadError}</span>
        </div>
      ) : (
        <form className="workspace-panel workflow-form" onSubmit={submit}>
          <div className="workflow-form-group">
            <h2>Member and destination</h2>
            <div className="workflow-fields-grid">
              <label className="workflow-field">
                <span>Search active members</span>
                <input
                  maxLength={100}
                  onChange={(event) => {
                    setSelectedMemberId("");
                    setMemberQuery(event.target.value);
                  }}
                  placeholder="Search by name or membership number"
                  type="search"
                  value={memberQuery}
                />
              </label>
              <label className="workflow-field">
                <span>Active source membership</span>
                <select
                  onChange={(event) => setSelectedMemberId(event.target.value)}
                  required
                  value={selectedMemberId}
                >
                  <option value="">Choose an active member</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.person.displayName}
                      {member.membershipNumber
                        ? ` · ${member.membershipNumber}`
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workflow-field">
                <span>Receiving organization</span>
                <select
                  onChange={(event) =>
                    setTargetOrganizationId(event.target.value)
                  }
                  required
                  value={targetOrganizationId}
                >
                  <option value="">Choose an organization</option>
                  {organizations.map((organization) => (
                    <option key={organization.id} value={organization.id}>
                      {organization.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          {members.length === 0 || organizations.length === 0 ? (
            <div className="workflow-warning" role="status">
              <strong>Transfer cannot be initiated</strong>
              <span>
                {members.length === 0
                  ? "There are no active memberships available in this organization."
                  : "There are no other active organizations in this tenant."}
              </span>
            </div>
          ) : null}
          <label className="workflow-checkbox">
            <input
              checked={memberAuthorized}
              onChange={(event) => setMemberAuthorized(event.target.checked)}
              type="checkbox"
            />
            <span>
              I confirm the member authorized this transfer. This is required
              when initiating on the member&apos;s behalf.
            </span>
          </label>
          {submitError ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Transfer was not created</strong>
              <span>{submitError}</span>
            </div>
          ) : null}
          <div className="workflow-form-footer">
            <Link className="workflow-cancel-link" href="/app/transfers">
              Cancel
            </Link>
            <button
              className="workspace-primary-button"
              disabled={
                submitting ||
                members.length === 0 ||
                organizations.length === 0
              }
              type="submit"
            >
              {submitting ? "Submitting…" : "Submit transfer"}
            </button>
          </div>
        </form>
      )}
      <div className="workflow-disclosure-note">
        <strong>Information shared with the receiving organization</strong>
        <span>
          The reviewer receives only the member&apos;s name and source
          membership status. Contact details and unrelated history are not
          included.
        </span>
      </div>
    </>
  );
}

export function MembershipTransferRecordScreen({
  transferId,
}: {
  transferId: string;
}) {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<{
    key: string;
    transfer?: MembershipTransfer;
    error?: string;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const key = organizationId ? `${organizationId}:${transferId}:${refresh}` : null;
  const current = key && state?.key === key ? state : null;

  useEffect(() => {
    if (!organizationId || !key) return;
    const controller = new AbortController();
    void getMembershipTransfer(organizationId, transferId, controller.signal)
      .then((transfer) => {
        if (!controller.signal.aborted) setState({ key, transfer });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ key, error: membershipTransferError(error) });
        }
      });
    return () => controller.abort();
  }, [key, organizationId, transferId]);

  async function decide(decision: "APPROVED" | "REJECTED") {
    if (!organizationId || !current?.transfer) return;
    if (
      decision === "REJECTED" &&
      !window.confirm("Reject this membership transfer?")
    ) {
      return;
    }
    setSaving(true);
    setActionError("");
    try {
      const updated = await reviewMembershipTransfer(
        organizationId,
        transferId,
        decision,
      );
      setState({ key: `${organizationId}:${transferId}:${refresh}`, transfer: updated });
    } catch (error) {
      setActionError(membershipTransferError(error));
    } finally {
      setSaving(false);
    }
  }

  if (!organizationId) {
    return (
      <>
        <div className="workflow-backlink">
          <Link href="/app/transfers">← Back to transfers</Link>
        </div>
        <OrganizationRequired />
      </>
    );
  }
  if (current?.error) {
    return (
      <>
        <div className="workflow-backlink">
          <Link href="/app/transfers">← Back to transfers</Link>
        </div>
        <div className="workspace-inline-notice" role="alert">
          <strong>Could not load transfer</strong>
          <span>{current.error}</span>
          <button
            className="workspace-select-button"
            onClick={() => setRefresh((value) => value + 1)}
            type="button"
          >
            Try again
          </button>
        </div>
      </>
    );
  }
  if (!current?.transfer) {
    return <p className="workspace-loading" role="status">Loading transfer…</p>;
  }

  const transfer = current.transfer;
  const actionLabel =
    transfer.availableAction === "SOURCE_RELEASE"
      ? "Release transfer"
      : "Accept transfer";
  const stages = [
    { label: "Initiated", complete: true },
    {
      label: "Source release",
      complete: transfer.approvals.some(
        ({ stage }) => stage === "SOURCE_RELEASE",
      ),
    },
    {
      label: "Receiving acceptance",
      complete: transfer.approvals.some(
        ({ stage }) => stage === "RECEIVING_ACCEPTANCE",
      ),
    },
    { label: "Complete", complete: transfer.status === "COMPLETED" },
  ];

  return (
    <>
      <div className="workflow-backlink">
        <Link href="/app/transfers">← Back to transfers</Link>
        <span>Transfer detail</span>
      </div>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · TRANSFER</p>
          <h1>{transfer.member.name}</h1>
          <p className="workspace-page-description">
            {transfer.sourceOrganization.name} →{" "}
            {transfer.targetOrganization.name}
          </p>
        </div>
        <TransferStatus status={transfer.status} />
      </div>
      <div className="workflow-disclosure-note">
        <strong>Member information</strong>
        <span>
          {transfer.member.name} · Source membership:{" "}
          {membershipTransferStatusLabel(
            transfer.member.sourceMembershipStatus,
          )}
          . No contact details or unrelated history are displayed.
        </span>
      </div>
      <section className="workspace-panel workflow-specific-panel">
        <div className="workspace-panel-heading">
          <div>
            <h2>Transfer progress</h2>
            <p>
              The source membership remains active until receiving acceptance.
            </p>
          </div>
        </div>
        <ol className="workflow-stage-list">
          {stages.map(({ label, complete }, index) => (
            <li
              className={complete ? "workflow-stage-complete" : ""}
              key={label}
            >
              <span>{complete ? "✓" : index + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>
        {transfer.approvals.length > 0 ? (
          <div className="workflow-checklist">
            {transfer.approvals.map((approval) => (
              <div key={approval.stage}>
                <span aria-hidden="true">
                  {approval.decision === "APPROVED" ? "✓" : "×"}
                </span>
                <strong>
                  {approval.stage === "SOURCE_RELEASE"
                    ? "Source review"
                    : "Receiving review"}{" "}
                  {approval.decision === "APPROVED" ? "approved" : "rejected"}
                </strong>
                <small>{membershipTransferDate(approval.decidedAt)}</small>
              </div>
            ))}
          </div>
        ) : null}
        {actionError ? (
          <div className="workspace-inline-notice" role="alert">
            <strong>Decision was not recorded</strong>
            <span>{actionError}</span>
          </div>
        ) : null}
        {transfer.availableAction ? (
          <div className="workflow-disabled-actions">
            <button
              disabled={saving}
              onClick={() => void decide("REJECTED")}
              type="button"
            >
              Reject transfer
            </button>
            <button
              className="workspace-primary-button"
              disabled={saving}
              onClick={() => void decide("APPROVED")}
              type="button"
            >
              {saving ? "Saving…" : actionLabel}
            </button>
          </div>
        ) : (
          <p className="workspace-page-description">
            No decision is available for your current organization or this
            transfer&apos;s state.
          </p>
        )}
      </section>
      <section className="workspace-panel workflow-detail-panel">
        <div className="workspace-panel-heading">
          <div>
            <h2>Overview</h2>
            <p>Transfer details available to this organization</p>
          </div>
        </div>
        <dl className="workspace-settings-list">
          <div>
            <dt>Source organization</dt>
            <dd>{transfer.sourceOrganization.name}</dd>
          </div>
          <div>
            <dt>Receiving organization</dt>
            <dd>{transfer.targetOrganization.name}</dd>
          </div>
          <div>
            <dt>Source membership status</dt>
            <dd>
              {membershipTransferStatusLabel(
                transfer.member.sourceMembershipStatus,
              )}
            </dd>
          </div>
          <div>
            <dt>Initiated</dt>
            <dd>{membershipTransferDate(transfer.initiatedAt)}</dd>
          </div>
          {transfer.resolvedAt ? (
            <div>
              <dt>Resolved</dt>
              <dd>{membershipTransferDate(transfer.resolvedAt)}</dd>
            </div>
          ) : null}
        </dl>
      </section>
    </>
  );
}
