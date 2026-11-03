# CHURCH ERP
## Product Requirements and MVP Scope

**Document ID:** CH-02  
**Version:** 1.0  
**Status:** Proposed planning baseline  
**Initial market:** Zambia  
**Product model:** Commercial, multi-tenant Church ERP SaaS  
**Technology direction:** Next.js, TypeScript, NestJS, PostgreSQL, modular monolith, PWA

## 1. Purpose

This document defines the product vision, target users, core requirements, MVP boundary, acceptance expectations, and deferred capabilities for CHURCH ERP.

It is intended to establish what the first release must accomplish without prematurely committing to unvalidated commercial terms, third-party providers, or future modules.

The MVP scope is aligned with the existing Church ERP Product Requirements Document and the decisions recorded in CH-01.

## 2. Product Vision

Build a dependable and accessible digital operating platform that helps churches manage essential administration in one coherent system while respecting church governance, member privacy, organizational independence, and accountability.

The initial product will focus on Zambia and independent local churches, with an architecture that can support multi-branch churches, denominations, and more complex organizational structures as the product develops.

## 3. Product Objectives

- Reduce fragmented church administration.
- Provide reliable membership records and membership workflows.
- Support attendance, events, ministries, and member communications.
- Support different church governance models without hard-coding one denomination's structure.
- Provide scoped permissions and auditable administrative actions.
- Support recurring SaaS subscriptions without confusing payment authority with access to church data.
- Establish a secure technical foundation for future mobile applications and additional ERP modules.

## 4. Target Users

### 4.1 Initial customer profile

Independent local churches in Zambia are the initial target market. Multi-branch organizations and denominational structures remain important design and expansion requirements.

### 4.2 User categories

| User category | Primary needs |
|---|---|
| Platform administrator | Operate the service, manage platform-level configuration, and handle authorized support tasks |
| Church/organization administrator | Configure an organization, manage authorized assignments, and oversee operations |
| Pastor/church leader | Access information and workflows permitted by church responsibilities |
| Membership secretary | Register, verify, search, update, and transfer membership records within authorized scope |
| Ministry leader | Manage assigned ministry activities and permitted participation information |
| Communications officer | Prepare and publish announcements to approved audiences |
| Member | View permitted personal information and receive relevant communications |
| Read-only auditor | Review explicitly authorized records and reports without default write access |
| Subscription administrator | Manage subscription records, payment verification, and entitlement-related operations |

The final executable role-permission matrix is defined through CH-05 and must be reconciled against these workflows.

## 5. Organizational Model

The system must support configurable organizational templates for:

- Independent churches.
- Multi-branch churches.
- Denominational hierarchies.
- Custom organizational structures where justified.

Organizational relationships must be represented separately from permissions.

A parent organization must not automatically receive unrestricted access to subordinate church records. Access must follow explicitly granted scope and authority.

Subscription coverage must also be modeled separately from organizational hierarchy and authorization.

A person may participate in multiple church activities or organizations, but formal primary membership follows the approved membership policy. Participation, visiting, volunteering, ministry service, and event attendance must not automatically be treated as formal membership.

## 6. MVP Scope

### 6.1 Included capabilities

| ID | Capability | Priority | MVP expectation |
|---|---|---|---|
| MVP-001 | Identity and authentication | Must have | Registration, sign-in, sign-out, recovery, session management, and required privileged MFA |
| MVP-002 | Organization management | Must have | Organization setup, profiles, permitted hierarchy, and basic settings |
| MVP-003 | Tenant isolation | Must have; release blocker | Prevent unauthorized cross-organization data access |
| MVP-004 | Roles and permissions | Must have | Backend-enforced, organization-scoped authorization |
| MVP-005 | Audit and compliance foundations | Must have | Protected audit records for sensitive actions |
| MVP-006 | Membership registration | Must have | Self-registration or authorized creation, with pending requests where applicable |
| MVP-007 | Membership verification | Must have | Authorized approval, rejection, and status transitions |
| MVP-008 | Membership identifiers | Must have | Platform person ID and optional church-specific membership number |
| MVP-009 | Membership management | Must have | Search, permitted updates, statuses, and history |
| MVP-010 | Duplicate review | Must have | Multi-signal candidate identification and human review; no automatic merge |
| MVP-011 | Membership transfers | Must have | Authorized workflow, history, approval handling, and concurrency safeguards |
| MVP-012 | Attendance | Must have | Record attendance and produce basic authorized summaries |
| MVP-013 | Events | Must have | Create, update, publish, and manage events |
| MVP-014 | Ministries/departments | Must have | Configure departments and leaders with scoped access |
| MVP-015 | Announcements | Must have | Publish communications to authorized audiences |
| MVP-016 | In-app notifications | Must have | Deliver relevant operational notifications |
| MVP-017 | Email communications | Must have | Account verification, recovery, and approved organization communications |
| MVP-018 | Subscription administration | Must have | Plans, subscription states, manual payment verification, and restrictions |
| MVP-019 | Basic reporting | Must have | Membership, attendance, operational, and subscription reports within authorized scope |
| MVP-020 | Authorized exports | MVP supporting | Controlled exports with appropriate permissions, audit, and secure downloads |
| MVP-021 | Platform operations | Must have | Controlled organization oversight, support access, and operational monitoring |
| MVP-022 | Responsive web/PWA | Must have | Usable on mobile, tablet, and desktop browsers |

