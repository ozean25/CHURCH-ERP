# CHURCH ERP
## Authorization and Role Matrix

**Document ID:** CH-05  
**Version:** 1.0  
**Status:** Proposed implementation baseline  
**Architecture:** Multi-tenant SaaS, modular monolith  
**Backend:** NestJS and TypeScript  
**Database:** PostgreSQL  
**Authorization approach:** Role-based access control with organization-scoped permissions and contextual checks

---

# 1. Purpose

This document defines the authorization model for Church ERP.

It specifies:

- System and organization roles.
- Permission categories.
- Organizational scope.
- Administrative delegation.
- Membership and transfer controls.
- Subscription administration.
- Audit access.
- Support access.
- Cross-tenant operations.
- Enforcement requirements for the backend and database.

The objective is to prevent unauthorized actions and information disclosure while allowing legitimate church administration.

# 2. Authorization Principles

## 2.1 Deny by default

A user receives no protected permissions unless an explicit, valid authorization grants them.

Unrecognized roles, missing organization context, inactive assignments and unresolved authorization conditions must fail closed.

## 2.2 Least privilege

Users receive only the permissions needed for their assigned responsibilities.

Permissions must be limited by organization and, where necessary, by record, workflow state or action.

## 2.3 Server-side enforcement

The frontend may hide unauthorized navigation items and actions, but this is only a usability measure.

The backend must independently authorize every protected request.

## 2.4 Separation of identity and authority

The following concepts remain separate:

- Account authentication.
- Person identity.
- Church membership.
- Organization assignment.
- Role assignment.
- Permission to perform a specific operation.

A person may be a church member without a login account. A login account does not automatically confer membership or administrative privileges.

## 2.5 Explicit organizational boundaries

An administrator's authority is limited to the organizations covered by their authorized assignments.

A parent organization does not automatically receive access to every subordinate organization's records.

## 2.6 Auditability

Consequential authorization changes and sensitive operations must generate appropriate audit events.

# 3. Role Catalogue

The initial role catalogue includes ten roles.

| Role | Scope | Principal responsibilities |
|---|---|---|
| Platform Administrator | Platform | Platform configuration, controlled support and authorized platform-level operations |
| Organization Administrator | Assigned organization | Church configuration, user assignments and permitted administrative operations |
| Pastor / Church Leader | Assigned organization | Church leadership workflows and authorized oversight |
| Membership Secretary | Assigned organization | Membership records, verification and transfer processing |
| Treasurer | Assigned organization | Reserved for future church financial management; no finance functionality in the MVP |
| Finance Approver | Assigned organization | Reserved for future financial approval workflows; no finance functionality in the MVP |
| Ministry Leader | Assigned ministry or organization | Ministry participation and relevant ministry operations |
| Communications Officer | Assigned organization | Announcements and permitted communications |
| Read-only Auditor | Explicitly assigned scope | Read-only access to approved records and audit information |
| Member | Own account and permitted self-service records | Personal profile and member self-service |

These are predefined roles, not unconditional grants of every permission associated with a job title.

The final permission catalogue determines their actual capabilities.

# 4. Permission Catalogue

Permissions should use stable identifiers.

The following is the initial proposed catalogue.

## 4.1 Organization administration

| Permission | Meaning |
|---|---|
| `organization.read` | View authorized organization details |
| `organization.update` | Update permitted organization settings |
| `organization.relationship.read` | View authorized organizational relationships |
| `organization.relationship.manage` | Manage permitted relationships |
| `organization.assignment.read` | View assignments |
| `organization.assignment.create` | Create authorized assignments |
| `organization.assignment.update` | Update authorized assignments |
| `organization.assignment.revoke` | Revoke assignments |
| `organization.role.manage` | Manage permitted organization roles |

These permissions must not allow an administrator to grant privileges beyond their own delegation authority.

## 4.2 Membership

| Permission | Meaning |
|---|---|
| `membership.request.create.own` | Submit a self-service request for an active organization |
| `membership.request.read.own` | Read requests submitted by the authenticated account |
| `membership.request.read` | Read the request queue and details within an assigned organization |
| `membership.request.verify` | Verify a request and move it to pending approval |
| `membership.request.approve` | Approve a verified request where permitted |
| `membership.request.reject` | Reject a verified request where permitted |
| `member.read` | Read authorized membership records |
| `member.create` | Create a membership request or record through the permitted workflow |
| `member.update` | Update permitted membership information |
| `member.verify` | Verify membership requests |
| `membership.approve` | Approve membership where the workflow permits |
| `membership.status.manage` | Perform authorized membership status transitions |
| `membership.history.read` | View authorized membership history |
| `membership.export` | Export permitted membership data |

