# CHURCH ERP
## CH-10 — Security and Data Protection Design

**Document ID:** CH-10  
**Version:** 1.0  
**Status:** Security design baseline — subject to implementation validation and legal review  
**Product:** Church ERP  
**Initial market:** Zambia  
**Architecture:** Next.js, NestJS, PostgreSQL, Prisma and a modular monolith  
**Dependencies:** CH-01 through CH-09

---

# 1. Purpose

This document establishes the security and data protection requirements for Church ERP.

Church ERP will manage organizational records, member identities, church affiliations, attendance, events, communications and administrative assignments. These records require controls that protect confidentiality, integrity and availability.

The system must also support organizations with different governance structures. An independent church must not gain access to another church's records merely because both use Church ERP. Similarly, a denomination paying for a subordinate church's subscription must not automatically acquire access to that church's membership information.

The security design therefore follows these principles:

1. **Security by design:** Security requirements influence architecture, database design, workflows and user interfaces from the beginning.
2. **Least privilege:** Users receive only the access necessary for their assigned responsibilities.
3. **Default deny:** Access is denied unless explicitly authorized.
4. **Tenant isolation:** Organizational boundaries are enforced throughout the application and its supporting infrastructure.
5. **Defense in depth:** Multiple independent controls protect sensitive operations.
6. **Data minimization:** The platform collects and exposes only information necessary for an approved purpose.
7. **Accountability:** Sensitive actions are auditable.
8. **Secure failure:** Missing authorization, tenant context or required validation must not result in permissive access.
9. **Data preservation:** Security incidents and subscription disputes must not trigger uncontrolled data deletion.
10. **Recoverability:** Backups and recovery procedures must be tested rather than assumed to work.

This document is an engineering baseline, not a certification of compliance or a substitute for qualified legal advice.

# 2. Security Scope

The security baseline applies to:

- User accounts and authentication.
- Organizational and tenant boundaries.
- Role-based authorization.
- Membership and membership transfers.
- Attendance, events and ministries.
- Communications and member engagement.
- Subscription and billing administration.
- APIs and frontend applications.
- Database access and migrations.
- File uploads, exports and downloads.
- Background jobs and notifications.
- External integrations.
- Hosting, backups and deployment.
- Monitoring, audit and incident response.
- Development, testing, pilot and production environments.

It applies to future mobile applications as well as the initial web application.

The mobile application must use the same backend authorization and tenant-isolation rules rather than implementing a separate security model.

# 3. Security Objectives and Threat Model

## 3.1 Assets requiring protection

| Asset | Primary security objective |
|---|---|
| Member identity records | Prevent unauthorized disclosure or modification. |
| Church affiliation and membership status | Prevent unauthorized access, transfer or manipulation. |
| Attendance records | Restrict access and prevent unauthorized changes. |
| Organizational structure | Prevent unauthorized changes to hierarchy and governance relationships. |
| User accounts | Prevent account takeover and privilege escalation. |
| Role assignments | Prevent unauthorized access grants. |
| Subscription and payment records | Prevent fraudulent activation, manipulation and disclosure. |
| Uploaded documents | Prevent unauthorized access, malicious uploads and public exposure. |
| Audit records | Preserve trustworthy evidence of important actions. |
| Authentication secrets | Prevent credential theft and session compromise. |
| Backups | Prevent unauthorized access, destruction or alteration. |
| Application source and deployment credentials | Prevent supply-chain compromise and unauthorized deployment. |
| Communications | Prevent unauthorized publishing and disclosure of recipient information. |

## 3.2 Threat actors

The design must consider:

- External attackers.
- Compromised legitimate accounts.
- Malicious or careless insiders.
- Users attempting to access another church's records.
- Users attempting to obtain excessive administrative privileges.
- Fraudulent payment submissions.
- Attackers exploiting insecure file uploads or APIs.
- Compromised third-party services.
- Malicious or vulnerable software dependencies.
- Accidental administrative errors.
- Infrastructure failure, data corruption and ransomware.

The system must not assume that a request is trustworthy merely because it originates from an authenticated user.

## 3.3 Principal threat scenarios

The minimum threat model includes:

1. A user changes an organization identifier in an API request to access another church.
2. A church administrator attempts to grant themselves platform-level privileges.
3. A denomination administrator accesses member information from a subordinate church without explicit authority.
4. A former employee retains access after their assignment is revoked.
5. An attacker steals a session cookie.
6. A malicious file is uploaded as a member photograph or document.
7. An export URL is shared with an unauthorized person.
8. A payment receipt is reused to activate multiple subscriptions.
9. An expired subscription continues using paid functionality because a cached entitlement is stale.
10. A background job processes a transfer twice.
11. A database connection retains another tenant's context in a pooled connection.
12. An administrator accidentally exposes a backup or production database.
13. A compromised email account is used to take over a Church ERP account.
14. A malicious or compromised dependency introduces a vulnerability.
15. Audit records are modified or deleted by an unauthorized application user.

These scenarios must be reflected in security tests and operational procedures.

# 4. Security Architecture

## 4.1 Architectural baseline

The application will use:

- Next.js with TypeScript for the frontend.
- NestJS with TypeScript for the API.
- PostgreSQL as the authoritative relational database.
- Prisma as the provisionally selected ORM.
- Versioned REST/JSON APIs under `/api/v1`.
- Server-managed sessions for the web application.
- A centralized authorization and entitlement evaluation layer.
- Private object storage for uploaded files where applicable.
- Background jobs for asynchronous operations.
- Centralized monitoring and protected audit records.

