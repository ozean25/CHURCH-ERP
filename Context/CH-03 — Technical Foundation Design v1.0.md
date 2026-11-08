# CHURCH ERP
## Technical Foundation Design

**Document ID:** CH-03  
**Version:** 1.0  
**Status:** Design baseline — subject to the validation items identified in this document  
**Project:** Church ERP SaaS  
**Initial market:** Zambia  
**Architecture:** Multi-tenant modular monolith  
**Primary clients:** Responsive web application and installable PWA  
**Future client:** React Native mobile application

---

# 1. Purpose

This document defines the technical foundation for Church ERP.

It establishes the application architecture, technology stack, module boundaries, API conventions, security requirements, data access strategy, deployment model and engineering standards needed to begin implementation.

It must be read alongside:

- CH-01: Master Design Decisions Register.
- CH-02: Product Requirements and MVP Scope.
- CH-04: Logical Database Design.
- CH-05: Authorization and Role Matrix.
- CH-06: Organization, Membership and Transfer Workflows.
- CH-07: Frontend Specifications.
- CH-08: UI/UX Design Specification.
- CH-10: Security and Data Protection Design.
- CH-11: Testing, Deployment, Pilot and Release Plan.

Where this document defines a technical mechanism, the related business and security requirements remain authoritative.

# 2. Architecture Objectives

The architecture must satisfy the following objectives.

## 2.1 Functional objectives

- Support independent churches, multi-branch churches and denominations with different governance arrangements.
- Support users with authorized assignments across multiple organizations.
- Provide consistent business rules across web and future mobile clients.
- Support membership, attendance, events, ministries, communications and subscription administration.
- Allow future modules, including church financial management, to be introduced without redesigning the entire platform.

## 2.2 Security objectives

- Prevent unauthorized access between organizations.
- Enforce permissions on the server for every protected operation.
- Protect sensitive membership and religious-affiliation information.
- Require MFA for privileged users.
- Maintain accountable records of consequential business actions.
- Protect credentials, sessions, uploaded files, backups and integration secrets.
- Support secure incident response and recovery.

## 2.3 Operational objectives

- Keep initial infrastructure affordable and manageable.
- Avoid premature microservices and unnecessary distributed-system complexity.
- Support repeatable deployment and database migration.
- Make backup restoration demonstrable.
- Allow future migration from a VPS to suitable managed services.
- Establish automated quality checks before real church data is introduced.

# 3. High-Level Architecture

## 3.1 Logical architecture

The initial platform will consist of the following components:

1. Next.js web application.
2. NestJS API.
3. PostgreSQL database.
4. Background-job processing where required.
5. Email delivery integration.
6. Private object storage for uploaded files when file uploads are introduced.
7. Monitoring, logging and backup facilities.
8. External payment integration in a later stage.

The initial deployment may use one secured VPS, but the components must remain logically separated.

### Logical request flow

```text
Church Members and Administrators
                 |
                 v
       Next.js Web Application
                 |
        HTTPS / Versioned API
                 |
                 v
          NestJS Backend
                 |
      +----------+-----------+
      |          |           |
      v          v           v
  Identity    Business    Integration
  and Access  Modules     Adapters
      |          |           |
      +----------+-----------+
                 |
                 v
          Data Access Layer
                 |
                 v
            PostgreSQL
                 
Additional infrastructure:
- Background jobs
- Email delivery
- Private file storage
- Monitoring and operational logs
- Encrypted backups
```

This diagram represents logical responsibilities, not a requirement to deploy every component on a separate server.

## 3.2 Architectural style

Use a **modular monolith**.

The backend is deployed as one application but organized into well-defined business modules with controlled dependencies.

This approach is appropriate because the MVP requires strong transactional consistency, manageable deployment and low operational overhead.

Microservices are not justified merely because the product has multiple modules.

A future extraction should require evidence of a specific scaling, reliability, security or organizational need.

# 4. Technology Stack

