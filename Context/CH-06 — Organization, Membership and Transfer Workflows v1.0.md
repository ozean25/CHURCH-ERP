# CHURCH ERP
## Organization, Membership and Transfer Workflows

**Document ID:** CH-06  
**Version:** 1.0  
**Status:** Proposed implementation baseline  
**Product:** Multi-tenant Church ERP SaaS  
**Primary market:** Zambia  
**Backend:** NestJS and TypeScript  
**Database:** PostgreSQL  
**Architecture:** Modular monolith

---

# 1. Purpose

This document defines the operational workflows for:

1. Tenant and organization onboarding.
2. Organization hierarchy and governance.
3. Account registration and verification.
4. Membership requests and approval.
5. Membership lifecycle management.
6. Membership transfers.
7. Duplicate-member review.
8. Organization separation.
9. Subscription-related access restrictions.
10. Auditing, notifications and exception handling.

Each workflow specifies its initiating actor, preconditions, state changes, authorization requirements and completion conditions.

# 2. Foundational Concepts

The system must distinguish five related but separate concepts.

| Concept | Meaning |
|---|---|
| Tenant | A security and data-governance boundary |
| Organization | A church, congregation, denomination or other permitted organizational unit |
| Account | A person's authentication identity |
| Person | A record representing an individual |
| Membership | A formal relationship between a person and a church or congregation |

An organization assignment is a separate relationship that grants an account authority to perform defined tasks within an organization.

A subscription is also separate. It determines applicable commercial entitlements, not access to member records.

## 2.1 Example

A person may:

- Have one login account.
- Have a personal profile.
- Belong formally to one congregation.
- Lead a ministry in that congregation.
- Have an administrative assignment in another authorized organization.
- Be included in a subscription paid for by a denomination.

None of these relationships automatically grants unrestricted access to every associated organization's records.

## 2.2 Tenant isolation

Every tenant-owned record must be associated with a valid tenant.

Organization ownership must be validated against that tenant.

A request must never gain access merely by supplying another tenant's or organization's identifier.

Cross-tenant operations are permitted only through explicitly designed workflows with narrowly scoped authorization.

# 3. Organization Model and Lifecycle

## 3.1 Supported organization structures

The product must support:

- Independent churches.
- Churches with multiple congregations or branches.
- Denominational structures with subordinate organizations.
- Organizations with different governance arrangements.
- Organizations that operate independently even when associated with the same denomination.

A denomination must not automatically become the tenant for every associated church.

Tenant boundaries must reflect actual governance, administrative authority and data-sharing arrangements.

## 3.2 Proposed organization types

Initial organization types:

- `DENOMINATION`
- `CHURCH`
- `CONGREGATION`
- `BRANCH`
- `OTHER_APPROVED_UNIT`

These are logical types. The implementation must not assume that every organization uses the same hierarchy.

## 3.3 Organization lifecycle

Proposed states:

| State | Meaning |
|---|---|
| `PENDING_SETUP` | Organization setup has started but is incomplete |
| `PENDING_VERIFICATION` | Required ownership or authority checks remain outstanding |
| `ACTIVE` | Organization is operational |
| `SUSPENDED` | Organization operations are restricted by an authorized decision |
| `CLOSED` | Organization has ceased operations within the platform |
| `SEPARATION_PENDING` | An authorized organizational separation is being processed |

The exact relationship between closure, suspension and separation must be enforced by the organization lifecycle service.

## 3.4 Organization onboarding workflow

**Initiator:** Platform onboarding process or an authorized organization representative.

### Preconditions

- The initiating account is authenticated.
- The requested organization type is permitted.
- The actor has authority to establish the organization or submit it for review.
- Required organization information is provided.
- The intended tenant ownership is defined.
- Any required verification is completed before activation.

### Workflow

1. The actor submits organization details.
2. The system validates the request.
3. The system creates the organization in `PENDING_SETUP` or `PENDING_VERIFICATION`.
4. The system records the proposed tenant ownership.
5. An authorized reviewer verifies the request when required.
6. The system activates the organization after all required checks pass.
7. The system creates the initial administrative assignment through a controlled process.
8. The system records the onboarding outcome.
9. The system sends a notification to the appropriate contact.

