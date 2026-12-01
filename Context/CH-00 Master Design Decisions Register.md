# CHURCH ERP
## Master Design Decisions Register

**Version:** 1.0  
**Status:** Consolidated design baseline  
**Project:** Multi-tenant Church Enterprise Resource Planning SaaS  
**Initial market:** Zambia  
**Architecture strategy:** Web-first, API-driven modular monolith  
**Document purpose:** Establish a consistent reference for product design, technical architecture, security, frontend implementation and MVP delivery.

---

# 1. Purpose and Decision Governance

This document records the decisions governing Church ERP's initial product and technical design.

It serves as the reference against which detailed specifications, database designs, implementation tasks and release criteria must be checked.

### Decision statuses

- **Accepted:** The decision has been explicitly approved.
- **Proposed:** A recommendation exists but requires further validation or approval.
- **Open:** A decision, investigation or external verification remains outstanding.
- **Deferred:** The matter is intentionally excluded from the MVP or postponed to a later phase.

Previously accepted decisions must not be silently changed. Any material change must identify the affected decisions, explain its consequences and be recorded explicitly.

# 2. Product Vision and Scope

## 2.1 Product vision

Build a subscription-based Church ERP platform that supports independent churches, multi-branch churches and denominations while respecting organizational boundaries, governance arrangements and the confidentiality of church records.

The platform should be commercially viable, secure, maintainable and suitable for incremental expansion beyond Zambia.

## 2.2 MVP modules

The MVP is expected to include:

1. Account registration, authentication and access management.
2. Church and organizational setup.
3. Organization hierarchy and scoped administration.
4. Membership registration, verification and lifecycle management.
5. Membership transfers and duplicate-candidate review.
6. Attendance management.
7. Events and activities.
8. Departments and ministries.
9. Announcements and member engagement.
10. In-app notifications and email communications.
11. Basic operational reports and authorized exports.
12. Subscription administration and entitlement enforcement.
13. Audit logging and administrative accountability.
14. Responsive web application and installable PWA.
15. Platform administration and controlled support functions.
16. Monitoring, backup, recovery and operational controls.

## 2.3 Explicit MVP exclusions

The following are deferred:

- Full church financial management and accounting.
- Payroll.
- Full double-entry accounting and bank reconciliation.
- Advanced asset management.
- Advanced analytics and AI features.
- Direct member-to-member messaging.
- SMS, WhatsApp and push notifications.
- Dedicated React Native mobile application.
- Microservices and Kubernetes.
- Dedicated customer-specific deployments unless a later business requirement justifies them.

**Important distinction:** Church financial management is excluded, but platform subscription billing and payment administration remain in scope.

# 3. Architecture Decisions

| ID | Decision | Status |
|---|---|---|
| ARC-01 | Next.js and TypeScript for the web frontend | Accepted |
| ARC-02 | NestJS and TypeScript for the backend API | Accepted |
| ARC-03 | Modular monolith rather than microservices | Accepted |
| ARC-04 | PostgreSQL as the authoritative relational database | Accepted |
| ARC-05 | Prisma as the proposed ORM | Provisionally selected |
| ARC-06 | Versioned REST/JSON API | Accepted |
| ARC-07 | OpenAPI documentation through NestJS integration | Accepted direction |
| ARC-08 | Monorepo with separate frontend, backend, shared packages and documentation | Accepted direction |
| ARC-09 | React Native, Expo and TypeScript for the future mobile application | Accepted |
| ARC-10 | Flutter excluded from the current technology strategy | Accepted |
| ARC-11 | Shared API contracts where compatible with backend validation and OpenAPI generation | Proposed |
| ARC-12 | Tailwind CSS and accessible Radix UI primitives | Provisionally selected |

### Architecture principles

- Enforce separation of presentation, business logic and data access.
- Keep business rules in the backend rather than duplicating authoritative logic in the frontend.
- Organize backend modules around business capabilities.
- Avoid unnecessary abstractions and infrastructure.
- Make the backend and database portable between suitable hosting environments.
- Version and review database migrations.
- Use automated tests for critical business rules and security boundaries.
- Introduce additional services only when demonstrated operational or scaling requirements justify them.