| Layer | Technology | Status |
|---|---|---|
| Web frontend | Next.js | Accepted |
| Frontend language | TypeScript | Accepted |
| Backend framework | NestJS | Accepted |
| Backend language | TypeScript | Accepted |
| Database | PostgreSQL | Accepted |
| ORM | Prisma | Provisionally selected |
| API style | REST/JSON | Accepted |
| API documentation | OpenAPI with NestJS integration | Accepted direction |
| Styling | Tailwind CSS | Provisionally selected |
| Accessible UI primitives | Radix UI | Provisionally selected |
| Web application model | Responsive PWA | Accepted |
| Future mobile application | React Native + Expo + TypeScript | Accepted |
| Background jobs | NestJS integration with a persistent queue | Requires validation |
| Queue technology | BullMQ and Redis candidate | Requires validation |
| Initial hosting | Secured VPS | Accepted, subject to security assessment |
| Initial email delivery | Standard mailbox/SMTP | Accepted |
| Future email delivery | Dedicated transactional provider | Planned |
| Church finance | Separate future module | Excluded from MVP |

### Technology selection rule

A technology is not considered approved merely because it appears in a table.

Provisionally selected technologies must be validated against:

- Compatibility with the selected framework versions.
- Security maintenance and supported release status.
- Operational complexity.
- Deployment requirements.
- Cost and availability.
- Testing and migration requirements.
- Long-term maintainability.

Pin compatible dependency versions and commit the relevant lockfiles.

# 5. Repository and Monorepo Structure

Use a monorepo to keep the web application, API, shared contracts and documentation coordinated.

The proposed structure is:

```text
church-erp/
│
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   ├── lib/
│   │   │   ├── hooks/
│   │   │   └── styles/
│   │   └── tests/
│   │
│   └── api/
│       ├── src/
│       │   ├── modules/
│       │   ├── common/
│       │   ├── config/
│       │   ├── database/
│       │   ├── integrations/
│       │   └── main.ts
│       └── tests/
│
├── packages/
│   ├── contracts/
│   ├── config/
│   └── shared-types/
│
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│
├── docs/
│   ├── decisions/
│   ├── architecture/
│   ├── database/
│   ├── frontend/
│   ├── security/
│   ├── workflows/
│   └── operations/
│
├── scripts/
├── infrastructure/
├── .env.example
├── .gitignore
├── README.md
└── package.json
```

This is a proposed starting structure, not a requirement to create every directory before it is needed.

The final Prisma location must be reconciled with the selected Prisma version and migration tooling.

## 5.1 Repository rules

- Keep frontend and backend dependencies appropriately separated.
- Share API contracts and genuinely reusable types.
- Do not share sensitive business logic by duplicating backend rules in the frontend.
- Keep secrets and environment-specific configuration out of source control.
- Commit dependency lockfiles.
- Use protected branches and code review appropriate to the project's development capacity.
- Keep generated files and build artifacts out of source control unless explicitly required.
- Document setup, testing, migrations, deployment and recovery.

# 6. Backend Module Boundaries

The NestJS application should be organized by business capability.

The proposed initial modules are:

| Module | Responsibilities |
|---|---|
| Identity | Accounts, authentication, verification, password recovery and sessions |
| Access Control | Roles, permissions, assignments and authorization policies |
| Organizations | Tenants, organizations, congregations, branches and hierarchy |
| People | Person records and identity relationships |
| Membership | Membership lifecycle, verification and status |
| Transfers | Transfer requests, approvals, notifications and history |
| Attendance | Attendance sessions and attendance records |
| Events | Event creation, registration where required and event records |
| Ministries | Departments, ministry membership and assignments |
| Communications | Announcements, recipients and publishing rules |
| Notifications | In-app notifications and notification preferences |
| Email Integration | Email templates, delivery and provider adapters |
| Subscriptions | Plans, trials, subscription states and entitlements |
| Payments | Manual payment records and verification |
| Reporting | Authorized operational reports and exports |
| Audit | Business audit events and audit access controls |
| Files | Upload authorization, file metadata and download controls |
| Platform Administration | Platform-level operations and controlled support |
| Background Jobs | Asynchronous processing and retry handling |

These modules do not require separate deployments.

## 6.1 Module dependency rules

1. Controllers handle transport concerns and delegate to application services.
2. Application services coordinate business workflows.
3. Domain rules enforce valid business transitions and invariants.
4. Data access components perform authorized persistence operations.
5. Integration adapters isolate external services.
6. Cross-module operations use explicit interfaces rather than unrestricted access to another module's internals.
7. Circular module dependencies should be avoided.
8. Security-critical decisions must not be implemented solely in frontend components.

# 7. API Design

## 7.1 API conventions

Use a versioned API namespace:

```text
/api/v1
```

Illustrative endpoint patterns include:

```text
POST   /api/v1/auth/login
POST   /api/v1/auth/logout
POST   /api/v1/auth/verify-email

GET    /api/v1/organizations
GET    /api/v1/organizations/:organizationId

GET    /api/v1/members
POST   /api/v1/members
GET    /api/v1/members/:memberId
PATCH  /api/v1/members/:memberId

POST   /api/v1/transfers
GET    /api/v1/transfers/:transferId
POST   /api/v1/transfers/:transferId/accept
POST   /api/v1/transfers/:transferId/reject

GET    /api/v1/attendance/sessions
POST   /api/v1/attendance/sessions

GET    /api/v1/events
POST   /api/v1/events

GET    /api/v1/announcements
POST   /api/v1/announcements

GET    /api/v1/subscriptions/current
GET    /api/v1/notifications
```

These are illustrative routes. Their final names, request schemas, response schemas and authorization rules must be specified in the API contract.

## 7.2 API requirements

- Use consistent request and response formats.
- Validate request bodies, query parameters and path parameters.
- Apply authentication and authorization guards to protected operations.
- Scope data access to verified organization assignments.
- Use pagination for potentially large result sets.
- Apply filters and sorting through explicitly supported parameters.
- Return appropriate HTTP status codes.
- Avoid leaking internal exception details.
- Generate and maintain OpenAPI documentation.
- Test critical endpoints for both authorized and unauthorized access.
- Document idempotency requirements for operations that may be retried.

## 7.3 Error responses

Use a consistent error structure, for example:

```json
{
  "statusCode": 403,
  "code": "ACCESS_DENIED",
  "message": "You are not authorized to perform this action.",
  "requestId": "correlation-id"
}
```

This is an illustrative contract.

The API must not expose stack traces, database details, credentials, internal tokens or sensitive information in error responses.

Authentication and recovery responses must avoid unnecessarily revealing whether a particular account exists.

## 7.4 API contracts and validation

OpenAPI should document the externally visible API.

A shared contracts package may provide reusable request and response types, but TypeScript types alone do not validate untrusted runtime input.

The implementation must establish a validated strategy for:

- Runtime input validation.
- API schema generation.
- Frontend type generation or sharing.
- Contract tests.
- Backward-compatible API changes.

The final choice must avoid maintaining multiple conflicting definitions of the same API contract.

# 8. Authentication and Session Architecture

## 8.1 Authentication baseline

The initial web application will use:

- Verified email as the sign-in identifier.
- Password authentication.
- Secure password hashing using Argon2id.
- Email verification.
- Password recovery.
- Server-managed, revocable sessions.
- Mandatory TOTP MFA for privileged users.

Persist web sessions in PostgreSQL. Generate opaque, cryptographically secure session tokens and store only their SHA-256 digests in `UserSession`; return the raw token only to the authentication handler that establishes the session.

The session service enforces server-side revocation, an idle timeout and an absolute lifetime. The caller must supply an explicit lifetime policy; the proposed user-category durations remain subject to validation before production.

The web API establishes sessions with a `SameSite=Lax` HttpOnly cookie scoped to `/api/v1`, enables `Secure` in production, and returns a session-bound CSRF token for state-changing requests. Authenticated routes validate the opaque cookie against the PostgreSQL session store; tenant context remains separate and cannot be inferred from authentication alone.

## 8.2 Web session requirements

For a cookie-based session implementation:

- Session identifiers must be generated securely.
- Persist only a one-way digest of the opaque session identifier.
- Session cookies must use appropriate Secure, HttpOnly and SameSite attributes.
- Session identifiers must be rotated after relevant authentication or privilege changes.
- Logout must invalidate the server-side session.
- Session expiration and revocation must be enforced by the server.
- Sensitive operations must require appropriate reauthentication.
- CSRF defenses must be implemented where applicable.
- State-changing cookie-authenticated requests must validate the configured `Origin`, CSRF cookie and session-bound CSRF header.
- Tokens and session identifiers must not be written to application logs.

The proposed session timeouts in the Master Design Decisions Register must be validated before production.

## 8.3 Future mobile authentication

The future React Native application must use a deliberately designed mobile authentication flow.

It must not simply copy browser-cookie assumptions into a mobile environment.

Mobile credentials must be stored using appropriate operating-system-protected storage. Refresh-token rotation, revocation, device compromise considerations and session lifecycle must be specified before mobile implementation.

# 9. Tenant Isolation and Data Access

Tenant isolation is a core architectural requirement.

## 9.1 Authorization sequence