The precise stories, permissions, and acceptance criteria for each capability must be derived from the detailed workflow and technical specifications.

### 6.2 Excluded or deferred

| Capability | Scope decision | Reason |
|---|---|---|
| Church financial management | Excluded from MVP | Requires a separate accounting, controls, and financial-workflow specification |
| Payroll | Deferred | Not required for the initial operational release |
| Advanced asset management | Deferred | Additional complexity without a confirmed MVP need |
| Advanced analytics and AI | Deferred | Requires validated use cases and data quality |
| Direct member-to-member messaging | Deferred | Additional privacy, moderation, and abuse-control requirements |
| SMS and WhatsApp integrations | Deferred | Provider and cost validation required |
| Mobile push notifications | Deferred | Requires additional platform and delivery decisions |
| Automated payment collection | Deferred | Manual verification first; provider integration later |
| Dedicated React Native app | Deferred | Web-first delivery; future app will use the shared API |
| Dedicated customer deployments | Deferred | Shared SaaS first; revisit if justified |
| Microservices/Kubernetes | Excluded from initial architecture | Modular monolith is the selected starting approach |

## 7. Functional Requirements

### 7.1 Identity and authentication

The system shall:

- Allow users to register and authenticate securely.
- Support verified email as the initial sign-in identifier.
- Support secure account recovery and session revocation.
- Require MFA for approved privileged roles.
- Prevent authentication success from automatically granting church membership or administrative authority.
- Apply rate limiting and safe error handling to authentication and recovery flows.

### 7.2 Organization management

The system shall:

- Allow authorized users to establish and manage organizations within their permitted scope.
- Support configured organization and congregation relationships.
- Separate organizational hierarchy from authority.
- Allow authorized users to switch between assigned organizations.
- Revalidate authorization whenever the active organization changes.

### 7.3 Membership management

The system shall:

- Support pending membership requests and authorized verification.
- Maintain platform person identifiers and church-specific membership numbers.
- Preserve relevant membership status and transfer history.
- Flag potential duplicate records for human review.
- Distinguish formal membership from other participation relationships.
- Enforce field-level and organization-level access restrictions where required.

### 7.4 Membership transfers

The system shall:

- Support authorized transfer initiation and review.
- Record required approvals, decisions, and history.
- Prevent conflicting concurrent transfers.
- Preserve appropriate source and destination records.
- Limit cross-church information disclosure to the minimum required.
- Provide controlled exception and escalation handling.

Exact approval sequences and deadlines must be configurable where necessary and validated against representative church governance practices.

### 7.5 Attendance, events, and ministries

The system shall:

- Allow authorized users to record attendance for defined gatherings.
- Support basic attendance summaries.
- Allow authorized event creation and management.
- Support configurable ministries or departments and their assigned leaders.
- Restrict information access to what each user's responsibilities require.

### 7.6 Communications

The system shall:

- Support announcements and in-app notifications.
- Support email verification, account recovery, and approved organizational communications.
- Restrict publishing and recipient targeting to authorized audiences.
- Protect recipient privacy.
- Avoid duplicate or uncontrolled delivery when jobs are retried.
- Separate security-critical communications from optional general announcements.

### 7.7 Subscription administration

The system shall:

- Maintain subscription plans and subscription records.
- Support manual payment verification initially.
- Separate payment records from entitlements and access permissions.
- Support configured trials and grace periods if approved.
- Apply approved restrictions without deleting church records.
- Preserve authorized renewal, billing, and recovery paths during restricted access.

Exact prices, plan limits, billing frequency, trial duration, and grace-period length remain subject to commercial validation.

### 7.8 Reporting and exports

The system shall:

- Provide basic reports appropriate to the user's assigned scope.
- Apply authorization and tenant isolation to all report queries.
- Support controlled exports where included in the approved MVP.
- Protect generated files and require authorized downloads.
- Record sensitive export actions where required.

## 8. Non-Functional Requirements

### 8.1 Security