# 4. Tenancy and Organizational Ownership

## 4.1 Tenant model

A tenant represents a genuine organizational governance and data boundary.

- An independent church has its own tenant.
- A multi-branch church may manage its branches within one tenant when governance and data ownership are unified.
- A denomination may manage subordinate churches within one tenant only when the actual governance model justifies shared administration and data boundaries.
- Churches belonging to the same denomination must not automatically share unrestricted records.

## 4.2 Separate identity, membership and access

The database and authorization model must distinguish:

- Platform account.
- Person or individual identity.
- Formal church membership.
- Participation relationships.
- Organization and congregation.
- Role and organization assignment.
- Subscription payer.
- Subscription coverage.
- Subscription entitlement.

One account may have multiple authorized organization assignments.

A user's membership in one church does not automatically grant administrative access to that church or another organization.

A denomination paying a subscription on behalf of subordinate churches does not automatically gain access to their member records.

## 4.3 Organization switching

When a user switches organizations:

1. The backend verifies the user's active assignment.
2. The requested organization is checked against that assignment.
3. Protected queries and operations are scoped to the authorized organization.
4. Client-side caches containing data from the previous organization are cleared or appropriately invalidated.
5. Background jobs, exports, files and reports enforce the same boundaries.
6. Unauthorized access is denied and logged where appropriate.

PostgreSQL row-level security is intended as an additional protection layer, not a substitute for backend authorization.

Tenant context must be established safely for each transaction or database connection scope. Missing or invalid context must fail closed.

# 5. Membership and Organization Workflows

## 5.1 Membership registration

- Self-registration creates a pending membership request.
- An authorized church representative verifies and approves the request.
- Account registration does not automatically establish formal membership.
- Membership approval does not automatically grant administrative privileges.
- Duplicate candidates are flagged for human review.
- No automatic identity merge is permitted based solely on matching names, telephone numbers, email addresses or dates of birth.

## 5.2 Membership states

The proposed lifecycle includes:

- Pending Verification.
- Active.
- Transfer Pending.
- Transferred.
- Inactive.
- Terminated.
- Rejected.

The final state-transition specification must define permitted transitions, responsible actors, validation requirements and audit events.

## 5.3 Membership transfers

The accepted transfer policy requires:

1. Initiation by the member or an authorized representative.
2. Verification by the receiving church.
3. Acceptance or rejection by the receiving church.
4. Notification to the former church.
5. Configurable additional approvals where denominational governance requires them.
6. Prevention of overlapping active primary congregational memberships.
7. Preservation of transfer history and an audit trail.

The former church must not be able to block a transfer indefinitely unless its approval is an explicit governance requirement. Where such a requirement exists, the workflow must provide a defined escalation or resolution process.

## 5.4 Cross-church duplicate review

Potential matches may use multiple signals, including identity details and transfer references.

- Similarity creates a review candidate, not proof of identity.
- Linking or merging requires authorized human review.
- Cross-tenant review must be explicitly authorized.
- Only the minimum information needed for the review should be disclosed.
- Every consequential review, link or merge must be auditable.

## 5.5 Transfer data sharing

The receiving church receives only the minimum transfer-specific information needed to process the transfer.

Pastoral notes, financial records and unrelated personal information are excluded by default.

Organizational hierarchy alone does not authorize access to records held by another church.

## 5.6 Organizational separation

When a church leaves a denomination or changes its governance relationship:

- Verify the authority of the request.
- Establish the data ownership boundary.
- Determine which records can be transferred.
- Review legal and retention requirements.
- Export or migrate authorized records through a controlled process.
- Validate records, relationships and permissions.
- Revoke former access at the appropriate point.
- Preserve an appropriate audit trail and recovery procedure.

# 6. Role and Permission Model

The initial role catalogue includes:

- Platform Administrator.
- Organization Administrator.
- Pastor or Church Leader.
- Membership Secretary.
- Treasurer.
- Finance Approver.
- Ministry Leader.
- Communications Officer.
- Read-only Auditor.
- Member.

