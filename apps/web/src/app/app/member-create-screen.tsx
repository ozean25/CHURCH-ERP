"use client";

import { SignInAgainLink } from "./sign-in-again-link";
import Link from "next/link";
import { useId, useState, useSyncExternalStore } from "react";
import {
  createMember,
  getActiveOrganizationId,
  memberChangeError,
  memberStatusLabel,
  SIGNED_OUT_MESSAGE,
  type MemberRecord,
} from "./members-api";
import { checkNames, type DuplicateRecord } from "./duplicates-api";
import { useOrganizationPermissions } from "./organization-permissions";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** DEC-087/DEC-088: a Membership Secretary adds a member pending approval. */
export function MemberCreateScreen() {
  const organizationId = useSyncExternalStore(
    noOrganizationUpdates,
    getActiveOrganizationId,
    getServerOrganizationId,
  );
  const permissions = useOrganizationPermissions(organizationId);
  const [givenName, setGivenName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [membershipNumber, setMembershipNumber] = useState("");
  const [joinedOn, setJoinedOn] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<(MemberRecord & { possibleDuplicates: number }) | null>(null);
  // DEC-121: matching records shown before saving; the Secretary may add anyway.
  const [matches, setMatches] = useState<DuplicateRecord[] | null>(null);
  const errorId = useId();

  function reset() {
    setGivenName("");
    setMiddleName("");
    setFamilyName("");
    setMembershipNumber("");
    setJoinedOn("");
    setError(null);
    setCreated(null);
    setMatches(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      if (matches === null) {
        // A failed check never blocks adding: the record is flagged on save.
        const found = await checkNames(organizationId, {
          givenName: givenName.trim(),
          ...(middleName.trim() ? { middleName: middleName.trim() } : {}),
          ...(familyName.trim() ? { familyName: familyName.trim() } : {}),
        }).catch(() => []);
        if (found.length > 0) {
          setMatches(found);
          return;
        }
      }
      setCreated(
        await createMember(organizationId, {
          givenName: givenName.trim(),
          middleName: middleName.trim() || null,
          familyName: familyName.trim() || null,
          membershipNumber: membershipNumber.trim() || null,
          joinedOn: joinedOn || null,
        }),
      );
    } catch (caught) {
      setError(memberChangeError(caught, "add"));
    } finally {
      setIsSubmitting(false);
    }
  }

  const heading = (
    <>
      <div className="workflow-backlink">
        <Link href="/app/members">← Back to members</Link>
      </div>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">PEOPLE · MEMBER RECORDS</p>
          <h1>Add a member</h1>
          <p className="workspace-page-description">
            The record waits for approval by another Membership Secretary before
            it becomes active.
          </p>
        </div>
      </div>
    </>
  );

  if (!organizationId) {
    return (
      <>
        {heading}
        <div className="workspace-inline-notice" role="status">
          <strong>No organization selected</strong>
          <span>
            <Link href="/organizations">Choose an organization</Link> before adding members.
          </span>
        </div>
      </>
    );
  }

  if (permissions === null) {
    return (
      <>
        {heading}
        <p className="workspace-loading" role="status">Checking your access…</p>
      </>
    );
  }

  if (!permissions.includes("member.create")) {
    return (
      <>
        {heading}
        <div className="workspace-inline-notice" role="status">
          <strong>Not available for your role</strong>
          <span>Only a Membership Secretary can add members.</span>
        </div>
      </>
    );
  }

  if (created) {
    return (
      <>
        {heading}
        <section className="workspace-panel workspace-empty-panel" role="status">
          <span aria-hidden="true">✓</span>
          <h2>{created.person.displayName} was added</h2>
          <p>
            The membership is pending approval. Another Membership Secretary can
            approve it from Membership requests; you cannot approve a member you
            added.
          </p>
          {created.possibleDuplicates > 0 ? (
            <p>
              It was flagged as a possible duplicate of {created.possibleDuplicates} existing
              record{created.possibleDuplicates === 1 ? "" : "s"}.{" "}
              <Link href="/app/duplicates">Review possible duplicates</Link>
            </p>
          ) : null}
          <div className="workflow-form-footer">
            <button className="workspace-select-button" onClick={reset} type="button">
              Add another member
            </button>
            <Link className="workspace-primary-button" href={`/app/members/${created.id}`}>
              View member record
            </Link>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {heading}
      <form className="workspace-panel workflow-form" onSubmit={submit}>
        <fieldset className="workflow-fieldset" disabled={isSubmitting || matches !== null && matches.length > 0}>
          <legend>Member details</legend>
          <div className="workflow-fields-grid">
            <label className="workflow-field" htmlFor="member-given-name">
              <span>Given name<b aria-hidden="true"> *</b></span>
              <input
                aria-describedby={error ? errorId : undefined}
                autoComplete="off"
                id="member-given-name"
                maxLength={100}
                onChange={(event) => setGivenName(event.target.value)}
                required
                value={givenName}
              />
            </label>
            <label className="workflow-field" htmlFor="member-middle-name">
              <span>Middle name</span>
              <input
                autoComplete="off"
                id="member-middle-name"
                maxLength={100}
                onChange={(event) => setMiddleName(event.target.value)}
                value={middleName}
              />
            </label>
            <label className="workflow-field" htmlFor="member-family-name">
              <span>Family name</span>
              <input
                autoComplete="off"
                id="member-family-name"
                maxLength={100}
                onChange={(event) => setFamilyName(event.target.value)}
                value={familyName}
              />
            </label>
            {/* Help text sits outside the label and is linked with
                aria-describedby, so it is not read as part of the field name. */}
            <div className="workflow-field">
              <label htmlFor="member-number">
                <span>Membership number</span>
              </label>
              <input
                aria-describedby={["member-number-help", error ? errorId : ""].join(" ").trim()}
                autoComplete="off"
                id="member-number"
                maxLength={40}
                onChange={(event) => setMembershipNumber(event.target.value)}
                value={membershipNumber}
              />
              <small id="member-number-help">Optional. Must be unique in this organization.</small>
            </div>
            <div className="workflow-field">
              <label htmlFor="member-joined-on">
                <span>Date joined</span>
              </label>
              <input
                aria-describedby="member-joined-on-help"
                id="member-joined-on"
                max={today()}
                min="1900-01-01"
                onChange={(event) => setJoinedOn(event.target.value)}
                type="date"
                value={joinedOn}
              />
              <small id="member-joined-on-help">Optional. If left empty, the approval date is used.</small>
            </div>
          </div>
        </fieldset>
        <div className="workflow-warning">
          <strong>Minimal personal data</strong>
          <span>
            Contact details and date of birth are not collected until their
            access and retention rules are approved.
          </span>
        </div>
        {matches && matches.length > 0 ? (
          <div aria-labelledby="member-matches-title" className="ministry-confirm event-confirm" role="alertdialog">
            <strong id="member-matches-title">
              {matches.length === 1 ? "A current record has a matching name" : `${matches.length} current records have matching names`}
            </strong>
            <p>Check that this person is not already recorded. If you add them anyway, the records are flagged for review.</p>
            <ul className="duplicate-match-list">
              {matches.map((match) => (
                <li key={match.membershipId}>
                  <Link href={`/app/members/${match.membershipId}`}>{match.displayName}</Link>
                  <small>
                    {[memberStatusLabel(match.status), match.membershipNumber].filter(Boolean).join(" · ")}
                  </small>
                </li>
              ))}
            </ul>
            <div className="ministry-actions">
              <button autoFocus className="workspace-select-button" disabled={isSubmitting} onClick={() => setMatches(null)} type="button">
                Change the details
              </button>
              <button className="workspace-primary-button" disabled={isSubmitting} type="submit">
                {isSubmitting ? "Adding…" : "Add anyway"}
              </button>
            </div>
          </div>
        ) : null}
        {error ? (
          <div className="workspace-inline-notice" id={errorId} role="alert">
            <strong>Member not added</strong>
            <span>{error}</span>
            {error === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
          </div>
        ) : null}
        <div className="workflow-form-footer">
          <Link className="workflow-cancel-link" href="/app/members">
            Cancel
          </Link>
          {matches && matches.length > 0 ? null : (
            <button
              className="workspace-primary-button"
              disabled={isSubmitting || !givenName.trim()}
              type="submit"
            >
              {isSubmitting ? "Checking…" : "Add member"}
            </button>
          )}
        </div>
      </form>
    </>
  );
}