Viewing a record does not automatically authorize exporting it.
Self-service request submission is available to any authenticated, email-verified account and does not require an organization assignment. Requester-owned reads are limited to that account. The initial reviewer implementation grants request-queue and decision access only to an active Membership Secretary assignment for the selected organization; Organization Administrators and Pastors are denied until scoped permissions are represented and enforced.

## 4.3 Transfers and duplicate review

| Permission | Meaning |
|---|---|
| `transfer.initiate` | Initiate a permitted transfer |
| `transfer.initiate.own` | Initiate a transfer for the authenticated member's own active membership |
| `transfer.initiate.on_behalf` | Initiate for a member after recording their authorization; source Membership Secretary only |
| `transfer.read` | View transfers within the actor's authorized scope |
| `transfer.source.release` | Release a transfer from the source organization |
| `transfer.accept` | Accept a transfer on behalf of the receiving organization |
| `transfer.reject` | Reject a transfer at the actor's current review stage |
| `transfer.approve.additional` | Provide an additional approval required by governance policy |
| `duplicate.review` | Review potential duplicate records |
| `duplicate.resolve` | Resolve a duplicate review through an approved action |

The initial workflow is same-tenant only. Members may initiate for their own active membership; Membership Secretaries may act only within an active source or receiving assignment. The initiator cannot decide their own transfer. Receiving-side reads disclose only the member's name and source membership status. Organization Administrators and Pastors have no transfer review authority until scoped permissions are approved and enforced.

## 4.4 Attendance

| Permission | Meaning |
|---|---|
| `attendance.read` | View authorized attendance records |
| `attendance.record` | Record attendance |
| `attendance.update` | Correct attendance records where permitted |
| `attendance.export` | Export authorized attendance data |

## 4.5 Events and ministries

| Permission | Meaning |
|---|---|
| `event.read` | View authorized events |
| `event.create` | Create events |
| `event.update` | Update permitted events |
| `event.cancel` | Cancel events where authorized |
| `ministry.read` | View authorized ministries |
| `ministry.manage` | Manage ministry records |
| `ministry.assignment.manage` | Manage permitted ministry assignments |

Ministry leadership does not automatically grant access to unrelated membership records or organization administration.

## 4.6 Communications

| Permission | Meaning |
|---|---|
| `announcement.read` | View authorized announcements |
| `announcement.create` | Draft announcements |
| `announcement.update` | Update permitted drafts |
| `announcement.publish` | Publish authorized announcements |
| `announcement.cancel` | Cancel or withdraw announcements where permitted |
| `notification.read.own` | Read the user's own notifications |
| `notification.preference.manage.own` | Manage permitted personal notification preferences |

Recipient scope must be validated independently of the ability to create or publish an announcement.

## 4.7 Subscription administration

| Permission | Meaning |
|---|---|
| `subscription.read` | View authorized subscription details |
| `subscription.manage` | Manage permitted subscription settings |
| `subscription.payment.record` | Record a reported payment |
| `subscription.payment.verify` | Verify a payment where authorized |
| `subscription.entitlement.read` | Read applicable entitlements |
| `subscription.exception.approve` | Approve a permitted subscription exception |

Subscription administration must not automatically grant access to covered churches' membership records.

## 4.8 Audit and reporting

| Permission | Meaning |
|---|---|
| `audit.read` | Read audit events within an authorized scope |
| `report.read` | View authorized reports |
| `report.export` | Export permitted reports |
| `export.request` | Request a permitted data export |
| `export.download` | Download an authorized completed export |

Audit access should be read-only by default. Ordinary application users must not modify or delete audit events.

## 4.9 Platform operations

| Permission | Meaning |
|---|---|
| `platform.tenant.manage` | Perform authorized tenant-level administration |
| `platform.configuration.manage` | Manage approved platform settings |
| `platform.support.manage` | Manage support cases |
| `platform.security.review` | Review approved security information |
| `platform.support.access.request` | Request exceptional access for support |
| `platform.support.access.approve` | Approve exceptional support access where permitted |