- Enforce backend authorization on every protected operation.
- Prevent unauthorized cross-tenant access.
- Use secure password hashing and server-managed sessions.
- Require MFA for designated privileged roles.
- Protect secrets and credentials.
- Validate all untrusted inputs.
- Apply rate limits and safe error handling.
- Maintain audit records for important actions.
- Review dependencies and security findings before release.

### 8.2 Privacy and data protection

- Collect and process personal data only for defined purposes.
- Limit access according to role, scope, and sensitivity.
- Apply approved retention and deletion rules.
- Restrict exports and cross-organization disclosure.
- Validate applicable Zambian data-protection obligations and hosting requirements before production.

### 8.3 Reliability and recovery

- Maintain automated backups appropriate to the environment.
- Demonstrate database and associated-file restoration before relying on real pilot data.
- Monitor backup failures and application errors.
- Document recovery procedures.
- Establish production recovery objectives based on risk and available infrastructure rather than assuming proposed targets are guaranteed.

### 8.4 Usability and accessibility

- Provide responsive layouts for mobile, tablet, and desktop.
- Provide role-appropriate navigation and dashboards.
- Include loading, empty, error, and permission-denied states.
- Target WCAG 2.2 AA where applicable.
- Validate usability with representative church administrators and members.

### 8.5 Maintainability

- Use a modular monolith with clear module boundaries.
- Version and review database migrations.
- Use documented, versioned APIs.
- Maintain automated tests and reproducible development setup.
- Externalize configuration and secrets.
- Keep future mobile integration possible without duplicating core business logic.

## 9. Subscription and Entitlement Principles

The system must distinguish:

1. Who pays for the subscription.
2. Which organization or organizations the subscription covers.
3. Which features or limits the subscription entitles the organization to use.
4. Which users have authorization to access the organization's data.

These are related but separate concerns.

Payment by a denomination or other organization must not automatically grant access to member records.

A subscription restriction must not delete data, silently alter membership status, or grant new permissions. The exact restricted operations must be specified before implementation.

## 10. Data and Integration Principles

- PostgreSQL is the authoritative data store.
- Tenant-owned records require explicit tenant-scoping controls.
- Cross-tenant transfers and duplicate review must use controlled workflows.
- Dates, timestamps, and money must use consistent representations.
- Background jobs must have bounded retries, safe replay behavior, and appropriate monitoring.
- File uploads require validation and private storage.
- Email and future external integrations should be accessed through provider-independent interfaces where practical.
- Real member data must not be used casually in development or test environments.

## 11. Proposed MVP Acceptance Conditions

The MVP is eligible for a controlled pilot only when:

- Core authentication and account-recovery flows work securely.
- Organization onboarding and switching enforce authorized scope.
- Tenant-isolation tests pass.
- The permission matrix is implemented and tested.
- Membership verification and transfers follow approved workflows.
- Attendance, events, ministries, communications, and subscription administration meet their agreed acceptance criteria.
- Sensitive operations are audited appropriately.
- Backups and restoration have been demonstrated.
- Critical security findings are resolved.
- Hosting and applicable data-protection requirements have been verified.
- Pilot support, monitoring, incident handling, and rollback procedures are documented.

A working demonstration is not sufficient evidence of production readiness.

## 12. Open Decisions

| ID | Decision | Required action |
|---|---|---|
| D-01 | Final MVP boundary | Confirm the precise scope and retain church finance outside the MVP unless formally reconsidered |
| D-02 | Subscription plans and prices | Validate pricing, limits, trial, and billing terms with target customers |
| D-03 | Providers | Validate email, payment, and future communications providers |
| D-04 | Transfer governance | Confirm initiation, approval, deadlines, and escalation |
| D-05 | Cross-church matching | Define matching signals, minimum disclosure, review authority, and consent where applicable |
| D-06 | Offline support | Validate needs using target devices and pilot workflows |
| D-07 | Recovery and retention | Establish feasible recovery, retention, and incident-response targets |
| D-08 | Legal obligations | Obtain appropriate Zambian legal/regulatory validation |

## 13. Delivery Sequence

1. Finalize foundational decisions and engineering standards.
2. Establish the repository, CI, and development environment.
3. Implement and test the database and tenant-isolation foundation.
4. Implement authentication, authorization, and organization management.
5. Implement membership, verification, and transfer workflows.
6. Implement attendance, events, and ministries.
7. Implement communications and subscription administration.
8. Complete reporting, exports, accessibility, and operational readiness.
9. Run the controlled pilot and evaluate release criteria.

## 14. Governing Principle

The first release should prioritize a secure, tenant-isolated product that churches can use reliably for membership and core operations.

Additional modules must not be allowed to compromise data isolation, authorization, auditability, or the delivery of the agreed MVP.