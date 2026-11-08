# CHURCH ERP
## CH-12 — Prioritized Implementation Backlog

**Document ID:** CH-12  
**Version:** 1.0  
**Status:** Proposed implementation baseline  
**Product:** Multi-tenant Church ERP SaaS  
**Initial market:** Zambia  
**Architecture:** Next.js + TypeScript, NestJS + TypeScript, PostgreSQL, Prisma  
**Delivery strategy:** Modular monolith, web-first responsive PWA, future React Native application

---

# 1. Purpose

This document converts the agreed product requirements, technical architecture, database design, authorization model, workflows, frontend specifications, commercial model, security requirements, and release plan into an actionable implementation backlog.

The backlog is intended to:

1. Establish the correct implementation sequence.
2. Identify dependencies between features.
3. Prevent premature implementation of features whose requirements remain unresolved.
4. Define measurable acceptance criteria.
5. Make tenant isolation, security, auditability, and data protection foundational rather than retrospective additions.
6. Separate MVP requirements from deferred capabilities.
7. Provide a basis for estimating development effort, tracking progress, and deciding when the product is ready for a controlled pilot.

This document is an implementation plan, not evidence that the listed work has been completed.

# 2. Backlog Management Principles

## 2.1 Priority definitions

| Priority | Meaning | Implementation rule |
|---|---|---|
| P0 — Foundation | Required before dependent application features can be safely implemented | Must be completed or explicitly gated before dependent work |
| P1 — MVP Critical | Required for a functional, secure MVP | Must be delivered before pilot unless a formally approved scope change applies |
| P2 — MVP Supporting | Necessary for usability, operations, or a reliable pilot | Schedule before pilot where applicable |
| P3 — Post-MVP | Valuable but not required for the initial release | Do not allow it to delay MVP |
| P4 — Research | Requires validation, discovery, or a separate decision | Do not commit to implementation until the decision is resolved |

## 2.2 Definition of Ready

A backlog item is **Ready** when:

- Its intended user and business outcome are clear.
- Its acceptance criteria are testable.
- Its dependencies are identified.
- Required authorization and tenant boundaries are understood.
- Data requirements and important state transitions are defined.
- Security and privacy implications have been assessed.
- Relevant design decisions are approved or explicitly marked as provisional.
- The work can be implemented without inventing significant business rules.

An item is **Blocked** when an unresolved decision could materially affect its data model, security, workflows, or implementation cost.

## 2.3 Definition of Done

A backlog item is complete only when all applicable conditions are met:

- Implementation satisfies its acceptance criteria.
- Code is reviewed.
- Type checking, linting, and relevant automated tests pass.
- API and database changes are documented.
- Authorization is enforced by the backend.
- Tenant isolation is tested where applicable.
- Sensitive actions produce appropriate audit events.
- Errors are handled safely.
- No secrets or sensitive personal information are unnecessarily logged.
- Accessibility and responsive behavior are verified for user-facing features.
- Relevant operational documentation is updated.
- Required security checks pass.
- Changes are merged into the designated integration branch.

A feature that works in a developer's local environment but lacks required authorization, isolation, testing, or operational controls is not considered complete.

# 3. Delivery Strategy

Implementation will follow this sequence:

1. **Phase 0 — Decision closure and engineering readiness**
2. **Phase 1 — Repository, development environment and delivery pipeline**
3. **Phase 2 — Database foundation and tenant isolation**
4. **Phase 3 — Identity, authentication and authorization**
5. **Phase 4 — Organization setup and administrative workflows**
6. **Phase 5 — Membership and transfer management**
7. **Phase 6 — Attendance, events and ministries**
8. **Phase 7 — Communications and member engagement**
9. **Phase 8 — Subscription administration and platform operations**
10. **Phase 9 — Reporting, exports and usability completion**
11. **Phase 10 — Security validation, pilot and release**

These phases are a dependency-oriented sequence, not a commitment that each phase must be completed before any work in the next phase begins. Independent work may overlap after its prerequisites are satisfied.

Tenant isolation, authentication, authorization, data protection, and automated testing are cross-cutting requirements throughout every phase.

# 4. Phase 0 — Decision Closure and Engineering Readiness

**Priority:** P0  
**Objective:** Resolve decisions that would otherwise create architectural rework or security gaps.

## Epic 0.1 — Establish the implementation baseline

### Tasks

- [ ] Confirm the twelve design documents are mutually consistent.
- [ ] Reconcile the permission catalogue with the role matrix and business workflows.
- [ ] Confirm the organization, tenant, congregation, account, person, and membership relationships.
- [ ] Confirm the rule governing one primary active congregation membership.
- [ ] Resolve membership-transfer approval and escalation policies.
- [ ] Confirm the initial subscription restrictions and grace-period behavior.
- [ ] Review the proposed authentication and session policies.
- [ ] Confirm data residency requirements with qualified Zambian legal or regulatory guidance.
- [ ] Establish the initial production-data and pilot-data handling rules.
- [ ] Record outstanding decisions in a decision register.

### Acceptance criteria

- All P0 architectural and security decisions have named owners and documented outcomes.
- No unresolved decision silently becomes an assumed business rule.
- Every unresolved decision has an impact assessment and a target resolution point.
- The team can identify which backlog items are Ready and which are Blocked.

