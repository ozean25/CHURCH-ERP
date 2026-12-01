# CHURCH ERP
## Logical Database Design

**Document ID:** CH-04  
**Version:** 1.0  
**Status:** Proposed implementation baseline  
**Database:** PostgreSQL  
**ORM:** Prisma, provisionally selected  
**Architecture:** Multi-tenant modular monolith  
**Initial market:** Zambia  
**Related documents:** CH-01, CH-02, CH-03, CH-05, CH-06, CH-07 and CH-10

---

# 1. Purpose

This document defines the logical data model for Church ERP.

It establishes:

- The primary entities and their responsibilities.
- Relationships between accounts, people, churches and memberships.
- Tenant and organizational ownership.
- Authorization and role assignments.
- Membership and transfer lifecycles.
- Attendance, events, ministries and communications.
- Subscription administration.
- Audit records, files and notifications.
- Database constraints and indexes.
- PostgreSQL row-level security requirements.
- Migration, backup and data-retention considerations.

The document is intended to guide the implementation of the PostgreSQL schema, Prisma models, database migrations and application data-access layer.

It does not replace the detailed authorization matrix, workflow specifications or security design.

# 2. Database Design Principles

## 2.1 Referential integrity

Use primary keys, foreign keys, unique constraints and check constraints to prevent invalid relationships and states wherever practical.

Business rules must also be enforced by backend services because some workflows require authorization, contextual validation or multiple related operations.

## 2.2 Separation of concerns

Maintain separate records for:

- User accounts.
- People.
- Formal memberships.
- Organizations and congregations.
- Organizational assignments.
- Roles and permissions.
- Subscriptions and payment records.

For example, deactivating a login account must not automatically terminate a person's church membership.

Likewise, transferring a church member must not automatically delete the person's account.

## 2.3 Tenant isolation

Every tenant-owned record must have a clearly defined ownership boundary.

Queries must not rely on unpredictable identifiers, frontend filtering or organizational hierarchy alone to prevent cross-tenant access.

Tenant isolation must be enforced through backend authorization, scoped database queries and PostgreSQL row-level security where applicable.

## 2.4 Data minimization

Collect only the information needed for defined product functions.

Do not create fields for sensitive pastoral, medical, family or other personal information merely because the database could accommodate them.

Any future collection of additional sensitive information requires a documented business purpose, access policy and retention policy.

## 2.5 Controlled extensibility

The model should accommodate future modules without introducing unnecessary generic tables or premature abstractions.

Church financial management is excluded from the MVP. The current schema must not expose unfinished financial functionality simply because future expansion is anticipated.

# 3. Tenant and Organization Model

## 3.1 Distinguishing tenants from organizations

A **tenant** represents a data and governance boundary.

An **organization** represents a church, denomination, branch or other organizational unit within the platform.

These concepts must not be treated as interchangeable.

For example:

- An independent church can have its own tenant and organization.
- A multi-branch church may have one tenant containing a parent church and multiple branches.
- A denomination may have a tenant containing subordinate churches where governance and data ownership genuinely justify this arrangement.
- Churches within the same denomination may remain separate tenants when their governance and data boundaries require separation.

The denomination name alone must never determine authorization.

## 3.2 Core ownership entities

The principal entities are:

1. `Tenant`
2. `Organization`
3. `OrganizationRelationship`
4. `OrganizationAssignment`
5. `UserAccount`
6. `Person`
7. `Membership`

The tenant defines the principal isolation boundary. Organizations define operational structure. Assignments determine who may act within an organization.

# 4. Entity Catalogue

## 4.1 Identity and people

| Entity | Responsibility |
|---|---|
| `UserAccount` | Authentication identity, account status and security-related account metadata |
| `Person` | Individual's core identity and profile information |
| `AccountPersonLink` | Relationship between an account and a person |
| `EmailAddress` | Verified or unverified email addresses and their status |
| `ContactPoint` | Optional contact details, such as telephone numbers, with verification metadata where required |
| `UserSession` | PostgreSQL-backed server-managed sessions; store only a SHA-256 digest of the opaque token, with idle/absolute expiry and revocation state |
| `MfaCredential` | Privileged-user MFA enrollment metadata and protected credential material |
| `VerificationToken` | Hashed or otherwise securely represented verification and recovery token records |
| `OrganizationAssignment` | A user's authorized organizational role assignment |

The exact implementation may combine or separate some supporting entities after the authentication design is finalized.

## 4.2 Organization and membership

| Entity | Responsibility |
|---|---|
| `Tenant` | Data and governance boundary |
| `Organization` | Church, denomination, branch or other organizational unit |
| `OrganizationRelationship` | Explicit relationship between organizations |
| `Membership` | Formal membership of a person in an organization |
| `MembershipHistory` | Historical membership events and status changes |
| `MembershipTransfer` | Transfer workflow between congregations |
| `TransferApproval` | Approval or decision associated with a transfer |
| `DuplicateReview` | Candidate identity-matching review |
| `DuplicateReviewDecision` | Authorized outcome of a duplicate review |

## 4.3 Authorization

| Entity | Responsibility |
|---|---|
| `Role` | Defined collection of permissions |
| `Permission` | Specific authorized action |
| `RolePermission` | Role-to-permission relationship |
| `OrganizationAssignment` | User's assignment to an organization and role |
| `AssignmentPermissionOverride` | Optional, controlled permission exception if approved by the authorization design |

Permission overrides are not automatically required for the MVP. Prefer predefined roles and carefully controlled custom roles. Introduce individual overrides only if a genuine requirement justifies their complexity.

## 4.4 Church operations

| Entity | Responsibility |
|---|---|
| `Ministry` | Department, ministry or church service group |
| `MinistryAssignment` | Person's participation or role in a ministry |
| `Event` | Church event or activity |
| `EventRegistration` | Optional registration for an event |
| `AttendanceSession` | Defined attendance-taking occasion |
| `AttendanceRecord` | Attendance of a person or other permitted participant |
| `Announcement` | Published or scheduled organizational announcement |
| `AnnouncementRecipient` | Recipient-level delivery or acknowledgement state where needed |
| `Notification` | In-app notification for a user |
| `NotificationPreference` | User's preferences for eligible notification categories |