For every protected request, the backend must:

1. Authenticate the caller.
2. Load or validate the current session and security state.
3. Resolve the requested organization context.
4. Verify an active assignment and the required permissions.
5. Check any additional business-specific restrictions.
6. Execute an organization-scoped operation.
7. Record the required audit event.
8. Return only authorized data.

The sequence is conceptual. Actual implementation may combine steps where correctness is preserved.

## 9.2 Organization-scoped queries

Organization context must come from verified server-side authorization, not blind trust in a request parameter.

A route such as:

```text
GET /api/v1/members/:memberId
```

must not return a member merely because the identifier exists.

The service must establish that the requested member belongs to an organization the caller is authorized to access and that the caller has the relevant permission.

## 9.3 PostgreSQL row-level security

RLS is intended as defense in depth.

If used:

- Tenant policies must be explicit.
- The application database role must not have privileges that bypass the intended policies.
- Tenant context must be set safely for the relevant transaction.
- Connection pooling must not allow tenant context to leak between requests.
- Missing context must fail closed.
- Background jobs and administrative operations must use appropriately scoped database access.
- Automated tests must verify both allowed and denied access.

The exact RLS strategy must be reconciled with Prisma's transaction and connection-management behavior before implementation.

## 9.4 Cross-organization workflows

Transfers, duplicate reviews and organizational separation may require interactions across organization boundaries.

These must use dedicated workflows with explicit permissions and minimal data disclosure.

Do not disable tenant protection broadly to make a cross-organization workflow easier to implement.

# 10. Database and Transaction Strategy

PostgreSQL is the authoritative persistence layer.

## 10.1 Data integrity

Use:

- Primary keys.
- Foreign keys.
- Unique constraints.
- Check constraints where appropriate.
- Appropriate indexes.
- Transactions for related changes.
- Explicit concurrency controls for conflicting operations.

Business rules that must remain true regardless of the calling client should be enforced in the backend and, where suitable, in database constraints.

## 10.2 Money and dates

For future monetary values, use exact decimal or integer minor-unit representations rather than binary floating-point arithmetic.

For dates and times:

- Store instants using timezone-aware database types such as `timestamptz`.
- Store relevant IANA timezone identifiers separately.
- Represent date-only concepts separately from timestamps.
- Convert timestamps for display according to the relevant organizational or user timezone.

## 10.3 Prisma and migrations

If Prisma is retained:

- Version-control the Prisma schema and migrations.
- Review generated migrations before applying them to production.
- Test migrations against representative data.
- Back up before high-risk migrations.
- Use expand-and-contract techniques for risky schema changes where necessary.
- Avoid destructive production migrations without a tested recovery plan.
- Document how schema changes affect running application versions.

The database design must explicitly account for tenant constraints, relationship ownership and the requirements of RLS.

# 11. Background Jobs and Asynchronous Work

Background processing may be needed for:

- Email delivery.
- Bulk announcements.
- Notification delivery.
- Report generation.
- Large exports.
- File scanning.
- Retention and cleanup tasks.
- Backup monitoring and operational tasks.

## 11.1 Job requirements

Where background jobs are introduced, they must support:

- Persistent job state.
- Bounded retries and backoff.
- Idempotent execution where practical.
- Failure tracking.
- Controlled replay.
- Monitoring and alerting.
- Explicit organization scope.
- Safe handling of sensitive payloads.

Jobs must not assume that the user who initiated them still has authorization when the job executes.

The implementation must define whether authorization is checked at initiation, execution or both, depending on the operation.

## 11.2 Queue decision

BullMQ with Redis remains a candidate, not a final requirement.

Before introducing it, validate the actual need for asynchronous processing and whether its additional operational burden is justified.

For important database changes that must reliably trigger asynchronous work, consider a transactional outbox pattern to avoid losing events between a database commit and job publication.

# 12. Email and External Integrations

## 12.1 Email adapter

Business modules should request email delivery through an internal interface rather than directly depending on a particular provider.

The adapter should support:

- Template selection.
- Safe variable substitution.
- Delivery requests.
- Provider error handling.
- Delivery status tracking where available.
- Bounded retries.
- Rate limiting.
- Correlation with the originating business operation.

## 12.2 Email security

- Protect provider credentials.
- Avoid logging verification and recovery tokens.
- Use single-use, expiring verification tokens.
- Rate-limit verification and recovery requests.
- Monitor delivery failures and abuse.
- Configure SPF, DKIM and DMARC where applicable.
- Verify the provider's processing and storage arrangements against the applicable data-protection requirements.