### Security controls

- A self-declared organization name does not prove authority to represent it.
- Organization creation must not grant unrestricted platform privileges.
- Initial administrator assignment must be explicit and auditable.
- Duplicate organization candidates may be flagged for review.
- Organization activation and subscription activation must remain separate decisions.

### Completion condition

The organization is active, its tenant ownership is valid, and its initial administrative authority is established.

# 4. Organization Hierarchy and Relationships

## 4.1 Relationship model

Organizational relationships must be stored explicitly rather than inferred from naming conventions.

Examples include:

- Denomination governs church.
- Church operates branch.
- Church contains congregation.
- Organization is associated with another organization.

A relationship must define its type, validity and authorization implications.

## 4.2 Creating a relationship

**Initiator:** An authorized administrator of the relevant organization or platform personnel acting within an approved process.

The system must:

1. Validate the actor's authority.
2. Validate both organizations.
3. Verify that the relationship is permitted.
4. Verify the governance implications.
5. Detect prohibited cycles where the relationship type requires an acyclic hierarchy.
6. Record the relationship and its effective dates.
7. Audit the change.
8. Notify relevant authorized administrators where appropriate.

Creating a relationship must not automatically create administrative assignments or grant access to member data.

## 4.3 Changing a relationship

A relationship change must preserve historical context where necessary.

The system must identify affected assignments, subscription coverage, workflows and data-sharing rules.

Removing a relationship must not silently:

- Delete historical membership records.
- Reassign members.
- Transfer ownership of existing data.
- Revoke unrelated assignments.
- Change subscription entitlements without the appropriate commercial workflow.

# 5. Account Registration and Verification

## 5.1 Account registration

**Initiator:** A prospective user.

### Workflow

1. The user submits the required registration details.
2. The server validates the input.
3. The server checks for an existing account using the verified identity model.
4. The server creates an account in a restricted, unverified state.
5. The system issues a secure, single-use email-verification token.
6. The system sends a verification message.
7. The user completes verification.
8. The server validates token integrity, expiry and single-use status.
9. The system marks the email address as verified.
10. The system permits the account to use functions allowed to a verified account.

### Requirements

- Verification tokens must be cryptographically unpredictable.
- Tokens must expire and be invalidated after successful use.
- Verification endpoints must be rate-limited.
- Resend requests must not reveal whether an account exists.
- Passwords must be stored using the approved password-hashing mechanism.
- Verification must not automatically grant church membership or administrative privileges.

## 5.2 Account and person matching

Account creation must not automatically merge records representing people.

Where a likely existing person is found:

1. The system identifies a potential match.
2. It applies privacy-preserving review rules.
3. An authorized reviewer examines the evidence where necessary.
4. The system links the account to the person only after the required verification.
5. The decision is recorded in the audit trail.

A shared name, phone number or email address alone must not trigger an irreversible merge.

# 6. Membership Request and Approval

## 6.1 Membership states

The initial membership states are:

| State | Meaning |
|---|---|
| `PENDING_VERIFICATION` | The request has been submitted and awaits verification |
| `PENDING_APPROVAL` | Verification is complete and an authorized membership decision is pending |
| `ACTIVE` | Formal membership is approved and active |
| `TRANSFER_PENDING` | A transfer workflow is in progress |
| `TRANSFERRED` | The membership relationship at the originating organization has ended through transfer |
| `INACTIVE` | Membership is inactive under an authorized process |
| `TERMINATED` | Membership has ended through an authorized termination workflow |
| `REJECTED` | The membership request was rejected |

These states describe formal membership, not account activation.

The application must not treat an account as an active member simply because the person registered.

## 6.2 Request initiation

A membership request may be initiated by:

- The prospective member through the approved self-service flow.

Other initiation paths are not part of the current implementation and require
separate authorization and contract decisions. The initiating account is
recorded for self-service requests.

### Preconditions

- The target organization is active.
- The actor is authenticated and the account email is verified.
- The minimum required information is supplied.
- The account is not linked to a person in another tenant.

### Workflow