These permissions must be restricted to explicitly authorized platform personnel.

## 4.10 Account self-service

| Permission | Meaning |
|---|---|
| `profile.read.own` | Read the user's own permitted profile |
| `profile.update.own` | Update permitted personal profile fields |
| `account.security.manage.own` | Manage permitted account security settings |
| `session.revoke.own` | Revoke the user's own sessions |
| `data.request.create.own` | Submit an applicable personal-data request |

Self-service permissions must never authorize changes to formal membership status, organizational roles or other users' records.

# 5. Role-to-Permission Matrix

Legend:

- **Full** — Permission is ordinarily included within the role's assigned scope, subject to workflow and contextual restrictions.
- **Limited** — Only specific operations or records are permitted.
- **Self** — Only the user's own permitted records.
- **None** — Not granted by this role.
- **Conditional** — Requires additional authorization, workflow conditions or a separate permission.

| Capability | Platform Admin | Org Admin | Pastor / Leader | Membership Secretary | Ministry Leader | Communications Officer | Read-only Auditor | Member |
|---|---|---|---|---|---|---|---|---|
| Platform configuration | Full | None | None | None | None | None | None | None |
| Organization settings | Conditional | Full | Limited | None | None | None | Read-only | None |
| User assignments | Conditional | Conditional | None by default | None | None | None | Read-only | None |
| Membership records | Conditional | Limited | Limited | Full | Limited | None | Read-only | Self |
| Membership request review | None by default | None | None | Full within assigned organization | None | None | None | None |
| Membership status changes | None by default | Conditional | Conditional | Conditional | None | None | None | None |
| Transfer processing | None | None | None | Full within assigned source/receiving workflow | None | None | None | Initiate own transfer |
| Duplicate review | Conditional | Conditional | None by default | Full within workflow | None | None | Read-only if authorized | None |
| Attendance | Conditional | Full | Full | Limited | Limited | None | Read-only | Own information where supported |
| Events | Conditional | Full | Full | Limited | Limited | Limited | Read-only | Read-only where published |
| Ministry management | Conditional | Full | Full | Limited | Limited within assigned ministry | None | Read-only | None |
| Announcements | Conditional | Full | Full | Limited | Limited if authorized | Full within scope | Read-only | Read published items |
| Subscription administration | Platform-level only | Limited | None by default | None | None | None | Read-only if authorized | Own permitted subscription information |
| Audit records | Conditional | Limited | Limited if authorized | Limited if authorized | None | None | Read-only within scope | None |
| Personal profile | Authorized support only | Self | Self | Self | Self | Self | Self | Self |

**Important:** This matrix establishes the intended role boundaries. It does not replace the machine-readable permission catalogue or endpoint-level authorization rules.

The platform administrator must not automatically receive unrestricted access to church membership records merely because they administer the platform.

Any exceptional access must use the controlled support-access process.

# 6. Scope and Organization Context

## 6.1 Assignment model

A user's effective authority is determined by:

- Their authenticated account.
- Their active organization assignment.
- The permissions granted by the assigned role.
- Any applicable workflow restrictions.
- The record's organization and tenant.
- Additional controls required for the operation.

The backend must not infer authority from a user-supplied organization identifier.

## 6.2 Organization switching

When a user switches organizations:

1. Validate the authenticated session.
2. Resolve the selected organization.
3. Verify an active assignment.
4. Establish the authorized request context.
5. Apply scoped database queries and RLS policies.
6. Invalidate or clear client-side data from the previous organization.
7. Record significant context or security events where appropriate.

A user authorized in Organization A must not access Organization B simply by modifying a URL, request body or frontend state.

## 6.3 Parent and subordinate organizations

A parent organization receives only the permissions explicitly granted under the accepted governance model.

A parent-child relationship does not automatically grant access to:

- Individual member profiles.
- Pastoral information.
- Attendance details.
- Membership history.
- Private communications.
- Subscription administration outside its authorized scope.

# 7. Administrative Delegation

Organization administrators may delegate only the permissions they are authorized to grant.

The delegation service must validate:

1. The actor's active assignment.
2. The actor's delegation authority.
3. The target organization.
4. The role being granted.
5. Whether the role exceeds the actor's authority.
6. Any additional approval requirement.
7. Whether the target account is eligible for the assignment.