## Epic 0.2 — Define engineering standards

### Tasks

- [ ] Select the package manager and commit its lockfile.
- [ ] Define TypeScript strictness and code conventions.
- [ ] Establish branch protection and pull-request review rules.
- [ ] Define API versioning and error-response conventions.
- [ ] Define database migration and rollback procedures.
- [ ] Define logging, audit-event, and correlation-ID standards.
- [ ] Define secret management and environment separation.
- [ ] Establish dependency and vulnerability review procedures.

### Acceptance criteria

- A new developer can follow documented instructions to set up the repository.
- The engineering conventions are version controlled.
- Pull requests cannot bypass required automated checks without an explicitly authorized exception.
- Security-sensitive exceptions are documented, time limited, and reviewed.

**Dependency:** None. This phase must precede substantial production-oriented implementation.

# 5. Phase 1 — Repository and Engineering Foundation

**Priority:** P0

## Epic 1.1 — Create the monorepo

### Tasks

- [ ] Create `apps/web` for Next.js.
- [ ] Create `apps/api` for NestJS.
- [ ] Create shared packages for contracts, configuration, and common utilities where justified.
- [ ] Add `prisma/` for schema and migrations.
- [ ] Add `docs/` for architecture, API, operational procedures, and decisions.
- [ ] Add `scripts/` for repeatable development and operational tasks.
- [ ] Add `infrastructure/` for version-controlled deployment configuration.
- [ ] Configure environment-specific scripts.
- [ ] Configure local development dependencies.

### Acceptance criteria

- The web application and API run independently from documented commands.
- Shared code does not create circular dependencies.
- Secrets and environment-specific credentials are excluded from version control.
- The committed lockfile reproduces the intended dependency installation.
- Production builds do not depend on undocumented local files.

## Epic 1.2 — Establish code quality and CI

### Tasks

- [ ] Configure formatting and linting.
- [ ] Configure TypeScript checks.
- [ ] Configure automated unit-test execution.
- [ ] Add build validation for web and API applications.
- [ ] Add dependency vulnerability scanning.
- [ ] Add secret scanning.
- [ ] Establish pull-request checks.
- [ ] Define test-data generation and database reset procedures.

### Acceptance criteria

- Pull requests run the required checks automatically.
- Failed mandatory checks prevent normal merging.
- Test fixtures contain synthetic data rather than real church member information.
- Developers can reproduce CI failures locally.

## Epic 1.3 — Establish observability foundations

### Tasks

- [ ] Introduce structured application logging.
- [ ] Generate and propagate correlation IDs.
- [ ] Implement health and readiness endpoints.
- [ ] Define safe error responses.
- [ ] Separate operational diagnostics from business audit records.
- [ ] Establish baseline application metrics.

### Acceptance criteria

- Operators can distinguish application failures from dependency failures.
- Logs do not expose passwords, access tokens, session identifiers, verification tokens, or unnecessary sensitive personal data.
- Health endpoints reveal no secrets or unnecessary infrastructure details.
- Errors returned to users do not expose stack traces or internal database information.

**Dependencies:** Phase 0.

# 6. Phase 2 — Database Foundation and Tenant Isolation

**Priority:** P0  
**Objective:** Establish a reliable data model and prove that one church cannot access another church's protected information.

## Epic 2.1 — Implement the foundational data model

### Initial entities

- [ ] Platform account.
- [ ] Person profile.
- [ ] Tenant or governance boundary.
- [ ] Organization and congregation.
- [ ] Organization hierarchy and relationships.
- [ ] Organization assignment.
- [ ] Role and permission definitions.
- [ ] Membership.
- [ ] Audit event.
- [ ] Subscription and subscription coverage.
- [ ] Notification and background-job records where required.

The exact tables and relationships must follow CH-04. These are logical entities, not a final physical schema.

### Acceptance criteria

- Database relationships enforce valid references.
- Tenant-owned records have an explicit tenant-scoping strategy.
- Cross-tenant relationships are rejected unless an approved workflow expressly permits them.
- Appropriate uniqueness and check constraints are implemented.
- Time, date, and money representations follow the agreed conventions.
- Migrations are version controlled and reproducible.

## Epic 2.2 — Implement tenant context and database protections

### Tasks

- [ ] Define the authoritative method for determining the active tenant.
- [ ] Establish tenant context for each authorized request and transaction.
- [ ] Implement PostgreSQL row-level security where applicable.
- [ ] Ensure tenant context is established and reset safely when connections are pooled.
- [ ] Fail closed when required tenant context is missing.
- [ ] Implement tenant-scoped repository or query patterns.
- [ ] Test Prisma compatibility with the chosen RLS configuration.
- [ ] Restrict direct database access and production credentials.

### Acceptance criteria

- A request cannot select an arbitrary tenant merely by changing an organization ID in a URL or request body.
- Missing tenant context does not grant broad database access.
- Pooled database connections cannot retain one request's tenant context for another request.
- Unauthorized reads, inserts, updates, and deletes across tenants are denied.
- Tests cover independent churches and denomination/subchurch arrangements.
- Background jobs, reports, exports, and file downloads enforce the same boundaries.
- Database constraints prevent invalid tenant relationships where technically applicable.

**Release gate:** Do not build real member-data workflows on an unverified tenant-isolation foundation.