1. The system validates the authenticated, verified account and active target organization.
2. It reuses the account's same-tenant person link or creates a person record using the submitted name.
3. It creates a membership request in `PENDING_VERIFICATION` and records an audit event.
4. An assigned Membership Secretary verifies the request, moving it to `PENDING_APPROVAL`.
5. An assigned Membership Secretary approves or rejects the request from `PENDING_APPROVAL`.
6. The system performs the permitted transition and records an audit event in the same transaction.

For the initial self-service contract, an authenticated, email-verified account
may select an active organization and submit given name plus optional middle
and family names. The verified account email is used as the contact identity;
additional contact or identity fields are not collected. The organization
finder returns only active organization ID, name, and type.

If the account is already linked to a person in the same tenant, the request
uses that person record without changing its name. If the account is linked to
a person in another tenant, self-service submission is denied. Cross-tenant
identity sharing and transfer remain separate workflows. A request does not
grant organization assignment or broader record access.

The authenticated organization finder returns only active organization ID,
name, and type. Requesters can read their own request list and detail;
Membership Secretaries can read and act on the queue within the assigned
organization. Notification delivery is not implemented. Audit records do not
claim that a reviewer or requester was notified.

## 6.3 Approval rules

- A requester cannot approve their own request.
- A request cannot move to `ACTIVE` until it has reached `PENDING_APPROVAL`.
- A member cannot assign themselves formal membership.
- Membership approval does not grant administrative privileges.
- The reviewer must have the required permission within the target organization's scope.
- Any required approval separation must be enforced by the backend.
- Initially, only an assigned `MEMBERSHIP_SECRETARY` may review, verify, approve,
  or reject requests. Organization Administrators and Pastors remain denied
  until an explicit organization-scoped permission is implemented.
- A requester cannot verify, approve, or reject their own request.
- A person may have at most one active membership per tenant. Approval fails
  when any other active membership exists in that tenant, including at another
  organization.
- Rejected requests must retain only the information required by the applicable retention policy.

## 6.4 Duplicate candidates

If a possible duplicate is detected:

1. The request is flagged.
2. Automated matching may generate candidate indicators.
3. The system does not automatically merge the records.
4. An authorized reviewer examines the minimum information needed.
5. The reviewer records the decision and reason.
6. Any subsequent merge or account-linking operation follows a separately authorized process.

A duplicate flag does not itself prove that two records refer to the same person.

# 7. Membership Lifecycle Management

## 7.1 Permitted state transitions

The following table defines the initial permitted transitions.

| Current state | Proposed next state | Conditions |
|---|---|---|
| `PENDING_VERIFICATION` | `PENDING_APPROVAL` | An assigned Membership Secretary verifies the request |
| `PENDING_APPROVAL` | `ACTIVE` | An assigned Membership Secretary approves the request |
| `PENDING_APPROVAL` | `REJECTED` | An assigned Membership Secretary rejects the request |
| `ACTIVE` | `TRANSFER_PENDING` | Valid transfer initiated |
| `TRANSFER_PENDING` | `ACTIVE` | Transfer cancelled or rejected under the applicable policy |
| `TRANSFER_PENDING` | `TRANSFERRED` | Transfer completed successfully |
| `ACTIVE` | `INACTIVE` | Authorized lifecycle decision |
| `INACTIVE` | `ACTIVE` | Authorized reactivation |
| `ACTIVE` | `TERMINATED` | Authorized termination |
| `INACTIVE` | `TERMINATED` | Authorized termination |

Transitions must be implemented explicitly. The backend must reject unsupported transitions even when a user has general permission to edit membership records.

Approved implementation rules (DEC-087–DEC-090):

- Staff-created memberships start in `PENDING_APPROVAL` and use the same
  approval step as requests; the creating account cannot decide them.
- Only an assigned Membership Secretary performs `ACTIVE` ↔ `INACTIVE` and
  termination, with a required reason recorded in membership history and the
  audit trail.
- `TERMINATED` has no outgoing transition. Rejoining creates a new membership.

## 7.2 Membership corrections

Corrections to historical membership information must be handled separately from ordinary profile updates.

Where historical information is changed:

- The actor must be authorized.
- The change must be validated.
- The previous value or appropriate historical reference must be preserved when required.
- The reason for a material correction must be recorded.
- The action must be auditable.

The system must not silently rewrite membership history.

## 7.3 Primary active membership

The confirmed initial policy is that a person may have at most one `ACTIVE`
membership per tenant, even when the memberships would be at different
organizations or branches. Historical and non-active memberships do not violate
the rule. No exception is currently approved.

Approval is serialized for the person and fails while any other active
membership exists in the tenant. A transfer within the tenant must end or
transfer the source membership and activate the receiving membership atomically
so the invariant is preserved.

# 8. Membership Transfer Workflow

## 8.1 Principles

A transfer changes the formal membership relationship between organizations.

It must not automatically transfer all personal data or give the receiving organization unrestricted access to the originating organization's records.

The transfer workflow must distinguish:

- The originating organization.
- The receiving organization.
- The person and membership involved.
- The authorized initiating actor.
- Required source release and receiving acceptance.
- The effective date recorded by the completion transaction.

The initial implementation supports same-tenant transfers only. Cross-tenant
transfer, extra approval stages, cancellation, clarification, escalation, and
notifications are deferred.

## 8.2 Transfer states

The initial transfer states are:

| State | Meaning |
|---|---|
| `PENDING_SOURCE_APPROVAL` | Source Membership Secretary release is outstanding |
| `PENDING_RECEIVING_APPROVAL` | Source release is recorded and receiving acceptance is outstanding |
| `COMPLETED` | Receiving acceptance and atomic membership transition are complete |
| `REJECTED` | Transfer has been rejected |
Deadlines, cancellation, escalation, and additional approval stages are not in
the initial implementation.

## 8.3 Initiating a transfer

**Initiator:** The member for their own active membership, or a Membership
Secretary assigned to the source organization after confirming and recording
the member's authorization.

### Preconditions

- The source membership exists.
- The source membership is eligible for transfer.
- The receiving organization exists and is active.
- The actor is the member or an assigned source Membership Secretary.
- A member initiating for themselves is the authorizing actor; a source
  Membership Secretary initiating on the member's behalf must record that
  authorization.
- Source and target organizations belong to the same tenant.
- No conflicting active transfer exists.
- The person and source membership are linked correctly.
- Required initial information is available.

### Workflow

1. The actor initiates the transfer from an active source membership.
2. The system validates the actor, member authorization, source membership,
   same-tenant target organization, and absence of another open transfer.
3. The transfer enters `PENDING_SOURCE_APPROVAL`; the source membership
   remains `ACTIVE` while the decision is pending.
4. An assigned source Membership Secretary releases or rejects the transfer.
   Release moves the transfer to `PENDING_RECEIVING_APPROVAL`.
5. An assigned receiving Membership Secretary accepts or rejects the transfer.
6. On acceptance, one transaction marks the source membership `TRANSFERRED`,
   creates the receiving `ACTIVE` membership, completes the transfer, and
   records audit events.
7. The initiator cannot approve or reject their own transfer.

The receiving organization sees only the member's name and source membership
status. Contact details and unrelated history are not disclosed. No notification
or deadline is implied by these state changes.

## 8.4 Receiving-side review

The receiving Membership Secretary independently accepts or rejects a transfer
after source release.

Clarification requests, rejection reasons, and escalation are not part of the
initial API contract.

The receiving organization must not gain unrestricted access to the originating church's membership records during review.

A transfer request must not expose pastoral notes or unrelated sensitive information by default.

## 8.5 Additional approvals

Additional pastor, committee, or governance approvals are deferred. The initial
workflow requires exactly source Membership Secretary release followed by
receiving Membership Secretary acceptance.

## 8.6 Transfer completion

A transfer may be completed only when:

- The source membership is valid.
- The receiving organization has accepted the transfer.
- Both required Membership Secretary decisions have been approved.
- The operation remains authorized.
- The membership invariant can be preserved.

### Completion transaction

Within a controlled database transaction, the system must:

1. Lock or otherwise protect the relevant membership and transfer records against conflicting updates.
2. Revalidate the transfer state and required approvals.
3. Confirm the source membership remains eligible.
4. Finalize the source membership's transfer status.
5. Create or activate the receiving membership relationship according to the approved data model.
6. Preserve the source membership's history.
7. Record the effective date and completion details.
8. Mark the transfer `COMPLETED`.
9. Write the required audit events.
10. Commit the transaction.

The system must not leave the source and receiving records in contradictory states if a database operation fails.

Notifications and transactional outbox delivery are not implemented.

## 8.7 Transfer rejection and cancellation

When a transfer is rejected:

- The actor must have authority to perform that action.
- The transfer must enter `REJECTED`.
- The source membership remains `ACTIVE`.
- The operation must be safe to retry.
- The action must be audited.

Cancellation is deferred; a rejected transfer retains its history.

## 8.8 Conflicting transfers

If multiple transfer requests exist for the same membership:

- The system must identify the conflict.
- Only the permitted workflow may proceed.
- Conflicting requests must not independently complete.
- The system must preserve the records needed for review.
- Resolution must be authorized and audited.

Use database-level concurrency protection, not merely frontend warnings.

# 9. Deferred Cross-Tenant Transfer Architecture

The initial implementation does not permit transfers across tenant boundaries.
Any future cross-tenant transfer requires a separate approved design and
implementation; the following controls are requirements for that future work,
not behavior available in the initial workflow.

The database must not weaken tenant isolation to make this convenient.

The transfer service must provide a narrowly controlled workflow that authorizes specific operations across the source and receiving tenants.

## 9.1 Required controls

- Explicit source and destination tenant identifiers.
- Validated source membership and receiving organization.
- A dedicated transfer record.
- A minimum-disclosure review payload.
- Authorized source and destination actors.
- Explicit approval state.
- Safe handling of cancellation and rejection.
- Transaction-safe membership changes.
- Auditable cross-tenant access.
- No general-purpose cross-tenant member search.

## 9.2 Data-sharing boundary

The receiving organization should receive only the data necessary for the approved transfer.

Examples of potentially necessary information include:

- Verified identity details.
- Transfer status.
- Membership information required by the receiving workflow.
- Relevant approval records or decision references.

The following must not be shared automatically:

- Pastoral or counselling notes.
- Unrelated private communications.
- Unrelated historical membership details.
- Financial records.
- Internal staff notes.
- Other members' information.

Any additional disclosure requires a separately authorized purpose and an applicable lawful basis.

## 9.3 Technical implementation

The cross-tenant workflow should be implemented in a dedicated application service with explicit source and destination authorization checks.

Where a workflow spans independent database transactions or external services, use a durable state machine and idempotent processing. Do not assume that one ordinary database transaction can cover all external effects.

# 10. Duplicate-Member Review

## 10.1 Purpose

Duplicate review helps prevent fragmented membership records without making unsafe identity assumptions.

## 10.2 Workflow

1. The system detects a potential duplicate using approved matching signals.
2. It creates a review candidate.
3. It limits visibility to authorized reviewers.
4. The reviewer examines permitted evidence.
5. The reviewer records a decision and rationale.
6. If the records represent different people, the candidate is dismissed.
7. If the records represent the same person, the system follows the approved linking or merge workflow.
8. The system records the outcome.

## 10.3 Merge safeguards

A merge must never be a casual profile update.

Before merging records, the system must:

- Confirm the actor's permission.
- Confirm the identity decision.
- Identify affected memberships and relationships.
- Identify conflicting identifiers and assignments.
- Preserve historical references.
- Prevent accidental cross-tenant data exposure.
- Record the source and destination records.
- Support controlled recovery or correction where feasible.

If a merge crosses tenant boundaries, it must use a separate, explicitly authorized process.

Automated similarity scoring may assist reviewers, but it must not independently authorize an irreversible merge.

# 11. Organization Separation

## 11.1 Definition

Organization separation occurs when an organization leaves an existing governance structure, changes its tenant boundary or otherwise requires its data and access relationships to be reorganized.

It is not equivalent to deleting an organization.

## 11.2 Preconditions

Before separation begins:

- The requestor's authority is verified.
- The intended destination governance structure is defined.
- The affected organizations and tenants are identified.
- Applicable legal and contractual obligations are reviewed.
- Data ownership and export scope are agreed.
- Subscription coverage is reviewed separately.
- The proposed migration and recovery plans are approved.

## 11.3 Separation workflow

1. An authorized actor requests separation.
2. The system creates a `SEPARATION_PENDING` process.
3. The authorized reviewer verifies the request.
4. The system identifies affected records and relationships.
5. The parties confirm the permitted data-sharing and export scope.
6. A controlled migration or ownership-change plan is prepared.
7. The system validates the destination and required permissions.
8. Data is migrated or reassigned under the approved plan.
9. Record counts, relationships and access rules are validated.
10. Existing assignments are reviewed and revoked or recreated as appropriate.
11. Subscription coverage and billing are updated through their own workflow.
12. The separation is finalized.
13. The system records audit evidence and notifies authorized parties.

## 11.4 Separation safeguards

- Do not perform broad tenant reassignment without a reviewed migration plan.
- Do not assume that the denomination paying the subscription owns all church data.
- Do not automatically transfer every record to the destination tenant.
- Do not delete the source records before the migration is validated.
- Do not leave old administrators with access after their authority ends.
- Do not assume that removing a hierarchy relationship automatically resolves all data-access rights.
- Preserve required audit and historical references.
- Apply the approved legal retention and deletion rules.

# 12. Subscription-Related Access Restrictions

Subscription state and organizational authorization are separate.

A subscription may affect whether an organization can use particular subscription-dependent features. It must not silently rewrite role assignments.

## 12.1 Proposed subscription states

- `TRIAL`
- `ACTIVE`
- `GRACE_PERIOD`
- `RESTRICTED`
- `CANCELLED`

The exact transition rules and timing remain subject to commercial approval.

## 12.2 Restriction behavior

When a subscription becomes restricted:

- Existing records are not automatically deleted.
- Subscription-dependent operations may be disabled according to the plan.
- Authorized administrators retain access to the functions specifically allowed for billing, recovery and approved export.
- Subscription status does not grant access to another organization's records.
- Subscription renewal does not automatically restore revoked user permissions.
- All subscription-state changes must be auditable.

The backend must evaluate both authorization and entitlement for a protected feature.

# 13. Notifications and Background Processing

Notifications are secondary effects of business workflows.

A notification failure must not silently invalidate a committed membership or transfer transaction.

## 13.1 Requirements

- Create durable notification work after successful business-state changes.
- Use idempotency keys or equivalent duplicate-prevention controls.
- Apply bounded retries and backoff.
- Record delivery failures.
- Avoid including unnecessary sensitive information in notification messages.
- Revalidate recipient authorization when displaying protected content.
- Prevent a notification link from bypassing normal authorization.
- Avoid revealing whether another person has an account or membership through generic registration and recovery responses.

A transactional outbox is the preferred candidate when reliable coordination between database changes and asynchronous events is required.

# 14. Transaction and Concurrency Requirements

The following operations require concurrency-safe handling:

- Membership approval.
- Membership activation and reactivation.
- Transfer initiation and completion.
- Transfer cancellation and rejection.
- Duplicate resolution and merge.
- Organization separation.
- Privileged role assignment and revocation.
- Subscription entitlement changes.

For each operation:

1. Validate the caller's authorization.
2. Validate the current workflow state.
3. Protect relevant records against conflicting updates.
4. Apply required database constraints.
5. Commit business changes and durable audit/outbox information consistently.
6. Return a safe, deterministic response.
7. Process external side effects asynchronously where appropriate.

The system must support safe retries after timeouts and network failures.

An idempotency mechanism is required for operations where duplicate submission could cause inconsistent or repeated outcomes.

# 15. Audit and Retention

The system must record significant business decisions, including:

- Organization creation and hierarchy changes.
- Membership requests and decisions.
- Membership status transitions.
- Transfer initiation, approval, rejection, cancellation and completion.
- Duplicate-review outcomes.
- Identity linking and record merges.
- Organization separation.
- Privileged assignment changes.
- Subscription restrictions and restoration.
- Exceptional support access.
- Authorized exports.

