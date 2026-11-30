"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  formatMemberDate,
  getActiveOrganizationId,
  getMember,
  memberRequestError,
  memberStatusLabel,
  type MemberRecord,
} from "./members-api";
import {
  MemberCorrectionForm,
  MemberHistoryPanel,
  MemberStatusActions,
} from "./member-record-actions";
import { useOrganizationPermissions } from "./organization-permissions";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;

export function MemberRecordScreen({ memberId }: { memberId: string }) {
  const [refresh, setRefresh] = useState(0);
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const requestKey = organizationId
    ? `${organizationId}:${memberId}:${refresh}`
    : null;
  const [response, setResponse] = useState<{
    key: string;
    member?: MemberRecord;
    error?: string;
  } | null>(null);
  const currentResponse =
    requestKey && response?.key === requestKey ? response : null;
  const member = currentResponse?.member ?? null;
  const error = currentResponse?.error ?? "";
  const isLoading = Boolean(requestKey && !currentResponse);
  const permissions = useOrganizationPermissions(organizationId) ?? [];
  const canManageStatus = permissions.includes("membership.status.manage");
  const canCorrect = permissions.includes("member.update");
  const canReadHistory = permissions.includes("membership.history.read");
  const reload = () => setRefresh((current) => current + 1);

  useEffect(() => {
    if (!organizationId || !requestKey) {
      return;
    }

    const controller = new AbortController();
    void getMember(organizationId, memberId, controller.signal)
      .then((record) => {
        if (!controller.signal.aborted) {
          setResponse({ key: requestKey, member: record });
        }
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setResponse({
            key: requestKey,
            error: memberRequestError(requestError),
          });
        }
      })

    return () => controller.abort();
  }, [memberId, organizationId, refresh, requestKey]);

  return (
    <>
      <div className="workflow-backlink">
        <Link href="/app/members">← Back to members</Link>
        <span>Organization-scoped member profile</span>
      </div>

      {!organizationId ? (
        <section className="workspace-panel workspace-empty-panel" role="status">
          <span aria-hidden="true">i</span>
          <h1>Choose an organization</h1>
          <p>Select and verify an organization before viewing member records.</p>
          <Link className="workspace-primary-button" href="/organizations">
            Choose organization
          </Link>
        </section>
      ) : isLoading ? (
        <p className="workspace-loading" role="status">
          Loading member profile…
        </p>
      ) : error ? (
        <section className="workspace-panel workspace-empty-panel" role="alert">
          <span aria-hidden="true">!</span>
          <h1>Member profile unavailable</h1>
          <p>{error}</p>
          {error.startsWith("Your sign-in has ended") ? (
            <SignInAgainLink className="workspace-primary-button" />
          ) : (
            <button
              className="workspace-select-button"
              onClick={() => setRefresh((current) => current + 1)}
              type="button"
            >
              Try again
            </button>
          )}
        </section>
      ) : member ? (
        <>
          <div className="workspace-page-heading">
            <div>
              <p className="workspace-eyebrow">PEOPLE · MEMBER PROFILE</p>
              <h1>{member.person.displayName}</h1>
              <p className="workspace-page-description">
                Membership profile · {member.id}
              </p>
            </div>
            <span className="workspace-status">
              {memberStatusLabel(member.status)}
            </span>
          </div>
          <section className="workspace-panel workflow-detail-panel">
            <div className="workspace-panel-heading">
              <div>
                <h2>Membership details</h2>
                <p>Only fields returned by your authorized profile request are shown.</p>
              </div>
            </div>
            <dl className="workspace-settings-list">
              <div>
                <dt>Membership number</dt>
                <dd>{member.membershipNumber ?? "—"}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{memberStatusLabel(member.status)}</dd>
              </div>
              <div>
                <dt>Joined</dt>
                <dd>{formatMemberDate(member.joinedAt)}</dd>
              </div>
              {member.endedAt !== undefined ? (
                <div>
                  <dt>Membership ended</dt>
                  <dd>{formatMemberDate(member.endedAt)}</dd>
                </div>
              ) : null}
            </dl>
          </section>
          {organizationId && canManageStatus ? (
            <MemberStatusActions
              member={member}
              onChanged={reload}
              organizationId={organizationId}
            />
          ) : null}
          {organizationId && canCorrect ? (
            <MemberCorrectionForm
              // Remount with fresh values whenever the record changes.
              key={JSON.stringify([member.person, member.membershipNumber, member.joinedAt, member.status])}
              member={member}
              onChanged={reload}
              organizationId={organizationId}
            />
          ) : null}
          {organizationId && canReadHistory ? (
            <MemberHistoryPanel
              memberId={member.id}
              organizationId={organizationId}
              refreshKey={refresh}
            />
          ) : null}
          {!canManageStatus && !canCorrect ? (
            <div className="workspace-inline-notice">
              <strong>Read-only profile</strong>
              <span>
                Contact details and date of birth are not collected. Only a
                Membership Secretary can change member records.
              </span>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