## Epic 2.3 — Establish migration and recovery practices

### Tasks

- [ ] Create versioned migrations.
- [ ] Document migration review.
- [ ] Define backup-before-change rules for high-risk migrations.
- [ ] Test migration execution against representative data.
- [ ] Document restore procedures.
- [ ] Validate recovery of the database and associated files.

### Acceptance criteria

- A clean environment can be built from migrations.
- Failed migrations have a documented recovery path.
- Backup restoration is demonstrated rather than assumed.
- High-risk schema changes use an appropriate expand/contract strategy where necessary.

**Dependencies:** Phase 1.

# 7. Phase 3 — Identity, Authentication and Authorization

**Priority:** P0/P1

## Epic 3.1 — Account registration and authentication

### Tasks

- [x] Implement public account registration with no default organization or permission assignment.
- [x] Implement secure password storage using a maintained Argon2id implementation.
- [x] Implement single-use, expiring email verification.
- [x] Rate-limit public registration and verification completion by email/token and network signals.
- [x] Implement sign-in and sign-out.
- [x] Implement password recovery with single-use expiring links and session revocation.
- [x] Implement verified email changes with current-password confirmation, new-address verification, and session revocation.
- [x] Implement progressive login throttling without per-account lockout.
- [x] Use generic recovery responses to reduce account enumeration.
- [x] Implement server-managed sessions.
- [x] Configure secure session cookies and session-bound CSRF protection.
- [x] Implement session revocation on sign-out.
- [x] Implement TOTP enrollment, encrypted secret storage, and one-time recovery codes.
- [ ] Enforce MFA for organization owner/administrator and platform-support assignments.
- [x] Record initial authentication security events for registration, sign-in and sign-out.

### Acceptance criteria

- Email verification does not automatically establish church membership or administrative authority.
- Public registration creates an active account only after email verification and never grants organization access.
- Passwords and authentication tokens are never stored or logged in plaintext.
- Password reset tokens are single use, expire, and are invalidated after use.
- Logout invalidates the server-side session.
- Password recovery and relevant security events revoke sessions according to policy.
- Privileged users cannot bypass required MFA through ordinary recovery.
- Login throttling limits abuse without creating an easily exploitable permanent account-lockout mechanism.
- Authentication endpoints return safe, generic errors where necessary.
- Authentication tests cover abuse cases, not only successful sign-in.

## Epic 3.2 — Roles, permissions and organization assignments

### Tasks

- [ ] Implement the approved permission catalogue.
- [ ] Implement initial system roles.
- [ ] Implement organization-scoped role assignments.
- [ ] Implement permission checks in the API.
- [ ] Implement active organization selection.
- [ ] Implement authorized role assignment and revocation.
- [ ] Implement permission-cache invalidation.
- [ ] Implement platform support-access restrictions.
- [ ] Implement least-privilege defaults.
- [ ] Implement audit records for sensitive access changes.
- [x] Add tenant-consistent organization-assignment persistence with row-level security.
- [x] Add a controlled, audited first-administrator bootstrap with active-account, verified-email, MFA, and no-existing-administrator checks.
- [x] Establish assignment-verified `organization.read` access for the explicitly allowlisted organization roles; keep all other roles and permissions denied.
- [x] Expose available organizations to signed-in users and guard tenant reads using the verified assignment rather than a client-provided tenant ID.

### Acceptance criteria

- Authorization is checked on every protected backend operation.
- Hiding a frontend control is never treated as sufficient authorization.
- Organization switching triggers fresh server-side authorization.
- Revoked assignments stop granting access within the defined revocation behavior.
- Users cannot delegate permissions they do not possess or are not authorized to delegate.
- Platform support access is scoped, justified, time limited where appropriate, and audited.
- A subscription payer does not automatically gain access to member records.
- A parent organization does not automatically gain access to every subordinate church.

**Dependencies:** Phases 0–2.

# 8. Phase 4 — Organization Setup and Administration

**Priority:** P1

## Epic 4.1 — Organization onboarding

### Tasks

- [ ] Implement organization registration.
- [ ] Implement organization setup and verification states.
- [ ] Implement authorized organization administration.
- [ ] Implement congregation and branch creation.
- [ ] Implement permitted hierarchy relationships.
- [ ] Implement organization profile management.
- [ ] Implement organization suspension and closure workflows.
- [ ] Implement organization-level configuration.

### Acceptance criteria

- Organization creation follows the approved onboarding and verification policy.
- Organization states change only through authorized transitions.
- Creating a branch or subordinate church does not silently merge its tenant boundary with another organization.
- Changes to hierarchy do not automatically grant access to member data.
- Suspension and closure preserve records according to the approved retention policy.
- Administrative changes produce appropriate audit events.

## Epic 4.2 — Organization switching and navigation

### Tasks

- [x] Implement an organization selector backed by the authenticated available-organizations endpoint.
- [x] Display only organizations to which the account has an authorized assignment.
- [x] Enforce organization context in the API.
- [x] Revalidate organization context on selection and cancel stale in-flight requests when switching; no organization-scoped data cache exists yet.
- [x] Reset and revalidate organization-scoped page state after switching.
- [ ] Test deep links and direct API requests against organization switching.

### Acceptance criteria