Administrators must not be able to grant themselves additional privileges through the ordinary assignment workflow.

System roles and platform-level privileges must be protected against unauthorized modification.

Custom roles must be created from an approved permission catalogue.

# 8. Sensitive and High-Impact Operations

Certain operations require additional controls beyond ordinary role membership.

| Operation | Required controls |
|---|---|
| Granting administrative privileges | Delegation validation, audit and any required approval |
| Revoking privileged access | Authorization, immediate effect where appropriate and audit |
| Changing security-sensitive account settings | Reauthentication where justified |
| Resolving cross-tenant duplicate candidates | Explicit permission, minimal disclosure and audit |
| Completing a membership transfer | Valid state transition, required approvals, transaction safety and audit |
| Exporting membership data | Specific export permission, organization scope and audit |
| Changing subscription entitlements | Authorized subscription administration and audit |
| Approving a payment | Payment-verification permission and separation of duties where required |
| Exceptional support access | Justification, approval, limited scope and duration, audit and revocation |
| Reading restricted audit information | Explicit permission and appropriate scope |

The exact reauthentication and approval requirements must be defined in the relevant workflow and security specifications.

# 9. MFA and Session Enforcement

Mandatory MFA applies to privileged users, including platform administrators, designated church administrators and other high-impact roles.

The initial MFA method is TOTP authenticator applications.

The backend must enforce MFA requirements. Hiding privileged pages until MFA enrollment is complete is insufficient.

The system must also:

- Revoke or restrict sessions when security events require it.
- Apply approved session expiration rules.
- Support secure account recovery.
- Require appropriate reauthentication for sensitive operations.
- Prevent recovery procedures from bypassing MFA without equivalent security controls.
- Audit consequential MFA and session-management events.

Ordinary members are not required to use MFA in the MVP.

# 10. Platform Administrator Access

Platform administration must be separated from church-level administration.

Platform administrators may manage approved platform functions, but their role does not automatically authorize unrestricted viewing of church records.

Where exceptional access to church data is necessary for support or incident response:

1. A specific purpose must be recorded.
2. The relevant organization and data scope must be identified.
3. The access must be approved by an authorized party, where required.
4. Access must be limited in duration and privilege.
5. Sensitive actions must be logged.
6. Access must be revoked when the task is complete.
7. The access record must remain available for appropriate audit review.

Emergency access, if introduced, must be narrowly defined and subject to retrospective review.

# 11. Read-only Auditor

The Read-only Auditor role provides access to approved records within an explicit scope.

The role must not automatically grant access to every tenant or every audit event.

Requirements:

- Read-only by default.
- No membership creation or modification.
- No role assignment or revocation.
- No subscription or payment changes.
- No deletion of records.
- No unrestricted exports.
- No access to unrelated organizations.
- Additional export permission where required.
- Audit logging for access to particularly sensitive information where justified.

# 12. Member Self-Service

Members may:

- View their own permitted profile.
- Update approved personal fields.
- Manage eligible notification preferences.
- Review their own permitted notifications.
- Manage approved account security settings.
- Revoke their own sessions.
- Submit applicable data requests.

Members may not independently:

- Approve their own membership.
- Change their formal membership status.
- Assign themselves to an administrative role.
- Change organizational permissions.
- Approve a transfer on behalf of a church.
- Access another person's profile without authorization.

Email changes require verification of the new address.

# 13. Authorization Implementation in NestJS

The backend should combine role-based access control with organization-scoped and contextual authorization.

A request must be checked against the relevant policy before protected data is returned or changed.

The proposed implementation uses:

- Authentication guards.
- Permission guards or equivalent policy enforcement.
- Organization-context resolution.
- Application-service authorization checks for sensitive workflows.
- Scoped repository or query-layer operations.
- PostgreSQL RLS as defense in depth.

Decorators may declare required permissions, but decorators alone do not establish that a particular record belongs to the authorized organization.

For example, a handler requiring `member.read` must still verify the target member's organization and the caller's effective scope.

Avoid duplicating slightly different authorization rules across controllers. Use a centralized, testable policy mechanism, with explicit contextual checks where necessary.

# 14. Database Enforcement

The database design must support authorization rather than depend exclusively on application behavior.

Required controls include:

- Tenant-consistent foreign keys or equivalent constraints.
- Explicit organization ownership.
- PostgreSQL RLS for appropriate tenant-owned tables.
- Database roles that cannot bypass intended RLS policies.
- Transaction-safe tenant context.
- Protection against context leakage through pooled connections.
- Auditable privileged operations.
- Tests for unauthorized reads, inserts, updates and deletes.

Cross-tenant transfer workflows must use explicit authorization and controlled cross-tenant references rather than disabling isolation generally.

# 15. Audit Requirements

The following actions must produce appropriate audit events:

- Role creation and modification.
- Role assignment and revocation.
- Privilege delegation.
- Membership approval and status changes.
- Membership transfer decisions.
- Duplicate-review resolution.
- Subscription changes.
- Payment verification.
- Sensitive exports.
- Exceptional support access.
- Security-sensitive account changes.
- Organization separation.

Audit events must identify the actor where known, action, target, scope and timestamp.

Audit metadata must not contain passwords, tokens or unnecessary sensitive personal information.

Ordinary application operations must not be able to rewrite or delete protected audit history.

# 16. Authorization Testing

Authorization testing must include both allowed and denied cases.

At minimum, test the following:

1. An unauthenticated user attempts to access a protected endpoint.
2. A member attempts to access another member's private record.
3. A church administrator attempts to access a church outside their assignment.
4. A user changes an organization identifier in a request.
5. A revoked administrator attempts to reuse an existing session.
6. A user attempts to grant a role beyond their delegation authority.
7. A parent organization attempts to access a subordinate church without permission.
8. A subscription payer attempts to access covered churches' member data without authorization.
9. A transfer workflow accesses the minimum permitted information across tenants.
10. A platform administrator attempts exceptional support access without the required approval.
11. A read-only auditor attempts to modify a record.
12. A user attempts to download another organization's export.
13. A request executes with missing or invalid PostgreSQL tenant context.
14. Concurrent requests attempt conflicting membership transfers.
15. A role or permission change occurs while a session remains active.

Tests must verify that unauthorized operations fail safely and do not disclose sensitive record details.

# 17. Outstanding Authorization Decisions

| ID | Matter | Required resolution |
|---|---|---|
| AUTH-01 | Final predefined role-permission assignments | Approve the complete machine-readable matrix |
| AUTH-02 | Custom role boundaries | Define who may create, edit and assign custom roles |
| AUTH-03 | Exceptional support access | Finalize approval, duration, scope and review requirements |
| AUTH-04 | Platform administrator access | Define permitted platform operations and restricted data access |
| AUTH-05 | Cross-tenant workflow authority | Specify transfer and duplicate-review permissions |
| AUTH-06 | Audit visibility | Define which roles may access which audit categories |
| AUTH-07 | Sensitive export policy | Define export permissions, approval conditions and expiry |
| AUTH-08 | Session and permission-cache invalidation | Define measurable revocation behavior |
| AUTH-09 | Role lifecycle | Define handling of disabled roles and users holding those roles |
| AUTH-10 | Future finance segregation of duties | Define before church finance is implemented |

## 17.1 Implemented Foundation (Not Final Policy Approval)

The current implementation establishes organization-assignment persistence,
tenant-consistent assignment ownership, row-level security, authenticated
organization selection, and assignment-verified tenant reads. It deliberately
implements only `organization.read` for `ORGANIZATION_ADMINISTRATOR`,
`PASTOR_CHURCH_LEADER`, and `READ_ONLY_AUDITOR`. This narrow allowlist is an
implementation boundary, not approval of the complete role-to-permission
matrix above; all other roles and permissions remain denied.

The member-data foundation adds tenant- and organization-scoped, read-only
directory and profile endpoints. `ORGANIZATION_ADMINISTRATOR`,
`PASTOR_CHURCH_LEADER`, `MEMBERSHIP_SECRETARY`, and `READ_ONLY_AUDITOR` may
read the basic member fields. `MEMBER` may read only their own non-rejected
membership through an explicitly provisioned one-to-one account/person link.
`MINISTRY_LEADER` and unassigned roles remain denied until ministry-scoped
authorization exists. Responses omit date of birth and contact details;
runtime database privileges for these new records are read-only. This is a
narrow implementation baseline, not approval of the complete matrix.