The Treasurer and Finance Approver roles may be represented in the role catalogue, but church financial-management functions remain outside the MVP.

## 6.1 Authorization rules

- Permissions are scoped to organization assignments.
- Hierarchical position does not automatically grant subordinate-record access.
- Custom roles may be created from a predefined permission catalogue.
- Administrators may delegate only permissions they possess and are authorized to delegate.
- Role changes must be audited.
- Revoked assignments must cease authorizing protected operations.
- Role changes must not silently change formal membership status.
- High-impact operations must follow the applicable approval policy.

# 7. Frontend Specifications

A dedicated Frontend Specifications document is mandatory. Frontend requirements must not be treated as incidental details of the general architecture.

## 7.1 Technology

The frontend uses:

- Next.js.
- TypeScript.
- Responsive web layouts.
- Progressive Web App capabilities.
- Tailwind CSS and accessible Radix UI primitives, subject to final dependency validation.
- Versioned REST/JSON communication with the NestJS API.
- Shared contracts where technically compatible with the backend's validation and OpenAPI approach.

The frontend must never connect directly to PostgreSQL.

## 7.2 Application organization

The frontend specification must cover:

- Public pages and authentication.
- Authenticated application layouts.
- Organization selection and switching.
- Role-aware navigation.
- Membership and transfer workflows.
- Attendance.
- Events and ministries.
- Communications and notifications.
- Subscription administration.
- Platform administration.
- Authorized support tools.
- Shared components and design tokens.
- Route protection and API error handling.

## 7.3 State management

The implementation must distinguish server state, UI state, form state and authentication/organization context.

Server data must be refreshed or invalidated when permissions, organization context or relevant records change.

Stale asynchronous responses must not overwrite data belonging to a newly selected organization.

## 7.4 Forms and user feedback

Forms must support:

- Client-side validation for usability.
- Authoritative server-side validation.
- Accessible field labels and errors.
- Loading and submission states.
- Duplicate-submission protection where necessary.
- Safe retry behavior.
- Confirmation for consequential operations.
- Clear success and failure messages.
- Unsaved-change handling where appropriate.

## 7.5 Frontend security

- Do not store sensitive authentication material in browser-accessible persistent storage.
- Use the approved session mechanism.
- Enforce authorization on the backend for every protected operation.
- Handle session expiry and revocation safely.
- Clear or invalidate organization-specific client data when switching contexts.
- Avoid unsafe rendering of untrusted content.
- Do not expose secrets or internal errors to clients.
- Apply appropriate CSRF protections where cookie-based authentication requires them.
- Do not cache sensitive records for offline use without an explicit security design and justification.

## 7.6 Accessibility and responsive behavior

Target WCAG 2.2 AA where applicable.

The UI/UX specification must address keyboard navigation, focus handling, accessible labels, contrast, responsive layouts, forms, tables, dialogs and error states.

The PWA must not expose sensitive data through unsafe offline caching.

## 7.7 Future mobile support

The backend API and authorization model must support a future React Native application without requiring a separate implementation of core business rules.

The mobile application will use the same authoritative backend, organization boundaries and permission policies.

# 8. Authentication and Session Security

## 8.1 Password policy

- Minimum 15 characters for password-only authentication.
- Support a maximum password length of at least 64 characters.
- Permit spaces and broad character sets.
- Block commonly used and compromised passwords.
- Avoid arbitrary composition rules and routine forced password changes.
- Use a maintained Argon2id implementation with parameters calibrated to the deployment environment.
- Rehash passwords following successful authentication when parameters require updating.
- Never log passwords or silently truncate them.

## 8.2 Email verification

Registration creates a pending account with a password hash and an unverified
email. The account becomes active, and sign-in is allowed, only after the
recipient consumes a valid email verification link. Email verification does
not grant organization access, membership, identity beyond control of the
address, or administrative authority.

Verification tokens must be single-use, expiring and protected against abuse.

Email verification does not establish church membership, identity beyond the verified address or administrative authority.

## 8.3 Sign-in identifier