- Switching organizations does not expose cached data from the previous organization.
- Directly navigating to an unauthorized organization fails safely.
- Background requests started under an old organization context cannot silently update the new organization's view.
- Files, reports, and exports obey the same authorization boundaries.

**Dependencies:** Phases 2–3.

# 9. Phase 5 — Membership and Transfers

**Priority:** P1  
**Objective:** Deliver the core church membership capability while protecting personal and religious information.

## Epic 5.1 — Membership registration and verification

### Tasks

- [ ] Implement member self-registration or authorized member creation.
- [ ] Implement pending membership requests.
- [ ] Implement authorized verification and approval.
- [ ] Implement membership status transitions.
- [ ] Implement member profile updates with field-level permissions where required.
- [ ] Implement duplicate-candidate review.
- [ ] Implement membership search and filtering.
- [ ] Implement safe membership history.
- [ ] Implement membership audit events.

### Acceptance criteria

- An account is not automatically a church member.
- A member cannot approve their own membership unless an explicitly approved policy allows it.
- Membership status changes follow the approved transition matrix.
- Duplicate candidates are reviewed by an authorized person.
- Similar names, telephone numbers, email addresses, or dates of birth never trigger an automatic merge by themselves.
- Sensitive profile fields are available only to authorized users.
- Search results and counts remain tenant scoped.
- Membership records cannot be modified across tenant boundaries.

## Epic 5.2 — Membership transfers

### Tasks

- [ ] Implement transfer initiation.
- [ ] Implement receiving-church review.
- [ ] Implement required additional approvals.
- [ ] Implement transfer acceptance and rejection.
- [ ] Implement cancellation and exception review.
- [ ] Implement transfer notifications.
- [ ] Implement transfer history and audit records.
- [ ] Implement concurrency-safe transfer completion.
- [ ] Implement cross-tenant transfer safeguards.

### Acceptance criteria

- Only authorized actors can initiate, approve, reject, or complete a transfer.
- Every transition validates the current state and required approvals.
- Concurrent transfer operations cannot create conflicting active memberships.
- The one-primary-active-membership invariant is enforced using an approved, concurrency-safe database/application design.
- Transfer completion preserves the required source and destination history.
- Notifications are dispatched after the authoritative transaction commits.
- Cross-tenant transfer reveals only the minimum information needed for the approved process.
- Pastoral notes and unrelated sensitive records are excluded by default.
- Failed or retried requests cannot accidentally complete the same transfer twice.

**Dependency:** The exact transfer and membership invariants must be approved in Phase 0.

## Epic 5.3 — Membership privacy and data lifecycle

### Tasks

- [ ] Define the fields visible to each role.
- [ ] Implement data correction workflows.
- [ ] Implement controlled exports where authorized.
- [ ] Implement retention and deletion rules once legally validated.
- [ ] Define data-access procedures for complaints and support requests.

### Acceptance criteria

- Data access follows least privilege.
- Export permissions are distinct from ordinary viewing permissions.
- Sensitive data is not included in default exports unless approved.
- Retention and deletion behavior is documented and tested.
- Audit records are retained according to the approved policy.

**Dependencies:** Phases 2–4 and relevant decisions from Phase 0.

# 10. Phase 6 — Attendance, Events and Ministries

**Priority:** P1/P2

## Epic 6.1 — Attendance

### Tasks

- [ ] Create attendance sessions associated with approved organizations or congregations.
- [ ] Record attendance through authorized workflows.
- [ ] Support appropriate member and visitor records.
- [ ] Implement attendance correction permissions.
- [ ] Implement attendance summaries.
- [ ] Audit sensitive attendance changes.

### Acceptance criteria

- Attendance is scoped to the correct congregation and event or session.
- Only authorized users can record or amend attendance.
- Duplicate submissions are handled predictably.
- Reports use consistent counting rules.
- Attendance records cannot be accessed across unauthorized tenant boundaries.

## Epic 6.2 — Events

### Tasks

- [ ] Create and manage events.
- [ ] Implement event dates, times, and relevant time zones.
- [ ] Implement authorized event publishing.
- [ ] Implement event participation or registration where required by the MVP scope.
- [ ] Implement event cancellation and updates.
- [ ] Connect event announcements to the communication system.

### Acceptance criteria

- Event ownership and visibility are explicitly scoped.
- Date and time handling is correct for the configured organization time zone.
- Unauthorized users cannot publish or edit organization events.
- Event changes can trigger appropriate notifications without duplicate dispatch.

## Epic 6.3 — Ministries and departments

### Tasks

- [ ] Create and manage ministries or departments.
- [ ] Assign authorized ministry leaders.
- [ ] Manage participation or membership in ministries where approved.
- [ ] Define ministry-level visibility and reporting.
- [ ] Prevent ministry assignments from granting unrelated organization permissions.

### Acceptance criteria

- Ministry access is scoped to the relevant organization.
- Ministry leadership does not automatically grant broad membership, financial, or platform administration rights.
- Assignment changes are authorized and auditable.
- Deactivated or revoked leaders lose access according to the defined policy.

**Dependencies:** Phases 2–4. Attendance, events, and ministries can be developed in parallel once shared authorization and organization foundations are stable.

# 11. Phase 7 — Communications and Member Engagement

**Priority:** P1/P2

## Epic 7.1 — Announcements

### Tasks

