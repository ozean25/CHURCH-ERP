"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  formatMemberDate,
  getActiveOrganizationId,
  getMembers,
  isMemberStatus,
  MEMBER_STATUSES,
  memberRequestError,
  memberStatusLabel,
  type MemberList,
  type MemberStatus,
} from "./members-api";
import { useOrganizationPermissions } from "./organization-permissions";

const PAGE_SIZE = 25;
const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;

function MemberPageHeading({ canAdd }: { canAdd: boolean }) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">PEOPLE</p>
        <h1>Members</h1>
        <p className="workspace-page-description">
          Search and review membership records within this organization.
        </p>
      </div>
      {canAdd ? (
        <Link className="workspace-primary-button" href="/app/members/new">
          <span aria-hidden="true">+</span>
          Add member
        </Link>
      ) : null}
    </div>
  );
}

export function MembersScreen() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [status, setStatus] = useState<MemberStatus | null>(null);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const canAdd = (useOrganizationPermissions(organizationId) ?? []).includes("member.create");
  const requestKey = organizationId
    ? JSON.stringify([organizationId, page, debouncedQuery, status, refresh])
    : null;
  const [response, setResponse] = useState<{
    key: string;
    result?: MemberList;
    error?: string;
  } | null>(null);
  const currentResponse =
    requestKey && response?.key === requestKey ? response : null;
  const result = currentResponse?.result ?? null;
  const error = currentResponse?.error ?? "";
  const isLoading = Boolean(requestKey && !currentResponse);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedQuery(query.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!organizationId || !requestKey) {
      return;
    }

    const controller = new AbortController();
    void getMembers(organizationId, {
      page,
      pageSize: PAGE_SIZE,
      query: debouncedQuery,
      status,
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted) {
          setResponse({ key: requestKey, result: response });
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
  }, [debouncedQuery, organizationId, page, refresh, requestKey, status]);

  const pageCount = result
    ? Math.max(1, Math.ceil(result.total / result.pageSize))
    : 1;
  const firstItem = result?.total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const lastItem = result
    ? Math.min(page * PAGE_SIZE, result.total)
    : 0;

  return (
    <>
      <MemberPageHeading canAdd={canAdd} />
      <div className="workspace-section-caption">
        <span>Organization member directory</span>
        <span>Results are checked against your current access</span>
      </div>

      {!organizationId ? (
        <section className="workspace-panel workspace-empty-panel" role="status">
          <span aria-hidden="true">i</span>
          <h2>Choose an organization</h2>
          <p>Select and verify an organization before viewing its member records.</p>
          <Link className="workspace-primary-button" href="/organizations">
            Choose organization
          </Link>
        </section>
      ) : (
        <section
          aria-label="Member directory"
          aria-busy={isLoading}
          className="workspace-panel workspace-list-panel"
        >
          <div className="workspace-list-toolbar">
            <label className="workspace-search">
              <span className="visually-hidden">Search members</span>
              <input
                maxLength={100}
                onChange={(event) => {
                  setPage(1);
                  setQuery(event.target.value);
                }}
                placeholder="Search members"
                type="search"
                value={query}
              />
            </label>
            <label className="workspace-filter-select">
              <span className="visually-hidden">Filter members by status</span>
              <select
                className="workspace-select-button"
                onChange={(event) => {
                  setPage(1);
                  setStatus(
                    isMemberStatus(event.target.value)
                      ? event.target.value
                      : null,
                  );
                }}
                value={status ?? ""}
              >
                <option value="">All statuses</option>
                {MEMBER_STATUSES.map((item) => (
                  <option key={item} value={item}>
                    {memberStatusLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error ? (
            <div className="workspace-inline-notice" role="alert">
              <strong>Could not load members</strong>
              <span>{error}</span>
              {error.startsWith("Your sign-in has ended") ? (
                <SignInAgainLink />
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
          ) : isLoading ? (
            <p className="workspace-loading" role="status">
              Loading member records…
            </p>
          ) : (
            <>
              <div className="workspace-table-scroll">
                <table className="workspace-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Membership ID</th>
                      <th>Status</th>
                      <th>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result?.items.map((member) => (
                      <tr key={member.id}>
                        <td>
                          <Link
                            className="workspace-person-cell workspace-record-link"
                            href={`/app/members/${encodeURIComponent(member.id)}`}
                          >
                            <span
                              aria-hidden="true"
                              className="workspace-person-avatar"
                            >
                              {member.person.displayName
                                .trim()
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((part) => part.charAt(0).toUpperCase())
                                .join("")}
                            </span>
                            <strong>{member.person.displayName}</strong>
                          </Link>
                        </td>
                        <td className="workspace-muted-cell">
                          {member.membershipNumber ?? "—"}
                        </td>
                        <td>
                          <span className="workspace-status">
                            {memberStatusLabel(member.status)}
                          </span>
                        </td>
                        <td className="workspace-muted-cell">
                          {formatMemberDate(member.joinedAt)}
                        </td>
                      </tr>
                    ))}
                    {result?.items.length === 0 ? (
                      <tr>
                        <td className="workspace-no-results" colSpan={4}>
                          No member records match these filters.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <div className="workspace-table-footer">
                <span>
                  Showing {firstItem}–{lastItem} of {result?.total ?? 0} members
                </span>
                <div
                  aria-label="Member directory pagination"
                  role="group"
                >
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((current) => current - 1)}
                    type="button"
                  >
                    ← Previous
                  </button>
                  <span aria-live="polite">
                    Page {page} of {pageCount}
                  </span>
                  <button
                    disabled={page >= pageCount}
                    onClick={() => setPage((current) => current + 1)}
                    type="button"
                  >
                    Next →
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