Verified email is the initial sign-in identifier.

Telephone numbers are optional contact details and cannot be used as sign-in or recovery identifiers until a separate verification and account-control design is approved.

Changing an email address requires verification of the new address.

## 8.4 Failed-login protection

Use progressive rate limiting across relevant account and network sources, generic authentication errors, monitoring and stronger recovery protections.

Permanent account lockout must not occur solely because of repeated failed login attempts.

## 8.5 Sessions

Use revocable server-managed sessions.

These starting points were confirmed by DEC-105 (2026-12-01); the strictest role a person holds decides:

| User category | Idle timeout | Absolute lifetime |
|---|---:|---:|
| Ordinary member | 30 minutes | 7 days |
| Church or ministry administrator | 30 minutes | 12 hours |
| Privileged administrator or finance approver | 15 minutes | 8 hours |

Logout must invalidate the session server-side.

Security-sensitive events must trigger appropriate session revocation or reauthentication.

Cookies must use appropriate Secure, HttpOnly and SameSite settings, with CSRF protection where applicable.

## 8.6 Multifactor authentication

Mandatory MFA applies to privileged users, including platform administrators, designated church administrators and other high-impact roles.

The initial method is TOTP authenticator applications.

Enrollment, recovery, reauthentication and session revocation must be implemented securely. Recovery must not become an easy bypass around MFA.

Ordinary members are not required to use MFA in the MVP.

# 9. Audit, Logging and Concurrency

## 9.1 Business audit

Use a dedicated, protected business audit trail.

- Capture consequential business changes.
- Restrict ordinary application permissions over audit records.
- Capture events reliably, transactionally where feasible, or through a transactional outbox.
- Define retention by event category.
- Avoid storing passwords, tokens and unnecessary sensitive information in audit events.
- Recognize that database-level restrictions do not provide absolute immutability against sufficiently privileged database operators.

Tamper-evident external audit storage may be considered later.

## 9.2 Operational logging

- Use structured, data-minimizing logs.
- Separate operational logs from business audit records.
- Redact secrets and sensitive personal information.
- Sanitize untrusted log fields.
- Use correlation identifiers.
- Return safe client errors without exposing stack traces, SQL details or secrets.
- Restrict interactive API documentation in production.

## 9.3 Transaction and concurrency safety

Use database constraints, transactions, idempotency and controlled retries to prevent:

- Duplicate membership operations.
- Conflicting transfers.
- Stale approval decisions.
- Duplicate payment processing.
- Concurrent updates overwriting valid changes.

Long-running external operations should not unnecessarily hold database transactions open.

# 10. Hosting, Data Residency and Disaster Recovery

## 10.1 Initial hosting

The accepted initial direction is a secured VPS for development and controlled pilot, with portability toward managed application hosting and managed PostgreSQL later.

Requirements include:

- PostgreSQL is not publicly exposed.
- Application components are logically separated.
- Secrets and environment configuration are externalized.
- Database migrations are version-controlled.
- Deployment and rollback procedures are documented.
- Backups and restoration are tested.
- Monitoring and access controls are operational.

The VPS must not be approved for real church data until the necessary security and data-residency conditions have been verified.

## 10.2 Data residency

Zambian data-protection requirements are a material design constraint because religious affiliation is sensitive personal data.

Production hosting and processing arrangements must be verified against current law and applicable regulatory requirements before real church data is introduced.

The architecture must not assume that international hosting, email services, backups or monitoring services are automatically permissible.

The exact provider and region remain open pending technical, legal, security and cost validation.

## 10.3 Backup and recovery

Adopt a staged recovery strategy:

**Development**
- Automated database backups.
- Documented restoration procedures.
- Synthetic test data.

**Controlled pilot**
- Encrypted backups stored separately from the primary VPS.
- Backup-failure monitoring.
- Demonstrated restoration.
- Verified compliant storage locations.

**Early production**
- Category-specific retention.
- Improved monitoring.
- Point-in-time recovery where supported and justified.

**Growth**
- More comprehensive disaster recovery and regular recovery exercises.