- [ ] Create announcements.
- [ ] Implement drafts and publication states.
- [ ] Scope announcements to approved recipient groups.
- [ ] Implement publication permissions.
- [ ] Implement scheduled publishing only if it fits the approved MVP scope.
- [ ] Record publication and modification audit events.

### Acceptance criteria

- Only authorized users can publish to a given audience.
- Recipients cannot see other recipients' private contact information through announcement delivery.
- Organization boundaries are enforced during recipient selection and dispatch.
- Unauthorized users cannot publish by calling the API directly.

## Epic 7.2 — In-app notifications

### Tasks

- [ ] Implement notification records.
- [ ] Implement notification delivery and read state.
- [ ] Connect membership, transfer, event, and account-security events to notifications.
- [ ] Implement duplicate-safe processing.
- [ ] Implement notification preferences where approved.

### Acceptance criteria

- Notifications are generated only for valid recipients.
- Retries do not create uncontrolled duplicates.
- Sensitive notification content does not disclose unnecessary personal information.
- Security-related notifications remain distinct from optional promotional or general announcements.

## Epic 7.3 — Email delivery

### Tasks

- [ ] Implement a provider-independent email adapter.
- [ ] Configure development and staging email behavior.
- [ ] Implement verification and recovery email templates.
- [ ] Implement approved announcement delivery.
- [ ] Configure sending-domain authentication where applicable.
- [ ] Track delivery failures and retries where supported.
- [ ] Protect against bulk-send abuse.

### Acceptance criteria

- Failed email delivery does not corrupt the underlying membership or transfer transaction.
- Retries are bounded and observable.
- Verification and recovery messages use secure, single-use tokens.
- Production sending credentials are protected.
- Email delivery does not expose unauthorized recipient lists.

**Deferred:** SMS, WhatsApp, mobile push notifications, and direct member-to-member messaging.

**Dependencies:** Phases 2–5. The delivery adapter may be developed earlier using synthetic events, but real workflows must not depend on it until the underlying events and permissions are defined.

# 12. Phase 8 — Subscription Administration and Platform Operations

**Priority:** P1

## Epic 8.1 — Subscription administration

### Tasks

- [ ] Implement configurable subscription plans.
- [ ] Implement subscription records and state transitions.
- [ ] Implement trial handling if the approved commercial model includes it.
- [ ] Implement manual payment-record entry.
- [ ] Implement payment verification and authorization controls.
- [ ] Implement renewal and expiry handling.
- [ ] Implement grace-period and restriction behavior.
- [ ] Implement subscription audit records.
- [ ] Implement administrative subscription reporting.

### Acceptance criteria

- Payment records and subscription entitlements are separate.
- Only authorized personnel can verify payments and activate entitlements.
- Payment references and evidence are handled according to the approved policy.
- Subscription expiry does not delete church or member records.
- Restriction behavior follows the approved state machine.
- Authorized administrators retain access to defined billing, support, and recovery functions during restriction.
- Subscription status cannot be manipulated through a client-side request.
- Payment verification and entitlement changes are auditable.

## Epic 8.2 — Platform administration

### Tasks

- [ ] Implement platform-level organization oversight.
- [ ] Implement controlled support access.
- [ ] Implement platform operational dashboards.
- [ ] Implement organization suspension and reinstatement.
- [ ] Implement access review and privileged-action auditing.
- [ ] Implement safe operational error reporting.

### Acceptance criteria

- Platform operations do not provide unrestricted access to all member records by default.
- Support access has an approved purpose and appropriate scope.
- Privileged actions are logged and reviewable.
- Platform administration remains distinct from church-level administration.

## Epic 8.3 — Prepare for future payment automation

### Tasks

- [ ] Define provider-independent payment interfaces.
- [ ] Document future webhook requirements.
- [ ] Define idempotency and reconciliation requirements.
- [ ] Ensure raw card data is not collected or stored by the MVP.

### Acceptance criteria

- Manual payment handling does not require redesigning the core subscription and entitlement model to add a suitable payment provider later.
- No automated payment integration is activated without provider, security, legal, and operational review.

**Deferred:** Automated payment collection and provider-specific payment workflows.

**Dependencies:** Phases 2–4 and the approved commercial decisions.

# 13. Phase 9 — Reporting, Exports and Usability Completion

**Priority:** P1/P2

## Epic 9.1 — Basic reporting

### Tasks

- [ ] Implement membership summaries.
- [ ] Implement attendance summaries.
- [ ] Implement event summaries where required.
- [ ] Implement subscription administration reports.
- [ ] Implement authorized report filtering.
- [ ] Define consistent counting and date-range rules.

### Acceptance criteria

- Reports enforce the same authorization and tenant boundaries as the underlying records.
- Summary totals do not unintentionally reveal another tenant's information.
- Time-zone and date-range behavior is consistent.
- Report queries are tested for correctness and acceptable performance.

## Epic 9.2 — Exports

### Tasks

- [ ] Define the approved export formats.
- [ ] Implement authorized export generation.
- [ ] Apply field-level export restrictions.
- [ ] Securely store temporary export files.
- [ ] Implement authenticated downloads.
- [ ] Apply expiry and cleanup rules.
- [ ] Audit sensitive exports.

### Acceptance criteria