## 12.3 Future payment integration

The initial payment administration model is manual verification.

Future payment automation must use an adapter and include:

- Verified webhook signatures.
- Replay protection.
- Idempotent event processing.
- Reconciliation.
- Audit records.
- Separation between payment confirmation and subscription entitlement changes.

Raw payment-card data must not be stored by Church ERP.

# 13. File and Document Handling

When file uploads are implemented, the file subsystem must provide:

- Server-side authorization.
- File-size limits.
- Allowed file types.
- Content validation rather than reliance on file extensions alone.
- Malware scanning where feasible.
- Quarantine or rejection when required scanning cannot be completed safely.
- Private object storage.
- Authenticated and authorized downloads.
- Retention and deletion controls.
- Audit events for consequential file operations.

Files must not be exposed through predictable public URLs merely because they have been uploaded successfully.

Storage-provider selection remains subject to data-residency, security, cost and operational validation.

# 14. Frontend Integration Requirements

The frontend is a separate application responsibility but must conform to the API and security contracts.

The frontend must:

- Consume the versioned API.
- Use validated request and response contracts.
- Respect server-side authorization.
- Handle session expiry and revoked permissions.
- Clear or invalidate organization-specific caches on context changes.
- Avoid exposing secrets.
- Provide accessible loading, empty, success and error states.
- Support responsive layouts and the agreed accessibility target.
- Avoid unsafe local caching of sensitive data.

The dedicated CH-07 Frontend Specifications document must define routing, application structure, component boundaries, forms, state management, API client behavior, design-system implementation and frontend testing.

The UI/UX document defines user experience and visual behavior; it does not replace the engineering specification.

# 15. Observability and Operations

The initial deployment must provide sufficient visibility to diagnose problems and respond to incidents.

## 15.1 Required capabilities

- Application health checks.
- Database connectivity checks.
- Structured logs.
- Correlation identifiers.
- Error and failure monitoring.
- Resource monitoring.
- Backup-job monitoring.
- Email and background-job failure visibility where applicable.
- Alerts for significant operational and security events.

## 15.2 Logging restrictions

Do not log:

- Passwords.
- Session identifiers.
- Access or refresh tokens.
- Verification and password-reset tokens.
- Secrets or provider credentials.
- Payment credentials.
- Unnecessary membership, pastoral or other sensitive personal information.

Business audit records and diagnostic logs must remain separate.

Monitoring and log storage locations must be reviewed for data-protection compliance before real church data is introduced.

# 16. Deployment Architecture

## 16.1 Initial environment

The initial strategy is a secured VPS for development and controlled pilot, subject to the security and data-residency requirements.

The production topology must keep PostgreSQL private and prevent direct public database access.

Public traffic should enter through an appropriately configured HTTPS endpoint, reverse proxy or equivalent controlled ingress.

Administrative access must use secure, restricted channels.

## 16.2 Environment separation

Maintain separate configuration and credentials for:

- Local development.
- Automated testing.
- Private technical beta.
- Controlled pilot.
- Wider production release.

Production credentials must never be reused in development.

Synthetic data must be used in development and automated testing.

## 16.3 Deployment controls

- Validate environment configuration at startup.
- Apply database migrations through a controlled process.
- Build reproducible application artifacts.
- Perform dependency and security checks.
- Use health checks before declaring deployment success.
- Maintain a documented rollback process.
- Back up before high-risk database changes.
- Verify critical workflows after deployment.

## 16.4 Portability

To support future migration:

- Keep application configuration externalized.
- Keep database migrations version-controlled.
- Avoid unnecessary dependence on provider-specific APIs.
- Document object-storage and queue dependencies.
- Keep backup and restoration procedures portable where practical.
- Test the migration process rather than assuming portability from architecture diagrams.

# 17. Security Engineering Standards

The implementation must use a secure development lifecycle proportionate to the sensitivity of the system.

Minimum controls include:

1. Dependency vulnerability checks.
2. Secret detection.
3. Static analysis appropriate to the stack.
4. Automated tests for authorization boundaries.
5. Review of security-sensitive changes.
6. Protected production configuration.
7. Safe error handling.
8. Rate limiting and abuse protection.
9. Controlled database migrations.
10. Backup and restoration testing.
11. Security-focused release gates.
12. Documented incident response.