Audit records must identify the actor, action, target, applicable scope, timestamp and relevant outcome.

The system must not indiscriminately cascade-delete historical records when a membership, person or organization relationship ends.

Retention and deletion must follow approved category-specific policies and applicable law.

# 16. Failure Handling

| Failure | Required behavior |
|---|---|
| Unauthorized actor | Reject the operation without disclosing protected information |
| Invalid state transition | Reject without changing the business state |
| Organization does not belong to expected tenant | Fail closed and record an appropriate security event |
| Duplicate transfer submission | Return or identify the existing operation where safe |
| Concurrent transfer conflict | Permit only the valid transition; reject or queue the conflicting operation |
| Required approval missing | Do not complete the workflow |
| Database failure during transfer | Roll back the incomplete transaction |
| Notification delivery failure | Retain the committed business result and retry notification delivery |
| Migration validation failure | Stop finalization and initiate controlled recovery |
| Invalid or expired verification token | Reject safely without exposing account details |
| Subscription restriction | Apply defined feature restrictions without deleting records |
| Audit persistence failure | Fail closed for operations whose required audit cannot be reliably preserved, or use a proven transactional outbox design |

The implementation must distinguish recoverable operational errors from security violations.

# 17. Minimum Acceptance Tests

Before a controlled pilot, automated tests must verify:

1. An unverified account cannot bypass the approved activation workflow.
2. A member cannot approve their own membership without explicit policy authorization.
3. A church administrator cannot manage an unrelated organization.
4. A parent organization cannot access subordinate member records solely because of hierarchy.
5. A transfer exposes only the permitted review information.
6. A receiving organization cannot complete a transfer without mandatory approvals.
7. Two concurrent transfer requests cannot both complete against the same source membership.
8. A failed transfer transaction does not leave contradictory membership states.
9. A duplicate candidate does not trigger an automatic merge.
10. A record merge preserves required history and relationships.
11. An organization separation does not leave unauthorized assignments active.
12. Subscription restriction does not delete membership data.
13. A subscription payer cannot access member records without a separate authorization grant.
14. Notification failure does not undo a committed transfer.
15. A revoked administrator cannot continue privileged actions through a stale session or permission cache.
16. Unauthorized cross-tenant requests fail closed.
17. Missing tenant context cannot result in unscoped data access.
18. Every consequential workflow decision produces the required audit evidence.

# 18. Open Decisions

| ID | Decision | Required resolution |
|---|---|---|
| WF-01 | Who may initiate a transfer? | Approve member, source-representative and receiving-representative initiation rules |
| WF-02 | Source-organization approval | Determine when it is mandatory and define escalation |
| WF-03 | Transfer deadlines | Define review deadlines and overdue handling |
| WF-04 | Primary membership invariant | Finalize rules for branches, congregations and exceptional cases |
| WF-05 | Rejoining after termination | Resolved by DEC-090: `TERMINATED` is final; rejoining creates a new membership |
| WF-06 | Duplicate matching | Define permitted matching signals and reviewer visibility |
| WF-07 | Merge recovery | Define correction and recovery procedures |
| WF-08 | Organization separation | Define authority, migration approval and data export rules |
| WF-09 | Retention | Obtain legal review and approve category-specific schedules |
| WF-10 | Subscription restriction | Finalize grace periods and the exact permitted recovery functions |
| WF-11 | Approval separation | Identify workflows that require different requesters and approvers |
| WF-12 | Cross-tenant persistence | Select and validate the database representation and authorization mechanism |

# 19. Completion Criteria

CH-06 is ready to guide implementation when:

- Organization and membership states are finalized.
- Every state transition has an authorization rule.
- Transfer approvals and deadlines are agreed.
- The primary membership invariant is precisely defined.
- Cross-tenant transfer access is explicitly constrained.
- Duplicate review and merge recovery are specified.
- Organization separation has an approved migration and access-revocation process.
- Subscription restrictions are separated from permissions.
- Transaction and concurrency protections are tested.
- Audit, notification and failure-handling requirements are implemented.

---

**End of CH-06 — Organization, Membership and Transfer Workflows v1.0**