## 4.5 Subscription and payments

| Entity | Responsibility |
|---|---|
| `SubscriptionPlan` | Configurable plan definition |
| `Subscription` | Subscription lifecycle and current status |
| `SubscriptionCoverage` | Organizations covered by a subscription |
| `SubscriptionEntitlement` | Features and limits granted under the applicable plan |
| `PaymentRecord` | Record of a payment received or reported |
| `PaymentVerification` | Verification decision and supporting metadata |
| `SubscriptionEvent` | Historical subscription state transitions |

These records concern Church ERP's commercial subscription service, not the church's own financial accounts.

## 4.6 Platform operations

| Entity | Responsibility |
|---|---|
| `AuditEvent` | Protected record of consequential business and security events |
| `FileObject` | Metadata for privately stored uploaded files |
| `ExportJob` | Authorized data-export request and execution status |
| `BackgroundJobRecord` | Optional application-level tracking of consequential asynchronous work |
| `SupportCase` | Support issue, severity, ownership and resolution |
| `DataRequest` | Authorized privacy-related access, correction or deletion request |

Not every supporting entity needs a dedicated table in the first migration. The implementation backlog should introduce entities when their associated capabilities are implemented.

# 5. Core Entity Relationships

The following diagram describes the principal logical relationships.

```text
TENANT
  |
  | 1:N
  v
ORGANIZATION
  |
  | 1:N
  +-------------------------+
  |                         |
  v                         v
MEMBERSHIP                EVENT
  |                         |
  v                         v
PERSON                 EVENT_REGISTRATION
  |
  +----------------------+
  |                      |
  v                      v
ATTENDANCE_RECORD    MINISTRY_ASSIGNMENT


USER_ACCOUNT
  |
  +--------------------------+
  |                          |
  v                          v
ACCOUNT_PERSON_LINK     USER_SESSION
  |
  v
PERSON

USER_ACCOUNT
  |
  v
ORGANIZATION_ASSIGNMENT
  |
  +-------------------------+
  |                         |
  v                         v
ORGANIZATION               ROLE
                            |
                            v
                       ROLE_PERMISSION
                            |
                            v
                       PERMISSION

SUBSCRIPTION
  |
  +----------------------+
  |                      |
  v                      v
SUBSCRIPTION_COVERAGE  PAYMENT_RECORD
  |
  v
ORGANIZATION

ORGANIZATION
  |
  v
MEMBERSHIP_TRANSFER
  |
  +----------------------+
  |                      |
  v                      v
SOURCE ORGANIZATION   TARGET ORGANIZATION
```

This diagram is conceptual. The final relational schema must define exact foreign keys, cardinalities, deletion rules and tenant-consistency constraints.

# 6. Proposed Logical Schema

The following sections define the principal fields. They are logical field definitions rather than final executable Prisma models.

Primary keys should use opaque identifiers. UUIDs are a suitable candidate, but the final choice should be consistent across the schema and API.

## 6.1 `Tenant`

Represents an isolation and governance boundary.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `name` | Tenant display name |
| `status` | Active, suspended or another explicitly defined state |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Requirements:

- Tenant status changes must be authorized and audited.
- Tenant suspension must not silently delete its records.
- Tenant identifiers must not be treated as authentication credentials.

## 6.2 `Organization`

Represents a church, branch, denomination or other supported organizational unit.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `tenant_id` | Owning tenant |
| `name` | Organization name |
| `organization_type` | Church, branch, denomination or approved type |
| `status` | Operational state |
| `timezone` | IANA timezone identifier |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Requirements:

- `tenant_id` must reference an existing tenant.
- The organization type must be constrained to supported values.
- The timezone must be validated against supported IANA identifiers.
- Organization deletion must not cascade blindly into historical membership or audit records.

## 6.3 `OrganizationRelationship`

Represents explicit relationships between organizations.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `parent_organization_id` | Parent or governing organization |
| `child_organization_id` | Related organization |
| `relationship_type` | Approved relationship classification |
| `status` | Active or inactive |
| `effective_from` | Start date |
| `effective_to` | Optional end date |
| `created_at` | Creation timestamp |

Requirements:

- Prevent self-referential relationships.
- Prevent cycles where the relationship type requires a tree.
- Validate that the relationship is permitted by the governance model.
- Do not infer unrestricted access from the relationship.
- Record significant relationship changes in the audit trail.

A simple parent-child hierarchy should not be forced to represent every possible organizational relationship. The final model must define which relationship types form a tree and which may form a general graph.

## 6.4 `UserAccount`

Represents the authentication account.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `status` | Account lifecycle status |
| `password_hash` | Password hash when password authentication is used |
| `email_verified_at` | Verification timestamp, if applicable |
| `last_authenticated_at` | Last successful authentication timestamp |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Authentication identifiers should be stored in a normalized, unique representation.

The final schema must prevent conflicting active account identifiers under the chosen email-verification policy.

Never store plaintext passwords, raw verification tokens or raw session secrets.

## 6.5 `Person`

Represents an individual independently of their login account.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `given_name` | Given name |
| `middle_name` | Optional middle name |
| `family_name` | Optional family name; do not use names as unique identifiers |
| `date_of_birth` | Optional, only if justified by an approved requirement |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Avoid requiring a date of birth unless the business process needs it.

Do not use a person's name as a unique identifier.

The schema must support a person who has a formal membership record without requiring that person to possess a platform login.

## 6.6 `AccountPersonLink`

Connects a login account to a person.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `user_account_id` | Account reference |
| `person_id` | Person reference |
| `relationship_type` | Defined account-person relationship |
| `created_at` | Creation timestamp |

The system must define whether an account may be linked to multiple people and whether a person may be linked to multiple accounts.

The recommended initial rule is one primary account-to-person association, with exceptional or household-related associations requiring an explicitly approved model.

Account-person linking must not be treated as proof of church membership.

## 6.7 `Membership`