The proposed recovery targets are RPO 15 minutes and RTO 4 hours. These are planning targets, not guarantees; feasibility must be verified before they become operational commitments.

# 11. Email, Communications and Integrations

## 11.1 Email delivery

Begin with standard mailbox/SMTP delivery during development and the controlled pilot.

Maintain a provider-independent email adapter so that migration to a dedicated transactional provider does not require rewriting business workflows.

Provider selection must consider availability in Zambia, delivery reliability, limits, cost, security and applicable data-protection requirements.

Where applicable, configure SPF, DKIM and DMARC.

## 11.2 MVP communication channels

The MVP supports:

- Announcements.
- In-app notifications.
- Email.

SMS, WhatsApp and push notifications are deferred.

Communications must respect organization scope, recipient permissions and privacy requirements.

Security and account-recovery messages must be distinguished from optional announcements.

## 11.3 Integration controls

External integrations must use controlled adapters, protected credentials, verified webhooks where applicable, replay protection, idempotency and bounded retries.

Long-running work should use a persistent background-job mechanism when justified.

NestJS with BullMQ and Redis remains a candidate requiring validation of deployment complexity, persistence, operational requirements and cost.

# 12. Subscription and Commercial Rules

## 12.1 Initial payment administration

Begin with controlled manual payment verification and subscription administration.

Keep payment records separate from subscription entitlements.

Record and audit activation, suspension and renewal events.

Do not store raw payment-card data.

Future payment automation must include verified webhooks, signature validation, idempotency and reconciliation.

## 12.2 Subscription lifecycle

The proposed state machine is:

`TRIAL → ACTIVE → GRACE_PERIOD → RESTRICTED → CANCELLED`

The implementation must define valid transitions and exceptions.

A configurable grace period will precede restricted access.

Subscription expiry does not automatically authorize deletion of church records.

## 12.3 Plans and entitlements

Use configurable trial and initial plan structures.

Exact pricing, trial duration, usage limits and grace-period length remain open pending commercial validation.

Subscription coverage and payer relationships must remain separate from permissions to access church data.

# 13. Member Self-Service and Data Lifecycle

## 13.1 Member self-service

Members may view their own profile and update approved fields.

Email changes require verification.

Formal membership status, congregation affiliation, official history, organizational roles and permissions remain subject to authorized workflows.

Members cannot grant themselves privileges.

Provide documented processes for applicable access, correction and deletion requests.

## 13.2 Data retention and offboarding

Apply controlled, category-specific retention and offboarding.

- Subscription expiry does not automatically delete records.
- Membership termination does not automatically erase historical records.
- Church separation requires verified authority and controlled data migration or export.
- Permanent deletion follows applicable legal requirements and approved retention policies.
- Backup retention and deletion must be explicitly addressed.
- Export access must be authorized, secure and auditable.
- Retention periods must be verified rather than invented.

# 14. Testing, Release and Support

## 14.1 Release strategy

Adopt three stages:

1. Private technical beta using synthetic data.
2. Controlled church pilot.
3. Wider release.

## 14.2 Release gates

Before real church data is introduced:

- Critical workflows pass.
- Tenant-isolation and authorization tests pass.
- No unresolved critical or high-severity security vulnerabilities remain.
- Privileged MFA and session revocation work correctly.
- Backup restoration is demonstrated.
- Hosting and data-residency arrangements have been verified.
- Monitoring and rollback procedures are tested.

Before wider release:

- Material pilot issues are resolved or formally dispositioned.
- Security and authorization controls have been appropriately reviewed.
- Support and incident response are operational.
- Retention and offboarding procedures are documented.
- Evidence of release readiness is recorded.

## 14.3 Customer support

Adopt structured support with issue tracking and severity classification.

- **P1 — Critical:** Suspected data breach, cross-organization exposure, widespread outage or significant data loss.
- **P2 — High:** Major functionality unavailable or essential workflows significantly disrupted.
- **P3 — Medium:** Limited failure with a reasonable workaround.
- **P4 — Low:** General questions, minor defects and enhancement requests.

Define internal response targets before the pilot.