- Export generation is separately authorized.
- Files are not publicly accessible by predictable URLs.
- Download access is revalidated when appropriate.
- Temporary files expire and are cleaned up according to policy.
- Export jobs cannot be redirected to another tenant's data.
- Large exports do not exhaust application resources.

## Epic 9.3 — Frontend completion and accessibility

### Tasks

- [ ] Complete role-aware dashboards.
- [ ] Complete loading, empty, error, and permission-denied states.
- [ ] Verify responsive behavior.
- [ ] Verify keyboard navigation and focus management.
- [ ] Test forms and validation messages with assistive technologies where feasible.
- [ ] Verify color contrast.
- [ ] Test organization switching.
- [ ] Review performance targets against representative devices and networks.
- [ ] Confirm localization architecture does not hard-code assumptions that prevent later language support.

### Acceptance criteria

- Main MVP workflows are usable on desktop and mobile browsers.
- User-facing pages follow the WCAG 2.2 AA target where applicable.
- Validation errors are clear and associated with their fields.
- Loading states do not permit accidental duplicate submissions.
- Permission-denied and expired-session states are handled safely.
- Performance results are measured rather than assumed.

**Dependencies:** Feature workflows must be functionally stable before final usability acceptance.

# 14. Phase 10 — Security Validation, Pilot and Release

**Priority:** P0 release gate

## Epic 10.1 — Security verification

### Tasks

- [ ] Execute the tenant-isolation test suite.
- [ ] Execute authorization-matrix tests.
- [ ] Test session expiration and revocation.
- [x] Test MFA enrollment, TOTP/recovery-code sign-in, replay prevention, and password-recovery preservation.
- [ ] Test role-based MFA enforcement for privileged assignments.
- [ ] Test rate limits and account-enumeration protections.
- [ ] Test input validation and common web application vulnerabilities.
- [ ] Review file uploads and download authorization.
- [ ] Review audit-event coverage.
- [ ] Review dependency and secret-scan findings.
- [ ] Verify backup encryption, access restrictions, and restoration.
- [ ] Review production configuration and network exposure.
- [ ] Conduct an independent security review appropriate to the pilot's risk.

### Acceptance criteria

- No unresolved critical security findings remain.
- High-risk findings are resolved or have a documented, formally approved risk decision before release.
- Tenant-isolation and authorization tests pass.
- Production secrets are not embedded in the application repository or frontend bundle.
- Database and administrative services are not exposed unnecessarily.
- Recovery procedures have been tested.
- The security reviewer can trace important controls to requirements and test evidence.

## Epic 10.2 — Data protection and operational readiness

### Tasks

- [ ] Verify the applicable Zambian data-protection obligations with qualified counsel or the relevant regulator.
- [ ] Confirm the lawful basis and purpose for processing each relevant category of personal data.
- [ ] Confirm applicable registration, notification, cross-border transfer, and data-residency obligations.
- [ ] Verify hosting and backup locations.
- [ ] Define privacy notices and member-facing explanations.
- [ ] Define retention and deletion schedules.
- [ ] Define data-subject request handling.
- [ ] Define incident response and breach escalation.
- [ ] Establish support and access-review procedures.

### Acceptance criteria

- Hosting and backup arrangements satisfy the applicable legal and regulatory requirements.
- The production data-residency decision is documented and verified.
- The product does not rely on an unverified assumption that offshore hosting is permissible for sensitive religious-belief data.
- Privacy notices accurately reflect actual product behavior.
- Incident, retention, and data-subject request procedures have accountable owners.

**Important:** The data-protection requirements identified in CH-10 are a design baseline, not a substitute for current legal advice. Production release is blocked until the applicable obligations and hosting arrangements have been verified.

## Epic 10.3 — Controlled pilot

### Tasks

- [ ] Select pilot churches and obtain appropriate authorization.
- [ ] Define pilot success measures.
- [ ] Prepare onboarding and administrator training.
- [ ] Use synthetic data for rehearsals.
- [ ] Define approved real-data migration procedures if migration is needed.
- [ ] Validate imported record counts and relationships.
- [ ] Verify role assignments.
- [ ] Verify backup and restoration before relying on real data.
- [ ] Monitor application performance, errors, support requests, and security events.
- [ ] Collect and prioritize pilot feedback.
- [ ] Define rollback, suspension, and incident-response procedures.

### Acceptance criteria

- Pilot participants and organizational scopes are explicitly approved.
- No production-like personal data is used in ordinary development or test environments without an approved, protected process.
- Imported data is reconciled and validated.
- Administrators understand access controls and data-handling procedures.
- Critical defects and critical security findings block pilot continuation.
- Pilot success criteria are measurable and reviewed before wider release.

## Epic 10.4 — Production release

### Tasks

- [ ] Approve the release candidate.
- [ ] Verify backups and restoration.
- [ ] Verify monitoring and alerting.
- [ ] Verify secrets and production configuration.
- [ ] Verify migration and rollback plans.
- [ ] Verify legal, privacy, and data-residency readiness.
- [ ] Confirm support ownership.
- [ ] Execute smoke tests.
- [ ] Approve production release.
- [ ] Review post-release health and errors.

### Acceptance criteria

- All mandatory release gates are satisfied.
- The release has a documented approver.
- Production changes are traceable.
- The team can detect major failures and execute documented recovery procedures.
- The product is not declared production-ready solely because its main screens work.