The MVP remains a modular monolith.

Security-critical functionality should be implemented in reusable, centrally maintained services rather than copied inconsistently across modules.

Core services should include:

- Authentication and session management.
- Authorization and permission evaluation.
- Tenant and organization context resolution.
- Subscription entitlement evaluation.
- Audit-event recording.
- File-access authorization.
- Security-event logging.
- Rate limiting and abuse protection.

## 4.2 Trust boundaries

The architecture must explicitly recognize the following trust boundaries:

1. Browser or mobile client to API.
2. API to database.
3. Application to file storage.
4. Application to email or future payment providers.
5. Public registration endpoints to authenticated application functions.
6. One tenant to another tenant.
7. Ordinary users to privileged administrators.
8. Development and testing environments to production.
9. Application credentials to infrastructure administration credentials.
10. Primary production systems to backup and recovery systems.

Data crossing a trust boundary must be validated and authorized.

## 4.3 Security enforcement hierarchy

Security enforcement should follow this order:

1. Authenticate the actor.
2. Resolve the requested operation and target resource.
3. Establish the permitted organizational scope.
4. Evaluate the required permission.
5. Evaluate subscription entitlements where applicable.
6. Validate business-state transitions.
7. Apply database and concurrency constraints.
8. Execute the operation.
9. Record the required audit event.
10. Return a response that does not expose unauthorized information.

The order may be optimized where safe, but the required controls must not be omitted.

# 5. Identity and Authentication

## 5.1 Account identity

The system must distinguish:

- User account.
- Person record.
- Formal church membership.
- Organizational role assignment.
- Authentication session.

These are separate concepts.

Registering an account does not establish formal church membership. Becoming a church member does not automatically grant administrative privileges.

One account may have assignments across multiple organizations, but each assignment must be explicitly authorized and scoped.

## 5.2 Email verification

Verified email will be the initial sign-in identifier.

Email verification must use:

- Cryptographically secure, single-use tokens.
- Expiring verification links.
- Rate-limited token generation and resending.
- Safe handling of expired and reused tokens.
- Generic responses where necessary to prevent account enumeration.
- Audit events for material verification outcomes.

Email verification confirms control of an email address at the time of verification. It does not prove a person's identity, church membership or authority to administer an organization.

Changing an account email must require verification of the new address.

## 5.3 Password policy

The baseline password policy is:

- Minimum length of 15 characters for password-only authentication.
- Support for at least 64 characters.
- Support for spaces and broad character sets.
- No silent password truncation.
- Blocking of common and known-compromised passwords where a suitable control is available.
- No arbitrary character-composition rules.
- No routine forced password changes without a risk-based reason.
- Secure password-reset and recovery workflows.

Passwords must be stored using a maintained password-hashing implementation, with Argon2id as the initial preferred choice. Parameters must be calibrated for the production environment and periodically reviewed.

Passwords must never be logged, stored in plaintext or included in analytics events.

## 5.4 Login protection

The system must use layered abuse protection:

- Rate limiting by relevant account and network signals.
- Progressive throttling for repeated failures.
- Generic authentication error messages.
- Monitoring for suspicious login patterns.
- Stronger controls around recovery and verification endpoints.
- Appropriate protection against credential-stuffing attacks.

Permanent account lockout solely because of repeated failed attempts should be avoided because attackers could otherwise deny service to legitimate users.

CAPTCHA may be introduced as a supplementary control where abuse warrants it, not as the only login protection.

## 5.5 Multi-factor authentication

MFA is mandatory for organization owners and administrators and platform support
accounts. Ordinary members are not required to enroll for the initial release.
The approved initial factor is TOTP using a compatible authenticator app, with
one-time recovery codes.

The implementation must provide:

- Require the current password and an authenticated, CSRF-protected session to
  begin enrollment; verify a TOTP before enabling the factor.
- Encrypt TOTP secrets at rest with AES-256-GCM and a deployment-managed
  32-byte key that is never stored in the database.
- Reject reuse of an accepted TOTP time step and rate-limit login and
  enrollment verification.
- Store one-time recovery codes only as digests, display them once, and audit
  their use.
- Use a short-lived, single-use pre-authentication challenge and create no
  authenticated session until the second factor succeeds.
- Invalidate pending MFA login challenges when a password is reset or the
  verified account email changes.
- Preserve MFA during ordinary password recovery; password recovery must not
  silently remove or bypass the factor.
- Keep MFA removal unavailable until an approved, audited privileged recovery
  procedure exists.

Account enrollment and second-factor sign-in are implemented. Role-based
enforcement remains blocked until organization assignments and platform
support-access controls exist. Assignment workflows must reject privileged
roles unless MFA is enabled, and protected routes must continue to fail closed
until that enforcement is implemented and tested.

## 5.6 Session management

The web application must use server-managed, revocable sessions.

The initial web-session store is PostgreSQL. Generate high-entropy opaque session
tokens, persist only their SHA-256 digests, enforce both idle and absolute
expiration on the server, and invalidate sessions server-side on revocation.
Never include the raw token or its digest in operational logs.

Session cookies must use appropriate security attributes, including:

- `HttpOnly`
- `Secure` in production over HTTPS
- An appropriately restrictive `SameSite` policy

CSRF protections must be applied to cookie-authenticated state-changing requests where applicable.

Long-lived authentication credentials must not be stored in browser local storage or session storage.

Proposed starting limits, subject to security testing and usability validation:

| User category | Idle timeout | Absolute lifetime |
|---|---:|---:|
| Ordinary member | 30 minutes | 7 days |
| Church or ministry administrator | 30 minutes | 12 hours |
| Privileged administrator or finance approver | 15 minutes | 8 hours |

These are design proposals, not final production settings.

The implementation must support:

- Server-side session invalidation on logout.
- Session revocation after password recovery or security incidents.
- Appropriate session renewal and expiration.
- Reauthentication for designated sensitive operations.
- Visibility into active sessions where justified.
- Revocation following role removal or organizational assignment changes where required.

The session mechanism must be reviewed for fixation, theft, CSRF and concurrent-session risks.

# 6. Authorization and Least Privilege

## 6.1 Authorization model

Church ERP will use role-based access control with organizational scoping and resource-level checks.

The effective decision combines:

- User identity.
- Assigned role and permissions.
- Organization and tenant scope.
- Resource ownership.
- Subscription entitlements.
- Current business state.
- Any required approval or reauthentication.

Roles must not act as unrestricted global privileges.

## 6.2 Baseline roles

The initial role catalogue includes:

- Platform Administrator.
- Organization Administrator.
- Pastor/Church Leader.
- Membership Secretary.
- Treasurer.
- Finance Approver.
- Ministry Leader.
- Communications Officer.
- Read-only Auditor.
- Member.

Finance-related roles may be retained for future compatibility, but church finance functions remain outside the MVP.

The final executable role-permission matrix must be reconciled with CH-05 and the approved workflows before seed data is finalized.

## 6.3 Privilege boundaries

The system must enforce the following:

- A member cannot become an administrator merely by changing a request payload.
- A church administrator cannot assign permissions they are not authorized to delegate.
- An organization administrator cannot grant platform-level privileges.
- A ministry leader cannot access unrelated ministries unless authorized.
- A billing administrator cannot access membership records solely because they manage subscriptions.
- A read-only auditor cannot perform write operations by default.
- A platform administrator does not automatically receive unrestricted access to church member data.
- Cross-tenant access requires explicit authorization and a documented purpose.

Frontend controls are for usability. Every protected operation must be independently authorized by the backend.

## 6.4 Privileged support access

Exceptional support access must be controlled.

The design should support:

- A documented support purpose.
- Minimum necessary scope.
- Time-limited access.
- Approval for high-risk access where appropriate.
- Audit of access and actions.
- Immediate revocation when the support task ends.

Support access must not become a permanent hidden administrator bypass.

# 7. Tenant Isolation and Organizational Boundaries

## 7.1 Isolation requirement

Tenant isolation is a critical security property.

Every tenant-owned record and operation must be scoped to the appropriate tenant and, where applicable, organization.

The API must not trust organization identifiers supplied by a client without checking the authenticated user's assignments and permissions.

## 7.2 Layered enforcement

Tenant isolation must be enforced through:

1. Authenticated organization-context resolution.
2. Server-side authorization.
3. Tenant-scoped data-access patterns.
4. Database integrity constraints.
5. PostgreSQL Row-Level Security (RLS) as defense in depth.
6. Tenant-isolation tests.
7. Controlled file, export, reporting and background-job access.

No single layer is sufficient by itself.

## 7.3 PostgreSQL Row-Level Security

PostgreSQL RLS should be used for suitable tenant-owned tables, subject to compatibility testing with the selected Prisma and connection-management approach.

The implementation must:

- Establish the correct tenant context for each relevant transaction.
- Avoid reusing a pooled connection with stale tenant context.
- Clear or replace tenant context reliably.
- Fail closed when required context is missing.
- Restrict application database roles appropriately.
- Avoid granting ordinary application roles privileges that bypass RLS.
- Test reads, inserts, updates and deletes across tenant boundaries.

Database owners and privileged roles can have special RLS behaviour. Production permissions must therefore be designed carefully, and application operations must not run with unnecessarily elevated database privileges.

RLS is a secondary enforcement layer, not a substitute for API authorization.

## 7.4 Tenant-aware relationships

Foreign keys and application validations must prevent invalid cross-tenant relationships.

Where appropriate, use composite tenant-aware keys or equivalent database constraints to prevent a record belonging to one tenant from referencing an unrelated tenant's record.

A valid identifier alone is not sufficient proof that a referenced record is accessible.

## 7.5 Organization switching

When a user changes the active organization:

- The backend must validate the new organization assignment.
- The frontend must update its organization context.
- Organization-scoped cached data must be invalidated or safely separated.
- Previously authorized resources must not remain accessible through stale client state.
- Files, exports, reports and background jobs must enforce the new scope.
- Unauthorized switching attempts must be denied and logged appropriately.

The same rules must apply to direct API calls that bypass the frontend.

## 7.6 Cross-tenant membership transfers

Cross-tenant membership transfers must use the controlled workflow defined in CH-06.

Only the minimum information necessary for the transfer should be shared.

The workflow must not automatically expose:

- Pastoral notes.
- Unrelated personal records.
- Internal administrative commentary.
- Finance records outside the approved scope.
- Information the receiving organization has no legitimate need to access.

Duplicate matching must not become a mechanism for unrestricted cross-tenant member searches.

# 8. Data Classification and Handling

## 8.1 Proposed data classes

| Classification | Examples | Required handling |
|---|---|---|
| Public | Approved public church announcements | May be publicly accessible when explicitly published as public. |
| Internal | Non-sensitive operational configuration | Authenticated access where appropriate; avoid unnecessary disclosure. |
| Confidential | Member contact details, attendance records, subscription records | Authorized, scoped access; protected storage and transport. |
| Highly sensitive | Religious-affiliation information, sensitive personal information, authentication secrets and particularly sensitive records | Strict least privilege, additional access controls, careful logging and retention, and legal review where applicable. |