Represents formal membership of a person in an organization.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `tenant_id` | Owning tenant |
| `organization_id` | Organization holding the membership |
| `person_id` | Person reference |
| `requested_by_account_id` | Account that initiated a self-service membership request, when applicable |
| `status` | Membership lifecycle status |
| `joined_at` | Optional effective membership date |
| `ended_at` | Optional end date |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Requirements:

- Membership must belong to the tenant that owns the organization.
- A person may have historical memberships in multiple organizations.
- Under the accepted policy, a person may have at most one active primary congregational membership at a time.
- Membership status transitions must follow the approved workflow.
- Self-service requests begin in `PENDING_VERIFICATION`; successful verification moves them to `PENDING_APPROVAL`; approval changes the status to `ACTIVE`, and rejection changes it to `REJECTED`.
- The request initiator is retained for self-service requests so the applicant can read only their own request and cannot decide it.
- Historical membership records must not be silently overwritten.
- Account deactivation must not automatically terminate membership.
- Membership approval must not automatically create an administrator assignment.

For the confirmed initial policy, any `ACTIVE` membership in the tenant counts,
regardless of organization. Approval must serialize checks for the same person
and reject while another active membership exists. Transfer completion must
preserve the invariant transactionally.

## 6.8 `MembershipHistory`

Records relevant membership state changes.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `membership_id` | Membership reference |
| `previous_status` | Previous state |
| `new_status` | Resulting state |
| `actor_account_id` | Authorized actor, if applicable |
| `reason_code` | Controlled reason classification |
| `occurred_at` | Event timestamp |
| `correlation_id` | Optional workflow correlation identifier |

History must be appended rather than silently rewritten.

Free-text reason fields must not become a place to store unnecessary sensitive pastoral information.

## 6.9 `MembershipTransfer`

Represents a transfer request between organizations in the same tenant.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `tenant_id` | Tenant responsible for the workflow |
| `membership_id` | Membership being transferred |
| `source_organization_id` | Current congregation |
| `target_organization_id` | Receiving congregation |
| `status` | Transfer workflow state |
| `initiated_by_account_id` | Initiating actor |
| `member_account_id` | Linked member account allowed to read their own transfer, when available |
| `member_authorization_confirmed_at` | Time the initiating member's authorization was confirmed |
| `initiated_at` | Initiation timestamp |
| `resolved_at` | Resolution timestamp |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Requirements:

- Source and target organizations must be valid and distinct.
- Source and target organizations must share a tenant.
- The member may initiate their own transfer; an assigned source Membership Secretary may initiate on their behalf only after recording the member's authorization.
- Source Membership Secretary release and receiving Membership Secretary acceptance are both required.
- Receiving reviewers see only the member's name and source membership status.
- Conflicting active transfers must be prevented.
- The source membership remains active until receiving acceptance. Completion transfers the source membership and activates the receiving membership atomically.
- The operation must be safe under retries and concurrent requests.

## 6.10 `TransferApproval`

Records approval decisions associated with a transfer.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `transfer_id` | Transfer reference |
| `organization_id` | Organization whose decision is recorded |
| `approver_account_id` | Approving or rejecting actor |
| `stage` | Source release or receiving acceptance |
| `decision` | Approved, rejected or another defined decision |
| `decided_at` | Decision timestamp |
| `reason_code` | Optional controlled reason code |

The schema and workflow must prevent unauthorized decisions, duplicate conflicting approvals and self-approval where the applicable policy requires separation of duties.

## 6.11 `Role`, `Permission` and `OrganizationAssignment`

### `Role`

Defines a named role and its scope.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `tenant_id` | Optional tenant scope for custom roles |
| `name` | Role name |
| `scope_type` | Platform or organization |
| `is_system_role` | Indicates a protected predefined role |
| `status` | Active or inactive |

### `Permission`

Defines a specific permitted action.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `code` | Stable permission identifier |
| `description` | Human-readable description |

Permission codes must be stable and unique.

Examples include:

- `member.read`
- `member.create`
- `member.update`
- `membership.approve`
- `transfer.review`
- `attendance.record`
- `event.manage`
- `announcement.publish`
- `subscription.manage`
- `audit.read`

The final permission catalogue belongs in CH-05.

### `RolePermission`

Connects roles to permissions.

| Field | Purpose |
|---|---|
| `role_id` | Role reference |
| `permission_id` | Permission reference |

Use a composite unique key or primary key on `(role_id, permission_id)`.

### `OrganizationAssignment`

Connects a user account to an organization and role.

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `tenant_id` | Tenant scope |
| `organization_id` | Organization scope |
| `user_account_id` | Assigned account |
| `role_id` | Assigned role |
| `status` | Assignment status |
| `effective_from` | Start time |
| `effective_to` | Optional end time |
| `created_at` | Creation timestamp |
| `updated_at` | Last update timestamp |

Requirements:

- Assignment scope must match the organization and tenant.
- The backend must verify that the assigning actor can grant the requested role.
- Assignment revocation must take effect promptly.
- Privilege changes must be audited.
- A role assignment must not automatically create or modify membership.
- A member must not be able to assign themselves administrative permissions.

# 7. Operational Entity Designs

## 7.1 Ministries

### `Ministry`

Represents a ministry or department within an organization.

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `name`
- `description`, if needed
- `status`
- `created_at`
- `updated_at`

### `MinistryAssignment`

Represents a person's participation or role in a ministry.

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `ministry_id`
- `person_id`
- `role_type`
- `status`
- `effective_from`
- `effective_to`

Ministry participation must not automatically establish formal church membership or grant system permissions.

## 7.2 Events

### `Event`

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `title`
- `description`, where needed
- `start_at`
- `end_at`
- `timezone`
- `status`
- `created_by_account_id`
- `created_at`
- `updated_at`

Validate that event timing is coherent.

Use timezone-aware timestamps for instants and a defined timezone for display and scheduling.

### `EventRegistration`

Use only if the approved MVP requires registration.

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `event_id`
- `person_id` or approved participant reference
- `status`
- `registered_at`

The model must prevent duplicate registrations where the business rules prohibit them.