**Dependencies:** All MVP-critical epics and CH-11 release requirements.

# 15. Cross-Cutting Engineering Backlog

These requirements apply to every phase and must not be postponed until the end.

| ID | Requirement | Priority | Completion evidence |
|---|---|---|---|
| X-01 | Backend authorization for every protected operation | P0 | Automated authorization tests |
| X-02 | Tenant isolation for database and application access | P0 | Cross-tenant adversarial tests |
| X-03 | Secure session and credential handling | P0 | Authentication security tests |
| X-04 | Auditing of important administrative and sensitive actions | P0/P1 | Audit coverage tests |
| X-05 | Safe configuration and secret management | P0 | Secret scan and deployment review |
| X-06 | Input validation and safe error handling | P0 | API validation tests |
| X-07 | Database constraints and concurrency controls | P0/P1 | Constraint and race-condition tests |
| X-08 | Idempotent handling of retried background operations | P1 | Retry and duplicate-processing tests |
| X-09 | Private file storage and authorized downloads | P1 | Access-control tests |
| X-10 | Accessibility and responsive design | P1 | Accessibility and device testing |
| X-11 | Monitoring and operational alerts | P1 | Demonstrated alerting and runbooks |
| X-12 | Tested backup and restoration | P0 before real-data pilot | Successful restoration evidence |
| X-13 | Data retention and deletion controls | P1; policy-dependent | Approved policy and test evidence |
| X-14 | Dependency and vulnerability management | P0 | CI scan results and remediation process |
| X-15 | Data-residency and privacy compliance | P0 before production data | Documented legal and hosting review |

# 16. Proposed MVP Release Scope

The initial pilot should contain the following capabilities, subject to the requirements and release gates above.

| Capability | MVP status | Notes |
|---|---|---|
| Account registration and sign-in | Required | Secure sessions and email verification |
| MFA for privileged users | Required | TOTP and one-time recovery codes; organization owners/administrators and platform support |
| Organizations and congregations | Required | Tenant-aware organization model |
| Organization switching | Required | Server-validated and cache-safe |
| Roles and permissions | Required | Backend-enforced |
| Membership records | Required | Verification and access controls |
| Membership transfers | Required | Approved state machine and concurrency controls |
| Duplicate review | Required | Human review; no automatic merge |
| Attendance | Required | Basic recording and summaries |
| Events | Required | Basic event management |
| Ministries/departments | Required | Organization-scoped |
| Announcements | Required | Scoped publishing and recipients |
| In-app notifications | Required | Duplicate-safe processing |
| Email communications | Required | Provider-independent adapter |
| Subscription administration | Required | Manual payment verification |
| Basic reporting | Required | Tenant-scoped |
| Authorized exports | Required where included in final scope | Restricted, audited, expiring downloads |
| Audit and platform administration | Required | Least privilege and controlled support access |
| Automated payment collection | Deferred | Manual process first |
| SMS, WhatsApp and push notifications | Deferred | Future communications integrations |
| Dedicated React Native app | Deferred | Uses the shared API |
| Church finance and accounting | Excluded from MVP | Separate future product scope |
| Payroll | Excluded from MVP | Separate future product scope |
| AI analytics | Deferred | Not a launch dependency |
| Microservices and Kubernetes | Excluded from initial architecture | Modular monolith first |

# 17. Dependency Map

The most important dependency chain is:

**Decision closure → Engineering foundation → Database and tenant isolation → Identity and authorization → Organization administration → Membership and transfers → Operational modules → Reporting and exports → Pilot validation → Production release**

Additional relationships:

- Attendance depends on organization context, authorization, and the approved membership model.
- Events depend on organization management and authorization.
- Ministries depend on organization management and scoped assignments.
- Communications depend on recipient permissions and event definitions.
- Subscription restrictions depend on the approved subscription state machine and entitlement model.
- Exports depend on authorization, tenant isolation, private file storage, and retention rules.
- Production deployment depends on verified data-residency, backup, incident-response, and security arrangements.
- The future mobile app depends on a stable, documented, versioned API and an authentication model designed for mobile clients.

**Critical engineering rule:** Do not accelerate a dependent feature by bypassing a foundational security or data-integrity requirement.

# 18. Suggested Initial Delivery Milestones

These are milestones rather than calendar estimates. Dates should be assigned only after team capacity, hosting choices, and the size of each backlog item have been assessed.

## Milestone M0 — Ready to build

Required outcomes:

- P0 design decisions are resolved or formally gated.
- Repository conventions are established.
- MVP scope is confirmed.
- Security and data-protection assumptions are documented.

## Milestone M1 — Secure technical skeleton

Required outcomes:

- Web and API applications run.
- Database migrations work.
- CI is active.
- Tenant context and RLS strategy are tested.
- Authentication and authorization foundations are underway.

## Milestone M2 — Secure organization and membership core

Required outcomes:

- Organization onboarding works.
- Organization switching is safe.
- Roles and permissions are enforced.
- Membership verification works.
- Membership transfers follow the approved state machine.
- Cross-tenant tests pass.

## Milestone M3 — Functional church operations

Required outcomes:

- Attendance works.
- Events work.
- Ministries work.
- Announcements and in-app notifications work.
- Basic subscription administration works.

## Milestone M4 — Operationally ready pilot