The final classification policy must be reconciled with the applicable law and the actual fields collected by the product.

A record may contain multiple data classes. The stricter applicable controls should govern its handling.

## 8.2 Data minimization

The platform must not collect information merely because it might be useful in the future.

For every personal-data field, the product design should identify:

- The purpose of collection.
- The lawful basis or other applicable legal justification.
- Whether the field is required or optional.
- Which roles may access it.
- Whether it is shared across organizations.
- How long it is retained.
- How it can be corrected or deleted where legally appropriate.

Sensitive fields should not be introduced without a documented product need and privacy review.

## 8.3 Purpose limitation

Information collected for one purpose must not automatically be reused for an unrelated purpose.

For example:

- Membership data must not automatically become a marketing contact list.
- Payment information must not grant access to membership records.
- Attendance data must not be made available to every church leader by default.
- Data collected during a membership transfer must not expose unrelated personal history.
- Member communications preferences must be respected according to the applicable policy and law.

## 8.4 Data subject requests

The product and its operating procedures must support appropriate handling of requests to access, correct, export, restrict or delete personal data where applicable.

The workflow must verify the requester's identity and authority, evaluate applicable legal requirements, preserve necessary audit evidence, and avoid unauthorized disclosure.

Deletion must not be promised where retention is legally required. Conversely, legal retention must not be used as a blanket reason to retain all personal information indefinitely.

# 9. Zambia Data Protection and Legal Compliance

## 9.1 Legal baseline

The Zambia Data Protection Act No. 3 of 2021 is a key legal reference for this product.

Church ERP processes information associated with religious affiliation and membership. The team must therefore treat religious-affiliation data as potentially sensitive personal data and validate the exact statutory requirements that apply.

The Act includes provisions concerning sensitive personal data and processing or storage in Zambia. The precise application of those provisions, including any relevant exceptions, permissions, regulations and cross-border transfer requirements, must be confirmed by qualified Zambian legal counsel and, where appropriate, the competent regulator.

**Production decision:** Do not approve a production data-residency arrangement that sends sensitive personal data outside Zambia until the applicable legal requirements have been verified and documented.

The engineering baseline is to design production storage and processing so that sensitive personal data remains in Zambia unless a compliant alternative has been established.

Official starting reference:

[Data Protection Act No. 3 of 2021 — Zambia Data Protection Commission](https://www.dataprotection.gov.zm/wp-content/uploads/2024/06/Act-No.-3-The-Data-Protection-Act-2021_0-2.pdf?utm_source=chatgpt.com)

This reference is not, by itself, a complete legal opinion or confirmation that the linked version reflects every current amendment, regulation or regulatory interpretation.

## 9.2 Legal verification before launch

Before production launch, obtain documented advice on:

- Whether the platform and relevant customers must register with the regulator.
- Controller and processor responsibilities.
- Processing of religious-affiliation and other sensitive personal data.
- Applicable lawful bases and consent requirements.
- Cross-border transfers and remote access.
- Data subject rights.
- Breach notification obligations.
- Retention and deletion.
- Contractual requirements between Church ERP and subscribing organizations.
- Requirements for third-party hosting, email, analytics, backups and payment providers.
- Applicable security and organizational measures.

The system must not rely on consent as a universal substitute for every other applicable legal requirement.

## 9.3 Customer agreements

Commercial agreements should define, as applicable:

- Roles and responsibilities for personal-data processing.
- Authorized purposes and permitted processing.
- Security responsibilities.
- Incident notification and cooperation.
- Retention and deletion arrangements.
- Subprocessor use.
- Data export and service termination.
- Support access.
- Legal requests and dispute handling.

The final contractual wording requires legal review.

# 10. Encryption and Secret Management

## 10.1 Transport encryption

Production traffic must use HTTPS with appropriately configured TLS.

Insecure HTTP access should redirect to HTTPS where appropriate, and security-sensitive cookies must not be transmitted over insecure connections.

Connections to databases, object storage, email services and external providers must use encrypted transport where supported and required by the threat model.

## 10.2 Data at rest

Production databases, backups and private file storage must use appropriate encryption at rest.

The team must verify the actual encryption behaviour of the chosen hosting and storage services rather than assuming that encryption is enabled.

Encryption does not replace access controls, network isolation or backup protection.

## 10.3 Secret management

Secrets include:

- Database credentials.
- Session-signing or encryption keys.
- Password-reset and token-signing secrets where applicable.
- Email provider credentials.
- Object-storage credentials.
- Payment-provider secrets.
- Webhook-signing secrets.
- Deployment credentials.

Requirements:

- Never commit production secrets to source control.
- Keep development, testing and production credentials separate.
- Load secrets through a suitable secret-management or protected configuration mechanism.
- Validate required configuration at startup.
- Restrict access to production secrets.
- Rotate secrets through a documented process.
- Avoid logging secret values.
- Revoke credentials promptly after compromise or staff departure.

A `.env` file may be appropriate for local development when excluded from source control, but it is not a complete production secret-management strategy.

## 10.4 Key management

Encryption keys must be managed separately from the encrypted data where feasible.

The operational design must define access, rotation, backup and recovery procedures for keys whose loss would make data unrecoverable.

Key rotation must be tested for compatibility with existing encrypted data and active application instances.

# 11. API and Application Security

## 11.1 Input validation

The NestJS API must validate request data using explicit schemas or DTOs.

Validation must cover:

- Data types.
- Required fields.
- Length limits.
- Enumerated values.
- Identifier formats.
- Numeric and date ranges.
- File metadata.
- State-transition rules.
- Organization scope.
- Relationships between submitted fields.

Unknown or unexpected properties should be rejected or safely ignored according to an explicit policy. Mass assignment must not allow clients to set protected fields such as roles, tenant identifiers or subscription states.

## 11.2 Injection protection

Use parameterized database operations and safe ORM practices.

Avoid constructing SQL from untrusted strings. Where raw SQL is necessary, use safe parameterization and review the operation for authorization and RLS implications.

Output encoding and context-appropriate escaping must be used to reduce cross-site scripting risks.

## 11.3 Cross-site request forgery

For cookie-authenticated operations, implement CSRF protections appropriate to the chosen session architecture.

`SameSite` cookie attributes are useful but must not be treated as a universal substitute for reviewing the application's cross-origin and state-changing request behaviour.

## 11.4 Cross-origin resource sharing

CORS must be configured using an explicit allowlist of trusted application origins.

Production must not use unrestricted cross-origin access with credentialed requests.

Development origins must not automatically remain trusted in production.

## 11.5 Security headers

Configure appropriate response headers, including where compatible with the application:

- Content Security Policy.
- `X-Content-Type-Options`.
- `Referrer-Policy`.
- Frame-embedding restrictions through CSP `frame-ancestors` or an equivalent policy.
- Appropriate transport-security headers for HTTPS deployments.

Headers must be tested against the actual Next.js application, authentication flows and any required external resources.

## 11.6 Error handling

Production errors must not reveal:

- Database connection strings.
- Internal file paths.
- Stack traces.
- Session or authentication details.
- Secret values.
- Unrestricted information about other tenants.
- Internal implementation details that materially aid exploitation.

Errors should contain safe user-facing messages and a correlation identifier when useful for support.

## 11.7 API documentation

OpenAPI documentation should be maintained as part of the development process.

Production access to interactive API documentation must be restricted or disabled as appropriate to the operational risk.

Documentation must not expose secrets, live credentials or sensitive example data.

# 12. File Uploads, Storage and Exports

## 12.1 Upload validation

All uploads must pass server-side validation.

Controls should include:

- An allowlist of permitted file types.
- File-size limits.
- Validation of actual file content, not only the filename or claimed MIME type.
- Safe generated storage identifiers.
- Malware scanning where feasible.
- Quarantine or rejection when the required scan cannot complete safely.
- Prevention of executable content being served from a trusted application origin.
- Rate and quota controls.
- Audit of sensitive upload and access events where appropriate.

The exact permitted file types must be defined by the relevant feature.

## 12.2 Private storage

Membership documents, payment evidence and non-public exports must not be stored in publicly accessible locations.

Access must be mediated by an authenticated and authorized service or by short-lived, appropriately scoped download mechanisms.

A guessed identifier or URL must not provide access to a file.

## 12.3 File authorization

File access must verify:

- The authenticated user.
- The file's owning organization or tenant.
- The user's current permission.
- The purpose and context of the requested access.
- Any applicable subscription or operational restrictions.

File access must be revalidated even if the user previously viewed the parent record.

## 12.4 Temporary exports

Exports containing personal information must be stored privately and have defined expiry and deletion rules.

Download authorization must be checked at the time of access.

Export links must not function as permanent bearer credentials.

Exports must not bypass tenant isolation or role restrictions.

# 13. Database Security and Integrity

## 13.1 Network and account controls

The production PostgreSQL service must not be exposed directly to the public internet unless a separately justified and secured architecture explicitly requires it.

Use private networking or equivalent access restrictions.

Database access must use dedicated application credentials with the minimum privileges needed for each function.

Administrative and migration credentials must be separated from routine application credentials where feasible.

## 13.2 Database roles

The operational design should distinguish:

- Runtime application access.
- Migration and schema administration.
- Backup and recovery operations.
- Monitoring and diagnostics.
- Emergency administration.

Runtime application credentials must not possess unnecessary database-superuser privileges.

Where RLS is used, ensure the runtime role cannot bypass the intended policies.

## 13.3 Integrity constraints

Use database constraints to protect critical invariants, including:

- Valid tenant relationships.
- Unique identifiers where required.
- Valid state and date ranges.
- Referential integrity.
- Appropriate uniqueness for payment references.
- Concurrency-safe business rules.

Application checks remain necessary, but database constraints should enforce invariants that must remain true even under concurrent requests or unexpected application behaviour.

## 13.4 Migrations

Database migrations must be version-controlled and reviewed.

High-risk migrations must have a documented backup, validation and recovery strategy.

Use an expand-and-contract approach for risky schema changes where appropriate:

1. Introduce compatible schema changes.
2. Deploy code that supports the transition.
3. Migrate or backfill data.
4. Validate results.
5. Remove obsolete structures only after compatibility is confirmed.

Do not assume every database migration can be safely rolled back automatically.

# 14. Audit Logging and Security Monitoring

## 14.1 Audit requirements

The system must record material business and security events.

Examples include:

- Authentication and recovery outcomes.
- MFA enrollment and recovery.
- Role and permission changes.
- Organization creation and suspension.
- Membership verification and transfer.
- Sensitive exports.
- Subscription activation and cancellation.
- Payment verification and adjustment.
- Exceptional support access.
- Security configuration changes.

Audit events should identify the actor, action, target, timestamp, relevant organization, outcome and reason where applicable.

The initial PostgreSQL audit table records account registration completion, successful and failed sign-in, successful sign-out, completed password recovery, and completed or password-rejected email changes. Registration, password recovery, and verified email changes are committed atomically with their account changes. A successful sign-in is not returned if its audit write fails; the newly created session is revoked. Audit writes are synchronous, and failures surface explicitly. Authentication audit metadata excludes credentials, tokens, submitted email addresses, and network addresses. The restricted runtime role may append/read records but cannot update, delete, or truncate them; ordinary API routes do not expose audit records.

Password recovery requests use the same generic accepted response for missing, inactive, unverified, and eligible accounts. Requests are limited by normalized email and network signal. Eligible accounts receive a single-use, expiring link whose token is stored only as a SHA-256 digest. Completion updates the password, consumes outstanding recovery links, revokes all active sessions, and writes the audit event in one database transaction. Delivery failures return the generic response, remove the unusable token, and emit only a sanitized operational log.

An email change is requested only from an authenticated session after CSRF and current-password verification. The existing email remains active until a single-use, expiring link sent to the proposed new address is confirmed. Confirmation updates the address, invalidates other pending email-change and password-recovery links, revokes all sessions, and records the audit event atomically. Duplicate or stale links do not change the account. The request response does not disclose whether the proposed address is already registered.

Login requests have a hard network-level rate limit and a separate, HMAC-keyed progressive delay per normalized email address. Failed attempts increase the delay exponentially from 100 ms to a two-second cap; the failure counter resets after 15 minutes or a successful sign-in. There is no hard per-account lockout, so a third party cannot permanently or long-term lock a known user's account by submitting bad passwords.

## 14.2 Audit integrity

Audit records must be protected from modification by ordinary application users.

Use appropriate database permissions and a controlled write path.

Where strong tamper evidence is required, consider exporting audit records to a separately controlled, append-oriented or tamper-evident store.

Do not describe ordinary database audit records as absolutely immutable against a database superuser.

## 14.3 Diagnostic logs

Diagnostic logs should support troubleshooting and incident response while minimizing sensitive information.

Never log:

- Passwords.
- Session identifiers or session cookies.
- Access tokens or refresh tokens.
- Verification and password-reset tokens.
- Secret keys.
- Raw payment credentials.
- Unnecessary sensitive member information.

Untrusted input must be sanitized to prevent log injection.

Audit records and diagnostic logs serve different purposes and should have distinct access and retention rules.

## 14.4 Monitoring

Monitor for:

- Repeated authentication failures.
- Suspicious organization switching.
- Cross-tenant authorization denials.
- Unexpected privilege changes.
- Abnormal export activity.
- Unusual file-download patterns.
- Payment-verification anomalies.
- Repeated webhook authentication failures.
- RLS or tenant-context failures.
- Backup failures.
- Application errors and availability degradation.

Alerts should be actionable, access-controlled and designed to avoid unnecessary personal-data exposure.

# 15. Background Jobs and Integrations

## 15.1 Background-job security

Background jobs must not trust tenant identifiers or permissions merely because those values were placed in a queue message.

Each job must validate its intended scope and required authorization context.

Jobs must:

- Use least-privilege service identities.
- Validate payloads.
- Be idempotent where practical.
- Use bounded retries and backoff.
- Track failures and terminal errors.
- Avoid exposing sensitive payloads in logs.
- Prevent one tenant's job from processing another tenant's records accidentally.

For high-impact operations, use transactional state changes and a durable event or outbox strategy where appropriate.

## 15.2 External integrations

External integrations must use provider-specific adapters with controlled interfaces.

Each integration must define:

- Credentials and permissions.
- Data shared with the provider.
- Security and privacy implications.
- Retry and failure behaviour.
- Webhook verification where applicable.
- Reconciliation requirements.
- Retention and deletion behaviour.
- Incident handling.

The application must not grant a provider broader access than its integration requires.

## 15.3 Email security

Email delivery must use controlled credentials and encrypted transport where supported.

Configure SPF, DKIM and DMARC as appropriate for the sending domain and delivery model.

Verification and recovery links must use secure, single-use, expiring tokens.

Do not include passwords or other secrets in email.

The application must not assume that successful email delivery proves the recipient's identity beyond the control demonstrated by the applicable verification workflow.

# 16. Secure Development and Supply-Chain Controls

## 16.1 Source control

The repository must:

- Exclude production secrets.
- Use reviewed changes for security-sensitive modules.
- Protect production deployment branches and credentials.
- Keep migrations and API contracts version-controlled.
- Avoid committing real production member data.
- Document security-relevant architectural decisions.

## 16.2 Dependency management

Dependencies must be managed using a committed lockfile and a controlled package-management process.

The team should:

- Review dependency advisories.
- Remove unnecessary packages.
- Apply security updates in a timely manner.
- Assess new dependencies before adoption.
- Use automated dependency scanning where feasible.
- Avoid unmaintained authentication and cryptographic libraries.

A successful build does not prove that dependencies are secure.

## 16.3 Environment separation

Development, testing, staging and production must be separated appropriately.

Production credentials and personal data must not be copied into development environments by default.

Use synthetic or properly de-identified test data.

Access to production must be limited to authorized personnel and logged where appropriate.

## 16.4 Code review

Changes involving the following areas require particular scrutiny:

- Authentication and recovery.
- Authorization and permissions.
- Tenant context and RLS.
- Membership transfers.
- Payment verification and subscription state.
- File uploads and exports.
- Database migrations.
- Secrets and deployment configuration.

Security-sensitive changes must include relevant automated tests.

# 17. Hosting, Backups and Disaster Recovery

## 17.1 Hosting baseline

The initial deployment may use a secured VPS for development and a controlled pilot, provided the environment satisfies the required security and data-residency constraints.

The production design must validate:

- Data-centre location.
- Hosting provider terms and subprocessors.
- Network isolation.
- Administrative access.
- Encryption.
- Backup location.
- Monitoring and incident support.
- Recovery capabilities.
- Applicable legal requirements.

A managed service is not automatically compliant simply because it is reputable, and a VPS is not automatically secure simply because it is self-managed.

## 17.2 Backup requirements

Backups must be:

- Automated where practical.
- Encrypted in transit and at rest.
- Stored separately from the primary failure domain where feasible.
- Protected against unauthorized deletion.
- Access-controlled using separate or appropriately restricted credentials.
- Monitored for failure.
- Retained according to an approved policy.
- Tested through restoration exercises.

Database backups alone may be insufficient. The recovery plan must account for necessary uploaded files, configuration, encryption keys, migrations and operational dependencies.

## 17.3 Recovery targets

The existing planning baseline proposes:

- **Recovery Point Objective (RPO):** 15 minutes.
- **Recovery Time Objective (RTO):** 4 hours.

These are planning targets, not current service guarantees.

Before promising them, validate the selected database and hosting architecture, backup frequency, point-in-time recovery capability, staffing, cost and recovery-test results.

## 17.4 Recovery testing

The team must test:

- Database restoration.
- File restoration.
- Recovery of required configuration and keys.
- Application redeployment.
- Migration compatibility.
- Tenant-data integrity.
- Authentication and authorization after restoration.
- Reconciliation of records created near the recovery point.

A backup is not considered reliable merely because a backup job reports success.

# 18. Incident Response

## 18.1 Incident categories

The operational process must define severity levels for incidents such as:

- Suspected account takeover.
- Unauthorized cross-tenant access.
- Sensitive-data disclosure.
- Payment fraud.
- Malware upload.
- Database compromise.
- Lost or corrupted data.
- Backup failure.
- Service outage.
- Compromised integration credentials.

## 18.2 Response workflow

The baseline incident workflow is:

1. Detect and report.
2. Classify severity and affected assets.
3. Contain the incident.
4. Preserve relevant evidence.
5. Investigate the scope and root cause.
6. Eradicate the cause.
7. Recover affected services or data.
8. Validate tenant isolation and system integrity.
9. Complete applicable legal and contractual notifications.
10. Document lessons and corrective actions.

## 18.3 Containment examples

Depending on the incident, containment may require:

- Revoking compromised sessions.
- Resetting credentials or rotating secrets.
- Disabling a vulnerable endpoint.
- Suspending a compromised integration.
- Restricting a risky export workflow.
- Isolating an affected service.
- Preserving logs and forensic evidence.

Containment must be proportionate and must not destroy evidence or unnecessarily erase church records.

## 18.4 Breach notification

Before production, legal counsel must confirm the applicable breach-notification obligations, thresholds, recipients and timelines.

Operational procedures must support timely investigation and notification when legally required.

The team must not invent a notification deadline or assume that every security incident has the same reporting requirement.

# 19. Security Testing and Acceptance

## 19.1 Required testing categories

The MVP security test plan must include:

- Authentication and recovery testing.
- Session and CSRF testing.
- Role and permission testing.
- Tenant-isolation testing.
- RLS policy testing.
- API input-validation testing.
- File-upload and download testing.
- Export authorization testing.
- Subscription-entitlement testing.
- Payment-verification testing.
- Background-job isolation testing.
- Audit-integrity testing.
- Dependency and configuration scanning.
- Backup restoration testing.
- Vulnerability testing before production release.

Penetration testing should be performed before broad production use, with scope and independence appropriate to the product's risk and available resources.

## 19.2 Critical acceptance scenarios

| ID | Scenario | Expected result |
|---|---|---|
| SEC-001 | User accesses a record belonging to another tenant by changing an identifier. | Access is denied and the event is appropriately logged. |
| SEC-002 | Application request has no required tenant context. | Protected operation fails closed. |
| SEC-003 | A pooled database connection is reused for another tenant. | No previous tenant context or data becomes accessible. |
| SEC-004 | A user attempts to assign a permission they cannot delegate. | The request is rejected. |
| SEC-005 | A church administrator attempts to access platform administration. | Access is denied unless separately authorized. |
| SEC-006 | A denomination payer attempts to view a covered church's membership register. | Access is denied unless an explicit, valid authorization permits it. |
| SEC-007 | A revoked administrator reuses an old session. | The applicable revocation controls prevent continued unauthorized access. |
| SEC-008 | An attacker reuses an expired verification token. | The token is rejected. |
| SEC-009 | A malicious or disallowed upload is submitted. | The upload is rejected or quarantined according to policy. |
| SEC-010 | An unauthorized user guesses a private file URL. | The file is not disclosed. |
| SEC-011 | A stale frontend cache contains data from a previous organization. | Organization switching does not expose that data. |
| SEC-012 | A payment webhook has an invalid signature. | No subscription entitlement is granted from the event. |
| SEC-013 | A background job receives a manipulated tenant identifier. | The job cannot operate outside its authorized scope. |
| SEC-014 | A runtime application credential attempts a privileged database operation. | Database privileges prevent unauthorized execution. |
| SEC-015 | An ordinary user attempts to alter audit records. | The operation is denied. |
| SEC-016 | A production error occurs. | The response does not expose secrets or sensitive internal details. |
| SEC-017 | A backup is restored in a test environment. | Data integrity and required application behaviour are validated. |
| SEC-018 | A user requests a report outside their authorized scope. | The report is denied or limited to authorized records. |
| SEC-019 | A member requests a data correction. | The request follows the approved identity, authority and review process. |
| SEC-020 | A security incident requires session revocation. | Revocation occurs and the relevant action is audited. |

## 19.3 Release gate

Production release must be blocked if a critical security defect remains unresolved, including:

- Confirmed cross-tenant data exposure.
- Authentication bypass.
- Unauthorized privilege escalation.
- Exposure of secrets or credentials.
- Unprotected access to sensitive files.
- A known method of bypassing critical subscription or authorization controls.
- Unrecoverable production data due to a failed or untested recovery design.

High-risk findings require documented remediation or an explicit, accountable risk-acceptance process before release.

A passing automated test suite alone does not establish security.

# 20. Operational Security Responsibilities

Before production, assign responsibility for:

- Security architecture and review.
- Production access approval.
- Secret management.
- Dependency and vulnerability management.
- Backup monitoring and recovery testing.
- Incident triage.
- Data protection and legal coordination.
- Customer security inquiries.
- Access revocation when personnel change.
- Production release approval.

In an early-stage team, one person may temporarily hold multiple responsibilities, but privileged actions should still have independent review where practical.

Security ownership must not be left implicit.

# 21. Open Security Decisions

| ID | Decision | Required resolution |
|---|---|---|
| SEC-01 | Hosting and data-centre location | Validate legal compliance, security, recovery and cost. |
| SEC-02 | Final tenant-isolation strategy | Validate tenant-scoped access patterns and RLS compatibility with Prisma and connection pooling. |
| SEC-03 | Session implementation | Select and test a maintained server-side session solution. |
| SEC-04 | MFA enforcement | Enforce TOTP for the selected privileged roles and define audited recovery for users who lose all factors. |
| SEC-05 | Security monitoring | Select appropriate logging, alerting and retention arrangements. |
| SEC-06 | Audit retention | Approve retention and access rules for audit categories. |
| SEC-07 | Backup strategy | Validate backup frequency, location, encryption and restore procedures. |
| SEC-08 | RPO and RTO | Confirm achievable targets before making service commitments. |
| SEC-09 | File scanning | Determine scanning and quarantine capabilities available in the selected environment. |
| SEC-10 | Secret management | Select the production mechanism and document rotation procedures. |
| SEC-11 | Security testing | Define release-blocking findings and pre-production testing scope. |
| SEC-12 | Incident response | Assign ownership, escalation paths and evidence-preservation procedures. |
| SEC-13 | Legal compliance | Obtain current Zambian legal advice on data protection and sensitive personal data. |
| SEC-14 | Cross-border processing | Validate all hosting, backup, support and third-party processing arrangements. |
| SEC-15 | Retention and deletion | Establish field and record-category retention policies. |
| SEC-16 | Privileged support access | Finalize approval, scope, duration and auditing. |
| SEC-17 | Mobile authentication | Define secure token, device-storage, revocation and recovery mechanisms before mobile implementation. |
| SEC-18 | Production access | Establish least-privilege access, administrative MFA and personnel offboarding controls. |

# 22. Implementation Order

Security controls must be implemented alongside the features they protect.

Recommended order:

**Phase 1 — Before core application development**
- Authentication and session architecture.
- Tenant-context resolution.
- Authorization framework.
- Database tenant-integrity strategy.
- Audit architecture.
- Secure configuration and secret handling.
- Secure development and test-environment rules.

**Phase 2 — During core module development**
- Module-level permission enforcement.
- Membership and transfer isolation.
- Secure file handling.
- Export authorization.
- Rate limiting.
- Subscription-entitlement enforcement.
- Security-event monitoring.

**Phase 3 — Before pilot**
- Production-like hosting configuration.
- Backup and restore validation.
- MFA for privileged roles.
- Access revocation procedures.
- Security acceptance tests.
- Incident-response runbook.
- Data protection and customer-facing privacy documentation.

**Phase 4 — Before broad production use**
- Independent security assessment appropriate to risk.
- Remediation of critical and high-risk findings.
- Tested disaster recovery.
- Validated data-residency arrangements.
- Approved retention and breach-response procedures.
- Documented operational ownership.

# 23. Definition of Done

The security and data protection baseline is ready for MVP acceptance when:

- Authentication and recovery controls are implemented and tested.
- Privileged roles use the required MFA controls.
- Authorization is enforced by the backend.
- Tenant isolation is enforced across database queries, files, reports, exports, caches and background jobs.
- The RLS and Prisma integration has been validated in the actual deployment architecture.
- Sensitive data is classified, minimized and appropriately protected.
- Secrets are excluded from source control and diagnostic logs.
- File uploads and downloads use secure validation and authorization.
- Audit records capture material actions and are protected from ordinary application modification.
- Rate limiting, error handling and security monitoring are operational.
- Production database and infrastructure access are restricted.
- Backup restoration has been tested.
- Incident-response responsibilities are assigned.
- Required security acceptance tests pass.
- Critical findings are resolved before production release.
- Applicable Zambian data-protection and data-residency obligations have been reviewed by qualified professionals.
- Remaining risks and open decisions are documented and assigned.

---

**End of CH-10 — Security and Data Protection Design v1.0**