Support personnel must not receive unrestricted access to church records merely because they are troubleshooting an issue. Exceptional access must be authorized, limited and audited.

# 15. Frontend and API Contract Governance

The frontend and backend specifications must remain aligned.

- API endpoints must document authorization expectations.
- Frontend controls must not be treated as security enforcement.
- Shared contracts must not replace server-side validation.
- API changes must be reviewed for compatibility with the web frontend and future mobile application.
- Errors must have consistent, safe response formats.
- Authentication, authorization and organization context must be tested end to end.
- Frontend routes, data queries, exports and background operations must enforce the same access rules.
- Accessibility and responsive behavior must be tested alongside functional correctness.

# 16. Open Decisions and Validation Register

The following matters remain unresolved and must be tracked explicitly.

| ID | Outstanding matter | Required action |
|---|---|---|
| OPEN-01 | Production hosting provider and region | Verify data residency, security, backups, availability and cost. |
| OPEN-02 | Legal interpretation of applicable data-protection requirements | Obtain qualified legal/regulatory verification before production use. |
| OPEN-03 | Email provider | Compare delivery, security, availability in Zambia and cost. |
| OPEN-04 | Payment provider for future automation | Validate supported payment methods, fees, settlement, APIs and compliance. |
| OPEN-05 | Trial duration, pricing and plan limits | Validate commercially with target churches. |
| OPEN-06 | Subscription grace-period duration | Establish a configurable default after commercial review. |
| OPEN-07 | Retention periods by data category | Verify applicable legal requirements and operational needs. |
| OPEN-08 | Final membership state-transition specification | Define valid transitions, actors and audit events. |
| OPEN-09 | Transfer deadlines and escalation periods | Define configurable governance-aware defaults. |
| OPEN-10 | Session timeout values | Validate usability and security before production. |
| OPEN-11 | RPO/RTO feasibility | Test backup, restoration and hosting capabilities. |
| OPEN-12 | Background-job infrastructure | Validate whether Redis/BullMQ is justified for the MVP. |
| OPEN-13 | Shared contract and validation libraries | Verify interoperability with NestJS, OpenAPI and frontend tooling. |
| OPEN-14 | Support response targets and operating hours | Establish realistic internal targets before the pilot. |
| OPEN-15 | Performance and capacity targets | Derive from expected workload and measured tests. |
| OPEN-16 | Final UI design system and component inventory | Complete the dedicated frontend and UI/UX specifications. |
| OPEN-17 | MVP privacy notices and operational procedures | Prepare and review before onboarding real churches. |

These open items should not all block early development. However, legal and security prerequisites must block the introduction of real church data where necessary.

# 17. Documentation Deliverables

The approved documentation structure is:

1. Master Design Decisions Register.
2. Product Requirements and MVP Scope.
3. Technical Foundation Design.
4. Logical Database Design.
5. Authorization and Role Matrix.
6. Organization, Membership and Transfer Workflows.
7. **Frontend Specifications.**
8. UI/UX Design Specification.
9. Subscription and Commercial Specification.
10. Security and Data Protection Design.
11. Testing, Deployment, Pilot and Release Plan.
12. Prioritized Implementation Backlog.

Every document must use consistent terminology, identify dependencies and distinguish accepted decisions from proposals.

Implementation requirements should be traceable to their source decisions and acceptance tests.

# 18. Implementation Principles

The following principles govern subsequent development:

1. Security and tenant isolation are architectural requirements, not optional enhancements.
2. The backend is authoritative for business rules and authorization.
3. Organizational hierarchy does not imply unrestricted access.
4. Sensitive data is minimized, protected and retained only under justified policies.
5. Critical operations must be transactional, auditable and safe under retries and concurrency.
6. Infrastructure must remain proportionate to the MVP.
7. The frontend must be accessible, responsive and consistent with backend contracts.
8. Testing must provide evidence of correctness, not merely successful execution.
9. Deferred features must not silently enter MVP scope.
10. Unresolved decisions must be documented and validated rather than filled with unsupported assumptions.

---

**End of Master Design Decisions Register v1.0**