## 7.3 Attendance

### `AttendanceSession`

Represents a specific attendance-taking occasion.

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `event_id`, optional where attendance is not linked to an event
- `title`
- `occurred_at`
- `status`
- `created_by_account_id`
- `created_at`

### `AttendanceRecord`

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `attendance_session_id`
- `person_id` or an approved visitor/participant reference
- `attendance_status`
- `recorded_by_account_id`
- `recorded_at`

Requirements:

- The participant must be valid for the organization and workflow.
- Duplicate records must be prevented according to the attendance policy.
- Attendance edits must be authorized.
- Bulk attendance operations must validate every record.
- Sensitive attendance information must not leak through exports or reports.

## 7.4 Communications and notifications

### `Announcement`

Principal fields:

- `id`
- `tenant_id`
- `organization_id`
- `title`
- `body`
- `status`
- `published_at`
- `created_by_account_id`
- `created_at`
- `updated_at`

The backend must enforce publishing permissions and organization scope.

### `Notification`

Principal fields:

- `id`
- `user_account_id`
- `tenant_id`, where required by the ownership model
- `organization_id`, where applicable
- `notification_type`
- `payload`
- `read_at`
- `created_at`
- `expires_at`, where applicable

Notification payloads should contain only the information needed to display the notification. Sensitive records should be fetched through authorized API calls rather than copied unnecessarily into notification payloads.

### `AnnouncementRecipient`

Use when recipient-level delivery tracking, acknowledgement or deduplication is required.

Principal fields:

- `id`
- `announcement_id`
- `recipient_account_id`
- `delivery_status`
- `created_at`
- `delivered_at`, where supported

The final design must distinguish an announcement being published from an email actually being delivered.

## 7.5 Subscription administration

### `SubscriptionPlan`

Principal fields:

- `id`
- `name`
- `status`
- `billing_interval`
- `price_amount`
- `currency`
- `trial_duration`
- `created_at`
- `updated_at`

Pricing and limits must remain configurable.

Currency must be represented using exact numeric semantics. Do not use floating-point arithmetic for money.

### `Subscription`

Principal fields:

- `id`
- `payer_organization_id`, where applicable
- `plan_id`
- `status`
- `trial_started_at`
- `trial_ends_at`
- `current_period_started_at`
- `current_period_ends_at`
- `grace_period_ends_at`
- `created_at`
- `updated_at`

The final model must distinguish the payer from the organizations covered by the subscription.

### `SubscriptionCoverage`

Principal fields:

- `id`
- `subscription_id`
- `organization_id`
- `effective_from`
- `effective_to`
- `status`

Coverage does not grant the payer access to covered organizations' member records.

### `SubscriptionEntitlement`

Represents the features or limits available under a subscription.

Principal fields:

- `id`
- `subscription_id` or approved plan-entitlement reference
- `entitlement_code`
- `limit_value`, where applicable
- `effective_from`
- `effective_to`

The final schema must define whether entitlements are snapshotted at subscription activation or evaluated against versioned plan definitions. Historical subscriptions must not change unexpectedly when a plan is edited.

### `PaymentRecord`

Principal fields:

- `id`
- `subscription_id`
- `amount`
- `currency`
- `payment_reference`
- `payment_method_type`
- `status`
- `reported_at`
- `verified_at`
- `created_at`

Do not store raw payment-card credentials.

### `PaymentVerification`

Principal fields:

- `id`
- `payment_record_id`
- `reviewer_account_id`
- `decision`
- `decided_at`
- `reason_code`

Payment verification must be authorized and auditable.

Where the policy requires separation of duties, the person who records a payment must not be allowed to approve that same payment.

## 7.6 Audit events

### `AuditEvent`

Principal fields:

- `id`
- `tenant_id`, where applicable
- `organization_id`, where applicable
- `actor_account_id`, where applicable
- `event_type`
- `target_type`
- `target_id`
- `occurred_at`
- `correlation_id`
- `metadata`, restricted to approved non-secret fields

Audit events should record who did what, to which target, within what scope and when.

Do not store passwords, tokens, unnecessary personal information or unrestricted copies of changed records.

The implementation must define a reliable mechanism for recording audit events alongside consequential business transactions.

Audit records must be protected against modification by ordinary application operations.

The authentication slice records registration completion, successful and failed sign-in, successful sign-out, completed password recovery, and completed or password-rejected email changes. Account changes and their successful audit events are written in the same PostgreSQL transaction. Authentication events carry optional tenant and organization scope fields, but never include submitted email addresses, passwords, session tokens, or network addresses. The runtime application role can append and inspect audit records but cannot update, delete, or truncate them; no user-facing audit-read endpoint is exposed yet.

## 7.7 File objects

### `FileObject`

Principal fields:

- `id`
- `tenant_id`
- `organization_id`, where applicable
- `storage_key`
- `original_filename`, if required
- `content_type`
- `size_bytes`
- `checksum`, where appropriate
- `scan_status`
- `uploaded_by_account_id`
- `created_at`
- `retention_until`, where applicable

The actual file should reside in approved private storage rather than being placed directly in a publicly accessible web directory.

The database must not treat an uploaded filename as proof of content type or safety.

# 8. Tenant Isolation and Referential Integrity

Tenant isolation must be designed into the schema rather than added after the application is built.

## 8.1 Tenant-consistency constraints

For tenant-owned records, the database must prevent a record from referencing an organization belonging to a different tenant.

One approach is to use composite foreign keys.

For example, an organization can expose a unique key over `(id, tenant_id)`. A membership can then reference the organization through the matching pair.

Conceptually:

```text
Organization:
    PRIMARY KEY (id)
    UNIQUE (id, tenant_id)

Membership:
    tenant_id
    organization_id

    FOREIGN KEY (organization_id, tenant_id)
        REFERENCES Organization (id, tenant_id)
```

The exact SQL and Prisma representation must be verified during implementation.

Do not assume that a normal foreign key on `organization_id` alone enforces tenant consistency.

## 8.2 Cross-tenant references

Some workflows legitimately cross tenant boundaries, especially membership transfers and duplicate review.