First-administrator provisioning is available only through a controlled,
audited operator bootstrap. It requires an active, email-verified account with
MFA enabled, an active organization and tenant, and no existing active
organization administrator. The bootstrap revokes the target account's active
sessions. General assignment creation, delegation, revocation, platform
support access, and permission-cache invalidation remain unimplemented. Member
creation, updates, status changes, audit history, and other protected
business-data operations remain unavailable; membership requests and
same-tenant transfers are implemented as described below.

Membership-request implementation baseline:

- The `MEMBERSHIP_SECRETARY` assignment is the only role currently enabled to
  read the review queue, verify, approve, or reject a request.
- `ORGANIZATION_ADMINISTRATOR` and `PASTOR_CHURCH_LEADER` request-review access
  remains denied until an explicit organization-scoped permission is modeled
  and enforced. Their existing member-read access does not imply review access.
- A requester may read only their own request. Requesters cannot approve or
  reject their own request.
- Organization context and current assignment are revalidated server-side for
  reviewer operations; the requester path does not use a client-supplied tenant
  identifier as authority.

## 17.2 Executable Matrix and Enforcement (Implemented 2026-11-30)

The machine-readable matrix is `apps/api/src/authorization/permissions.ts`.
It lists only permissions that guard implemented operations:

| Permission | Granted to |
|---|---|
| `organization.read` | Organization Administrator, Pastor/Church Leader, Read-only Auditor |
| `organization.profile.read` | Organization Administrator, Pastor/Church Leader, Membership Secretary, Read-only Auditor: the full profile and the church's branches and congregations (names, types, status only; DEC-112, DEC-114). Everyone in the organization sees its name. |
| `organization.update`, `organization.unit.create` | Organization Administrator (MFA; also enforced by RLS and the unit-creation function, DEC-112, DEC-113) |
| `member.read` | Organization Administrator, Pastor/Church Leader, Membership Secretary, Read-only Auditor |
| `membership.request.read` / `.verify` / `.approve` / `.reject` | Membership Secretary |
| `member.create`, `member.update`, `membership.status.manage`, `membership.history.read` | Membership Secretary (DEC-087–DEC-090) |
| `attendance.summary.read` | Organization Administrator, Pastor/Church Leader, Membership Secretary, Read-only Auditor (DEC-093) |
| `attendance.record`, `attendance.update` | Organization Administrator, Pastor/Church Leader, Membership Secretary (DEC-092) |
| `attendance.read`, `attendance.member.mark` | Pastor/Church Leader, Membership Secretary (DEC-092, DEC-093) |
| `ministry.read` | Organization Administrator, Pastor/Church Leader, Membership Secretary, Read-only Auditor, Ministry Leader, Communications Officer: opens the ministries area; RLS shows all ministries to the first four and otherwise only those the caller leads or takes part in (DEC-102, DEC-103) |
| `ministry.manage` | Organization Administrator, Pastor/Church Leader (DEC-104) |
| `ministry.participant.read`, `ministry.participant.manage` | Pastor/Church Leader, Membership Secretary; plus, for one ministry, that ministry's own leaders whatever their role (checked per ministry by the service and by RLS) (DEC-103, DEC-104) |
| `transfer.read`, `transfer.initiate.on_behalf`, `transfer.source.release`, `transfer.accept`, `transfer.reject` | Membership Secretary |
| `event.read` | Organization Administrator, Pastor/Church Leader, Membership Secretary, Read-only Auditor, Ministry Leader, Communications Officer: opens the events area; RLS shows every event (drafts included) to Administrators, Pastors, Secretaries, Communications Officers and Auditors, and otherwise what was published for the church or the caller's ministries plus their own ministries' events for leaders (DEC-108, DEC-110) |
| `event.manage` | Organization Administrator, Pastor/Church Leader: every event; plus, for one ministry's events, that ministry's own leaders (checked per event by the service and by RLS on the old and new row) (DEC-108) |
| `announcement.read` | Every assignable staff role: opens announcements; RLS shows every announcement to Administrators, Pastors, Secretaries, Communications Officers and Auditors, and otherwise what was published for the church, the caller's ministries or staff, plus their own ministries' announcements for leaders (DEC-116) |
| `announcement.manage` | Organization Administrator, Pastor/Church Leader, Communications Officer: any audience; plus, for one ministry, that ministry's own leaders (checked by the service and by RLS) (DEC-116) |
| `duplicate.read` | Membership Secretary, Organization Administrator, Read-only Auditor of the unit: possible duplicates and decisions; attendance and ministry counts on a review for Secretaries only (DEC-122) |
| `duplicate.resolve` | Membership Secretary: scan, decide not the same person, propose, decline and approve merges; approval by a Secretary other than the proposer, enforced in the database (DEC-122, DEC-123) |
| `member.read.own`, `transfer.read.own`, `transfer.initiate.own`, `ministry.read.own`, `event.read.own`, `announcement.read.own` | Member self-service context only (explicit account/person link plus a non-rejected membership in the selected organization) |
| `organization.assignment.read` / `.create` / `.revoke` | Organization Administrator (MFA required; also enforced by RLS, CH-04 §8.3) |