No release may proceed with an unresolved critical or high-severity security vulnerability under the agreed release policy.

Security testing must include attempts to access unauthorized organizations, manipulate identifiers, replay consequential operations and misuse revoked sessions.

# 18. Testing Strategy

The testing strategy must cover the following layers.

| Test layer | Primary purpose |
|---|---|
| Unit tests | Validate domain rules and isolated logic |
| Integration tests | Validate module interactions and persistence |
| API tests | Validate contracts, authentication and authorization |
| Database tests | Validate constraints, transactions and tenant isolation |
| Component tests | Validate frontend behavior |
| End-to-end tests | Validate critical user journeys |
| Security tests | Identify access-control and application vulnerabilities |
| Recovery tests | Demonstrate backup restoration |
| Accessibility tests | Validate accessibility requirements |
| Performance tests | Measure behavior under representative workloads |

High-priority end-to-end workflows include:

- Registration, email verification and sign-in.
- Privileged MFA.
- Church setup and administrator assignment.
- Membership registration and approval.
- Membership transfer.
- Attendance recording.
- Event and ministry management.
- Announcement publishing and notification delivery.
- Subscription activation and restriction.
- Organization switching.
- Permission revocation.
- Authorized data export.
- Backup restoration.

# 19. Future Financial Module

Church financial management remains outside the MVP.

The architecture should nevertheless allow a future finance module to be introduced with explicit boundaries for:

- Income and expense records.
- Funds and categories.
- Financial attachments.
- Reports.
- Approval workflows.
- Financial audit events.
- Segregation of duties.

A later finance design must specify the financial data model, transaction semantics, approval requirements, reconciliation and audit controls before implementation.

The existence of Treasurer and Finance Approver roles does not authorize the MVP to expose unfinished financial functionality.

# 20. Engineering Workflow

The implementation workflow should be incremental.

For each feature:

1. Confirm the requirement and acceptance criteria.
2. Confirm the relevant business rules and permissions.
3. Update the database design if necessary.
4. Define or update the API contract.
5. Implement backend behavior and tests.
6. Implement frontend behavior and tests.
7. Verify authorization and tenant isolation.
8. Review logs, audit events and error handling.
9. Run the relevant regression suite.
10. Update documentation and the implementation backlog.

Security-sensitive changes require additional review.

Do not implement entire modules without validating their contracts and workflows first.

# 21. Technical Validation Register

The following items require resolution before the affected capabilities are implemented or released.

| ID | Item | Required validation |
|---|---|---|
| TF-01 | Production hosting provider and region | Data residency, security, availability, cost and recovery |
| TF-02 | Applicable legal requirements | Qualified legal/regulatory verification before real-data processing |
| TF-03 | Prisma and RLS integration | Transaction handling, connection pooling and fail-closed tenant context |
| TF-04 | Session implementation | Secure web sessions, revocation, CSRF and mobile compatibility |
| TF-05 | API contracts | OpenAPI generation, runtime validation and shared-type strategy |
| TF-06 | Frontend dependency stack | Compatibility, maintenance, security and accessibility |
| TF-07 | Background-job infrastructure | Workload justification, persistence, retries and operational burden |
| TF-08 | Email provider | Delivery, data handling, security and cost |
| TF-09 | File storage | Privacy, access control, scanning, retention and residency |
| TF-10 | Payment provider | Supported methods, integration, settlement, reconciliation and compliance |
| TF-11 | Monitoring and log storage | Security, alerting, retention and data-residency implications |
| TF-12 | Recovery objectives | Demonstrated feasibility of proposed RPO and RTO |

# 22. Technical Acceptance Criteria

The technical foundation is ready for implementation when:

- The repository structure and module boundaries are documented.
- The chosen dependency versions are compatible and supportable.
- The database design and migration approach are agreed.
- The session and authentication mechanism is specified.
- Tenant authorization and database isolation strategies are testable.
- API validation and documentation approaches are agreed.
- Environment and secret-management procedures are defined.
- The initial deployment and rollback processes are documented.
- Automated test and security-check pipelines are established.
- Hosting and data-residency prerequisites are verified before real-data use.
- The frontend specification aligns with the API and authorization design.

**Completion does not mean all future providers or deferred features must be selected.** Decisions may remain open where they do not block the next implementation stage, provided the dependencies are explicit and the architecture supports later resolution.

---

**End of CH-03 — Technical Foundation Design v1.0**