These require explicitly designed relationships rather than weakening the tenant model.

For example, a transfer may reference:

- A source organization in tenant A.
- A target organization in tenant B.
- A controlled transfer workflow.
- Explicit authorization and limited disclosure.

The transfer workflow must not give either tenant unrestricted access to the other's records.

## 8.3 Database row-level security

PostgreSQL RLS should be applied to suitable tenant-owned tables.

Requirements:

1. Define explicit policies for permitted operations.
2. Use database roles that cannot bypass intended policies.
3. Establish tenant context safely for each transaction.
4. Prevent tenant context from leaking through pooled connections.
5. Fail closed when context is missing or invalid.
6. Test inserts, reads, updates and deletes across tenant boundaries.
7. Explicitly design privileged background and administrative operations.
8. Review compatibility with Prisma's transaction and connection-management behavior.

RLS is defense in depth. Backend authorization and scoped data access remain mandatory.

Purpose-scoped policies: some reads need a narrower path than the general
tenant/organization policies. They are enabled by an explicit transaction-local
purpose setting and must not reference a table whose own policies reference
back (PostgreSQL rejects such policy recursion). Example:
`memberships_linked_person_listing` lets an account list its linked person's
memberships across the tenant's organizations only when `app.member_self_listing`
is set and `app.linked_person_id` names the person the application read from the
caller's own `account_person_links` row.

Authority checks inside policies: when a policy must ask "is the caller an
administrator here?" about the same table it protects, it calls a no-argument
`SECURITY DEFINER` function (`app_current_account_administers_organization()`)
owned by the migration role. The function answers only for the account, tenant
and organization already set for the transaction, sets a flag that enables a
read policy for the migration role around its single query, and clears it
before returning or re-raising. A function `SET` clause cannot be used because
PostgreSQL 15+ reserves custom-placeholder `SET` clauses to superusers.

Organization assignments (migration `20261130140000_assignment_administration`):

- The runtime role may read its own assignments; an active, MFA-enrolled
  Organization Administrator may read all assignments of the selected
  organization.
- The runtime role may insert assignments only as such an administrator, only
  for the selected tenant/organization, never for itself, and for
  Organization Administrator or Pastor roles only when the target has MFA.
- The runtime role may update only `revoked_at` (column grant), only from
  active to revoked, never on its own assignment, and may not delete.
- A partial unique index allows one active assignment per account and
  organization (DEC-085) while keeping revoked rows as history.
- A trigger, serialized per organization with a transaction-scoped advisory
  lock, rejects an application revocation that would leave no active
  Organization Administrator, including two administrators revoking each other
  concurrently. Operator tooling (the migration role) is exempt as a
  break-glass path.

Member records (migrations `20261130160000_member_records` and
`20261130161000_membership_history_correction_check`; DEC-087–DEC-090):

- An assigned Membership Secretary, with the `app.member_record_action`
  purpose flag set, may insert people and `PENDING_APPROVAL` memberships that
  record `created_by_account_id` (checked by the no-argument definer function
  `app_current_account_is_membership_secretary()`). New people are inserted
  without `RETURNING` (client-generated id), because no `people` read policy
  matches a person who has no membership yet; read access is not widened for it.
- Corrections are limited by column grants to names, membership number, joined
  and ended dates and status; person, organization, creator and requester
  cannot be changed. Transferred and rejected memberships are closed to edits.
- A trigger enforces the CH-06 §7.1 transition table for the application role
  (`TERMINATED` and `REJECTED` have no outgoing transitions) and stops the
  requester or creator of a pending membership from deciding it. Row locks
  serialize concurrent changes, so a change based on a stale state fails.
  Operator tooling is exempt as a break-glass path.
- Membership numbers are unique per organization ignoring case and surrounding
  whitespace (expression index; not expressible in Prisma).
- `membership_history` is append-only for the application (SELECT and INSERT
  only), readable within the selected organization, written only by a
  secretary as themselves; lifecycle status changes and corrections require a
  3–500 character reason, and a correction must record a non-empty object of
  changes. Workflow decisions out of the pending states (verify, approve,
  reject) are recorded without a reason (migration
  `20261130170000_membership_history_workflow_decisions`); they are also
  audited. Self-service request submission is recorded in the audit trail, not
  in membership history.

Attendance (migration `20261130190000_attendance`; DEC-091–DEC-094):

- `attendance_sessions` holds a named gathering at an instant with its
  headcount total and visitor count (counts ≥ 0, visitors ≤ total). The same
  gathering name (case-insensitive) cannot be recorded twice at the same time
  in an organization.
- `attendance_records` holds which members attended, one row per member per
  session; the composite foreign key keeps the member in the session's
  organization, and only `ACTIVE` or `INACTIVE` members may be marked.
- `attendance_history` is append-only: corrections need a reason and a
  non-empty object of changes; member changes store counts only (`added`,
  `removed`, removals need a reason), never member identities.
- `app_current_organization_role()` (definer, no arguments) returns the
  caller's role in the transaction's organization, counting Administrator and
  Pastor roles only with MFA. Totals and history are readable by
  Administrators, Pastors, Secretaries and Auditors; records only by Pastors
  and Secretaries. Sessions are recorded and corrected by Administrators,
  Pastors and Secretaries; members are marked and unmarked by Pastors and
  Secretaries only. Writes need the `app.attendance_action` purpose flag.
- Triggers keep `headcount_total ≥ visitor_count + members marked`, counting
  through a definer function so that rows hidden from the caller (an
  Administrator cannot see records) are still counted. Changes to one session
  are serialized with a transaction-scoped advisory lock.

Ministries (migration `20261201120000_ministries`; DEC-102–DEC-104):

- `ministries` belong to one organization; one current ministry per name
  (case-insensitive, partial unique index on non-archived rows). Ministries are
  archived (`archived_at`, `archived_by_account_id`), never deleted, and an
  archived ministry cannot be edited or given leaders or participants.