`member.read.own` and `transfer.read.own` are added to the catalogue in §4 by
this baseline to express self-scoped reads. Treasurer, Finance Approver and a
`MEMBER` assignment grant nothing (Ministry Leader and Communications Officer
grant only `ministry.read` and `event.read`, so they can lead ministries and plan their events, DEC-102, DEC-108). The §4.5 catalogue entries `event.create`, `event.update` and `event.cancel` are implemented together as `event.manage`; an account holding only such an assignment may still use member
self-service through its person link.

Enforcement:

- `OrganizationContextService` is the only component that turns assignments
  and person links into permissions. It re-verifies the assignment and the
  active organization/tenant inside the tenant-scoped transaction.
- Privileged MFA (DEC-082) is enforced in that resolver, so it applies to every
  organization-scoped route; a privileged assignment without MFA never falls
  back to member self-service.
- `OrganizationContextGuard` requires each route's `@RequirePermissions`
  declaration (any one listed permission suffices). Undeclared routes are
  denied, and a unit test fails if a guarded route lacks a declaration.
- Services still apply record, state, and stage checks (for example the
  transfer review stage requires `transfer.source.release`, `transfer.accept`,
  or `transfer.reject` specifically).
- Revocation takes effect on the next request because context is resolved per
  request; no permission cache exists (AUTH-08).
- `available-organizations` lists permission-granting assignments and, for an
  account with a person link, organizations where that person holds a
  non-rejected membership (the same condition the resolver applies). An
  organization covered by a permission-granting assignment is never offered as a
  member context, matching the resolver's no-fallback rule.
- RLS policies that name `MEMBERSHIP_SECRETARY` are defence in depth and must be
  updated by migration whenever the matrix changes.
- Attendance (DEC-091–DEC-094), implemented, refines the "Attendance"
  row of §5 for privacy (CH-10 §8.3): totals for Organization Administrators,
  Pastors, Membership Secretaries and Read-only Auditors; who attended for
  Pastors and Membership Secretaries only; headcount recording and correction
  for Administrators, Pastors and Secretaries; member marking for Pastors and
  Secretaries only. Ministry Leaders and Communications Officers have no
  attendance access until ministry scoping exists.
- Member record management (DEC-087–DEC-090), implemented: `member.create`,
  `member.update` (corrections), `membership.status.manage` and
  `membership.history.read` are granted to Membership Secretary only;
  Organization Administrators, Pastors and Read-only Auditors keep `member.read`.
- Assignment administration (DEC-083–DEC-085): assignable roles are
  Organization Administrator, Pastor/Church Leader, Membership Secretary,
  Ministry Leader, Communications Officer and Read-only Auditor. `MEMBER` is
  never an assignment, and `TREASURER`/`FINANCE_APPROVER` are not assignable
  while church finance is outside the MVP (DEC-005). Targets are found by exact
  verified email with a uniform response for missing or ineligible accounts.
  Administrators cannot change their own access; the last active administrator
  cannot be revoked; grants and revocations are audited atomically.

# 18. Acceptance Criteria

The authorization design is ready for implementation when:

- Every protected operation maps to an explicit permission.
- Every permission has a defined organizational scope.
- Role assignments are validated server-side.
- Administrative delegation is constrained.
- Tenant isolation is enforced independently of frontend behavior.
- Cross-tenant workflows have explicit policies.
- Privileged MFA is enforced server-side.
- Exceptional support access is controlled and auditable.
- Sensitive exports have separate authorization rules.
- Revoked permissions cease authorizing protected operations.
- Automated tests cover both authorized and unauthorized cases.
- The role matrix agrees with the database, API and workflow specifications.

---

**End of CH-05 — Authorization and Role Matrix v1.0**