Required outcomes:

- Basic reporting and approved exports work.
- Accessibility and responsive checks pass.
- Monitoring, backups, and restoration are demonstrated.
- Pilot onboarding and incident procedures are ready.
- Critical security findings are resolved.
- Hosting and legal requirements for the intended data are verified.

## Milestone M5 — Pilot evaluation and release decision

Required outcomes:

- Pilot outcomes are measured.
- Critical defects are resolved.
- High-risk issues have documented decisions.
- Support and operating costs are reviewed.
- A documented decision is made to proceed, extend the pilot, or stop release.

# 19. Backlog Governance

## 19.1 Change control

Changes to scope or architecture must document:

- The problem being addressed.
- The proposed change.
- The affected requirements and decisions.
- Security and privacy implications.
- Data-model and migration implications.
- Impact on tenant isolation and permissions.
- Estimated effort and operational cost.
- The decision owner and approval.

## 19.2 Security-sensitive changes

Changes affecting authentication, authorization, tenant isolation, member data, exports, audit logs, subscriptions, or hosting must receive an appropriate security review before release.

## 19.3 Technical debt

Technical debt should be recorded rather than hidden. Each item should include:

- Risk and impact.
- Affected component.
- Temporary mitigation, if any.
- Owner.
- Target resolution milestone.

No technical-debt exception may silently waive a mandatory tenant-isolation or production data-protection requirement.

## 19.4 Progress reporting

Progress reports should distinguish:

- Not started.
- In progress.
- Blocked.
- In review.
- Complete and verified.

A task must not be marked complete merely because its code exists. Completion requires the applicable acceptance evidence.

# 20. Outstanding Decisions Before Full Implementation

The following decisions should be closed in the relevant earlier documents or recorded as formal implementation blockers.

| Decision area | Required resolution | Impact if unresolved |
|---|---|---|
| Tenant and governance boundaries | Confirm which organization relationships share a tenant | High architectural and data-isolation risk |
| Membership invariant | Confirm the exact one-primary-active-membership rule and exceptions | High data-integrity risk |
| Transfer approval | Confirm initiation authority, source approval, deadlines, and escalation | High workflow and concurrency risk |
| Authorization matrix | Approve final role-to-permission assignments | High security and implementation risk |
| Support access | Define exceptional platform support access | High privacy risk |
| MFA recovery | Define an audited process for users who lose both their authenticator and all recovery codes | High account-security risk |
| Session policy | Validate proposed idle and absolute session durations | Medium-to-high security risk |
| Hosting and data residency | Verify applicable Zambian requirements and approved locations | Production release blocker |
| Retention and deletion | Approve data-category retention and deletion rules | Legal and privacy risk |
| Subscription restrictions | Approve grace period, restricted functions, and recovery access | Commercial and operational risk |
| Pricing and plan limits | Validate trial, pricing, limits, and billing terms | Commercial readiness risk |
| Email provider | Validate deliverability, cost, security, and data protection | Operational dependency |
| Background jobs | Select queue strategy and retry/replay controls | Reliability dependency |
| Production hosting | Select deployment, database, storage, monitoring, and backup services | Cost and operational dependency |
| Export policy | Approve formats, fields, permissions, and retention | Privacy and security risk |

The existence of an open decision does not always block all development. It blocks the work that depends on that decision, or requires a deliberately isolated prototype using synthetic data.

# 21. Implementation Readiness Assessment

Based on the design baseline, the project is **ready to begin controlled engineering setup and foundational implementation**, but it is not yet safe to assume that every feature is ready for production-oriented development.

### Ready to begin

- Repository and monorepo setup.
- CI, code-quality checks, and developer documentation.
- Initial database and API scaffolding.
- Synthetic test-data tooling.
- Authentication and authorization design implementation, once the approved baseline is reconciled.
- Tenant-isolation prototypes and automated tests.
- OpenAPI generation and API conventions.
- Development and staging environment preparation.

### Requires early decision closure

- Final tenant and governance model.
- Enforceable membership invariants.
- Transfer approval and escalation rules.
- Executable role-permission matrix.
- Data-retention and deletion behavior.
- Subscription restrictions and commercial parameters.
- Production hosting and Zambian data-protection validation.

### Must not be treated as production-ready without evidence

- Cross-tenant authorization.
- Privileged account protection.
- Membership transfers and concurrent updates.
- Sensitive exports and file downloads.
- Backup restoration.
- Incident response.
- Data-residency compliance.
- Production security validation.

# 22. Final Recommendation

Begin with **Phase 0 and Phase 1**, while using a small, isolated technical spike to validate the PostgreSQL row-level security, Prisma, transaction, and connection-pooling design.

The tenant-isolation spike should use synthetic data and demonstrate that:

1. Each request establishes the correct tenant context.
2. Missing context fails closed.
3. Context is reset safely across pooled connections.
4. Unauthorized cross-tenant reads and writes are denied.
5. Background jobs and exports cannot bypass the boundary.
6. Automated tests detect intentional attempts to access another tenant's data.

Do not begin by building dashboards or membership screens. They are visible features, but the database, authorization, and tenant boundaries determine whether the product can safely serve multiple churches.

**The immediate implementation objective is not to build the most screens. It is to establish a secure, testable foundation on which every subsequent module can be built without redesigning the core architecture.**