- `ministry_leaders` name accounts that hold a current assignment in the
  organization (checked on insert); `ministry_participants` hold active or
  inactive memberships of the same organization (composite foreign key and an
  insert check). Both are ended with `removed_at`, never deleted; one current
  row per ministry and account or membership (partial unique indexes). A
  participant row records how it ended: `REMOVED` by a named person, or
  `MEMBERSHIP_ENDED`.
- Ministries are readable by Administrators, Pastors, Secretaries and Auditors,
  and otherwise only by the ministry's own leaders and current participants.
  Leaders are readable by the same four roles and co-leaders. Participant rows
  are readable only by Pastors, Secretaries, the ministry's own leaders and the
  participant themself (through their account-person link);
  `ministry_participant_count()` gives Administrators, Auditors and the other
  readers the count without names (DEC-103).
- Administrators and Pastors create, rename and archive ministries and name or
  remove leaders; Pastors, Secretaries and the ministry's own leaders add and
  remove participants (DEC-104). Every write needs the `app.ministry_action`
  purpose flag and records the caller as the actor; column grants limit
  updates to names, descriptions, archiving and removal fields.
- Leadership lapses when the leader's organization assignment is revoked
  (`app_current_account_leads_ministry()` requires a current assignment).
- When a membership leaves `ACTIVE`/`INACTIVE`, a definer trigger ends its
  current participations as `MEMBERSHIP_ENDED`. A per-membership advisory lock,
  taken by that trigger and by the participant insert check, keeps a status
  change and a new participation from interleaving.

Events (migration `20261201130000_events`; DEC-108–DEC-111):

- `events` hold a title, optional description and venue, and start and end
  instants (end after start, at most 31 days later; displayed in the
  organization's time zone). Each event is church-wide or for one ministry of
  the same organization (composite foreign key; a ministry event names its
  ministry and a church-wide event names none). New events cannot target an
  archived ministry.
- Status moves Draft → Published → Cancelled. A trigger sets
  `published_at`/`published_by_account_id` and `cancelled_at`/
  `cancelled_by_account_id` from the transaction's account, so callers cannot
  supply or rewrite them; a published event cannot return to draft; a
  cancellation needs a 3–500 character reason and is final; a cancelled event
  keeps its publication facts. Events are never deleted.
- Reads: Administrators, Pastors, Secretaries, Communications Officers and
  Auditors see every event; a ministry's own leaders see all of that
  ministry's events; anyone who belongs to the organization (a current
  assignment, or a person link with a current membership, checked by
  `app_current_account_belongs_to_organization()`) sees events that were
  published church-wide, and current participants see events that were
  published for their ministry. Drafts never reach members; an event cancelled
  after publication stays visible as cancelled.
- Writes: Administrators and Pastors for every event, a ministry's own leaders
  for that ministry's events only (checked on both the old and the new row,
  so an event cannot be taken over or moved out of the ministry), behind the
  `app.event_action` purpose flag; inserts are drafts created by the caller.

Organization management (migration `20261201140000_organization_management`;
DEC-112–DEC-115):

- The application role reads tenants and organizations of its tenant but can
  no longer insert, update or delete them (an earlier `FOR ALL` policy and
  table grant allowed it). Tenants and organizations are created, activated,
  suspended and closed only by operator tooling or `app_create_organization_unit()`.
- Profile: `contact_email`, `contact_phone`, `address` (format checks), with
  `name` and `timezone`. Only these columns are granted for update, only on
  the selected organization, only by its MFA-enrolled Organization
  Administrator with the `app.organization_action` flag. A trigger accepts only
  time zones PostgreSQL knows and keeps `updated_at` current.
- `organization_relationships` record a parent church and a child unit
  (`OPERATES_BRANCH`, `CONTAINS_CONGREGATION`) with creator and an optional
  end; a unit has at most one current parent. Rows are readable from either
  side by anyone who belongs there and grant no other access (DEC-114).
- `app_create_organization_unit(name, type, time zone)` (definer) lets an
  MFA-enrolled Administrator of the selected, active church create a branch or
  congregation in the same tenant, with its relationship and the caller as its
  first Organization Administrator, in one transaction; names are unique
  (case-insensitive) within the tenant, serialized per tenant.

Communications (migration `20261201150000_communications`; DEC-116–DEC-119):

- `announcements` (church, one ministry, or staff) follow the events model:
  organization-wide readers and the ministry's leaders see every one; the
  audience sees published ones only (`app_current_account_is_staff()` for the
  staff audience). Administrators, Pastors and Communications Officers write
  to any audience, a ministry's leaders to their ministry, behind
  `app.announcement_action`. A trigger sets publication and withdrawal facts,
  freezes content and the email choice once published (it has been
  delivered), refuses unpublishing and makes withdrawal (3–500 character
  reason) final. No deletes.
- `notifications` are read and marked read (only `read_at`) by their
  recipient, with no organization context, across organizations. The API
  creates them in the cause's organization with `app.notification_action`,
  only for an account connected to it
  (`app_account_connected_to_organization()`: any assignment, current or past,
  or a linked membership). `(recipient, dedupe_key)` is unique, so a retried
  cause adds nothing. Links must stay under `/app`.
- `email_preferences` are each account's own (announcement and event emails).
- `email_outbox` holds one message per recipient with a unique idempotency
  key. The application may only insert pending messages (same connection rule)
  and cannot read the queue. `email_outbox_claim(limit)` (definer) marks
  opted-out messages `SKIPPED`, gives up on messages with five attempts, then
  locks due messages with `FOR UPDATE SKIP LOCKED`, counts the attempt and
  pushes the next try back exponentially (5, 10, 20, 40 minutes), returning
  only verified, active recipients' addresses. `email_outbox_complete(id,
  sent, error)` records `SENT`, or the bounded error and `FAILED` after the
  fifth attempt.

Duplicate review (migrations `20261201170000_membership_merged_status` and
`20261201171000_duplicate_review`; DEC-120–DEC-123):

- Membership status `MERGED` (final, like `TRANSFERRED`; merged records are
  closed to corrections) and history event `MERGED` on the record kept.
- `app_person_names_match()` compares given, middle and family names through
  `app_name_key()` (lower case, common accents removed, spaces, hyphens,
  apostrophes and full stops collapsed): given and family equal in either
  order, middle names missing, equal or an initial of each other.
- `duplicate_reviews` pairs two current memberships (pending, active or
  inactive) of different people in one organization unit, stored in id order,
  with status `OPEN`, `MERGE_PROPOSED`, `MERGED`, `NOT_DUPLICATE` or
  `CLOSED` and a check that each status carries exactly its facts. One live
  review per pair: `NOT_DUPLICATE` blocks re-flagging for good, `CLOSED` does
  not. Secretaries, Administrators and Auditors of the unit read them; the
  application cannot write them.
- Definer functions, each requiring the organization context and (except
  flagging a member's own request) a Membership Secretary of the unit:
  `app_duplicate_flag(membership, ENTRY|REQUEST)`, `app_duplicate_scan()`,
  `app_duplicate_matches(given, middle, family)` (the warning before adding),
  `app_duplicate_not_same(review, reason)`,
  `app_duplicate_propose_merge(review, keep, reason)`,
  `app_duplicate_decline_merge(review)` and `app_duplicate_merge(review)`.
  Flagging is serialized per unit. They act through the `app.duplicate_action`
  flag, set only for the call and cleared on every exit.
- A merge needs a Secretary other than the proposer, locks both memberships
  and checks again that both are current, that neither has an open transfer,
  that the two people do not both have sign-in accounts, that a pending
  record is not kept over an approved one, and that no sign-in link would
  leave a person with a current membership in another unit. It then moves
  attendance marks (not for gatherings where the kept record was marked) and
  current places in current ministries (when the kept record is active or
  inactive), sets the other membership to `MERGED` (its remaining places end
  through the existing trigger), moves its membership number if the kept
  record has none and its account link, writes history on both records and
  returns what moved.
- A membership leaving the current statuses any other way closes its open or
  proposed reviews (trigger).
- `app_duplicate_review_facts(review)` (migration
  `20261201172000_duplicate_review_facts`) gives a reviewer of the unit, for
  each record: whether the person has a sign-in account, whether a transfer
  is open, why it could not be kept, and (Secretaries only) how many
  attendance marks and current ministry places it has.

# 9. Uniqueness, Indexing and Performance

## 9.1 Uniqueness rules

The final schema must explicitly define:

- Unique normalized email identifiers where required.
- Unique permission codes.
- Unique role-permission pairs.
- Unique organization assignments where duplicate active assignments are prohibited.
- Valid organization relationship constraints.
- Membership uniqueness rules.
- Transfer idempotency or duplicate-request controls.
- Attendance uniqueness rules.
- Payment-reference uniqueness where supported and appropriate.

The meaning of uniqueness must be defined at the correct scope.

For example, organization names should not necessarily be globally unique. Two unrelated churches may legitimately share a name.

## 9.2 Indexing

Index fields frequently used in:

- Tenant and organization filters.
- Membership searches.
- Membership status filtering.
- Transfer status and workflow queues.
- Event date queries.
- Attendance-session queries.
- Role and assignment checks.
- Subscription status and expiry checks.
- Audit chronology.
- Notification retrieval.
- Background-job processing.

Prefer composite indexes that match actual query patterns.

Do not create indexes indiscriminately. Validate important indexes with representative queries and PostgreSQL query plans.

## 9.3 Search and duplicate detection

Search functionality must respect the user's authorized scope.

Duplicate detection may use several identity signals, but it must not automatically merge records solely because of similarity.

Cross-tenant duplicate review must reveal only the minimum information necessary for authorized human review.

# 10. Transaction and Concurrency Requirements

Certain workflows require atomic or carefully coordinated operations.

## 10.1 Membership transfer

A successful transfer must not leave two conflicting active primary memberships.

The implementation must:

- Validate the current membership state.
- Validate the transfer state.
- Enforce receiving-church acceptance.
- Apply any required additional approvals.
- Update the membership and history consistently.
- Record the audit event reliably.
- Prevent duplicate execution.
- Handle concurrent transfers safely.

Where the source and target belong to different tenants, the workflow requires explicit coordination between the relevant data boundaries.

## 10.2 Payment verification

Payment verification and subscription-state changes must be coordinated.

A repeated verification request must not activate a subscription multiple times or produce duplicate entitlement changes.

## 10.3 Role changes

Role assignment and revocation must be consistent with authorization checks.

Permission caches, if introduced, must not preserve revoked privileges beyond the approved invalidation window.

## 10.4 Retry safety

Operations that may be retried must use suitable idempotency controls.

A client timeout must not cause duplicate membership transfers, duplicate payment processing or repeated consequential actions.

# 11. Deletion and Retention Strategy

The database must distinguish:

- Operational deactivation.
- Membership termination.
- Organization separation.
- Subscription cancellation.
- Data correction.
- Authorized deletion.
- Retention required by applicable law or legitimate operational requirements.

Do not apply cascading deletion indiscriminately.

For example:

- Deleting or disabling a user account must not automatically delete a person's membership history.
- Cancelling a subscription must not automatically delete organizational records.
- Removing an organization relationship must not erase historical events.
- Deleting a person must account for related records and applicable retention obligations.

Use explicit lifecycle workflows.

Soft deletion may be appropriate for certain entities, but it is not a substitute for a real retention and deletion policy. It can also leave sensitive information retained longer than necessary.

Retention periods must be established through verified legal requirements and documented operational needs.

# 12. Migrations and Schema Evolution

All schema changes must be version-controlled.

The migration process must include:

1. Schema change proposal.
2. Review of constraints and tenant implications.
3. Migration generation.
4. Inspection of generated SQL.
5. Testing against representative data.
6. Backup before high-risk production changes.
7. Controlled deployment.
8. Post-migration verification.
9. Rollback or forward-recovery procedures.

For high-risk changes, use expand-and-contract migrations where appropriate:

- Introduce the compatible schema.
- Deploy compatible application code.
- Migrate existing data.
- Verify the new representation.
- Remove obsolete structures only after confirming they are no longer needed.

Never assume that a migration can be reversed safely merely because the migration tool supports a rollback command.

# 13. Database Security Requirements

The production database must have:

- Private network exposure.
- Strong authentication.
- Least-privilege application credentials.
- Separate administrative credentials.
- Protected connection secrets.
- Encrypted connections where applicable.
- Controlled migrations.
- Monitored backup jobs.
- Encrypted backups and protected restoration credentials.
- Restricted access to audit records.
- Documented restoration procedures.

The application must not run using a database superuser or a role that unnecessarily bypasses security policies.

Development and automated tests must use synthetic data rather than copied production membership records.

Database backups, replicas, monitoring and support systems must be assessed for applicable data-residency requirements before real church data is introduced.

## 13.1 Account and authentication tables (review, 2026-12-01)

Ten tables have no row-level security: `user_accounts`, `user_sessions`,
`email_verification_challenges`, `password_recovery_challenges`,
`email_change_challenges`, `mfa_credentials`, `mfa_recovery_codes`,
`mfa_login_challenges`, `auth_rate_limit_buckets` and `audit_events`. Every
tenant-scoped table has forced RLS.

**Why the account tables are not tenant-scoped.** An account belongs to a
person, not a tenant: one account can hold assignments in several tenants, and
sign-in, registration, verification and recovery happen before any tenant or
organization context exists (the account is found by email or token digest).
A tenant policy cannot apply to them. Account-scoped RLS (`id =
app.user_account_id`) would need every pre-authentication lookup moved into
`SECURITY DEFINER` functions; that is a large change with its own risks and is
not justified while the controls below hold.

**Controls in place.**

- Secrets are never stored in usable form: passwords are Argon2id hashes,
  session and link tokens are SHA-256 digests, recovery codes are digests, and
  TOTP secrets are AES-256-GCM encrypted with a key outside the database.
- All access is through the API's authentication services; no tenant-facing
  endpoint reads these tables directly, and responses never include hashes,
  digests or secrets.
- Least privilege (migration `20261201110000_least_privilege_accounts_audit`):
  the runtime role cannot `DELETE` accounts or sessions (sessions end by
  `revoked_at`); the audit log is append-only for the application (`INSERT`
  only, no `SELECT`, `UPDATE` or `DELETE`), so a defect elsewhere cannot list
  another tenant's audit events. A PostgreSQL test asserts these privileges.

**Remaining risk and follow-up.** The runtime role can still read account and
credential rows for any account, so a SQL-injection or query-construction
defect in the API could expose hashes or digests (not usable secrets). Prisma's
parameterised queries and the tagged-template raw queries used throughout keep
this risk low. Before an activity-history (audit) screen is built, add a
tenant-scoped RLS read policy to `audit_events` and only then grant `SELECT`.
Revisit account-scoped RLS if a feature ever needs to read account data
outside the authentication services.

# 14. Implementation Order

The database should be implemented incrementally in the following order.

### Phase 1 — Foundation

- Tenant.
- Organization.
- Organization relationships.
- User account.
- Person.
- Account-person linking.
- Email verification and session support.
- Role.
- Permission.
- Role-permission relationship.
- Organization assignment.

### Phase 2 — Membership

- Membership.
- Membership history.
- Membership transfer.
- Transfer approvals.
- Duplicate review.
- Tenant isolation tests for all membership workflows.

### Phase 3 — Church operations

- Ministries.
- Ministry assignments.
- Events.
- Event registration, if required.
- Attendance sessions.
- Attendance records.
- Announcements.
- Notifications and preferences.

### Phase 4 — Subscription administration

- Subscription plans.
- Subscriptions.
- Subscription coverage.
- Entitlements.
- Payment records.
- Payment verification.
- Subscription event history.

### Phase 5 — Operational controls

- Audit events.
- File metadata.
- Export jobs.
- Support cases.
- Data requests.
- Background-job tracking where justified.

This sequence is a dependency-based implementation proposal, not a requirement to build all tables before testing the first vertical feature.

# 15. Outstanding Database Decisions

The following matters must be resolved before the corresponding functionality is implemented.

| ID | Decision | Required outcome |
|---|---|---|
| DB-01 | Primary-key format | Select a consistent identifier strategy |
| DB-02 | Tenant-consistency constraints | Confirm composite-key and foreign-key strategy |
| DB-03 | PostgreSQL RLS implementation | Verify policies, database roles, pooling and Prisma compatibility |
| DB-04 | Cross-tenant transfer persistence | Define workflow ownership and explicit cross-tenant references |
| DB-05 | Account-person relationship | Finalize cardinality and exceptional cases |
| DB-06 | Active primary membership | Define the precise invariant and enforcement mechanism |
| DB-07 | Role customization | Define system-role protection and custom-role ownership |
| DB-08 | Subscription entitlement versioning | Define plan changes and historical subscription behavior |
| DB-09 | Audit-event consistency | Select transactional capture or outbox strategy for relevant operations (events are written in the same transaction as the change; the audit log is append-only for the application, section 13.1) |
| DB-10 | File storage | Verify private storage, scanning, retention and residency |
| DB-11 | Data retention | Verify category-specific requirements |
| DB-12 | Migration tooling | Confirm Prisma version, schema location and deployment process |

These decisions must be recorded before their dependent features enter implementation. They need not all block work on unrelated features.

# 16. Acceptance Criteria

The logical database design is ready for implementation when:

- Every core entity has a defined purpose and ownership boundary.
- Primary keys, foreign keys and cardinalities are specified.
- Tenant-owned relationships cannot silently cross tenant boundaries.
- Cross-tenant workflows are explicitly modeled.
- Membership and transfer invariants are enforceable.
- Account identity is separate from membership and permissions.
- Subscription coverage is separate from authorization.
- Sensitive records have defined access and retention rules.
- Critical operations have transaction and retry requirements.
- RLS behavior has a testable implementation strategy.
- Database migrations and recovery procedures are documented.
- The schema aligns with the API, frontend and authorization specifications.

---

**End of CH-04 — Church ERP Logical Database Design v1.0**