# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- UI-first application build (backend integration deferred for new feature areas)

## Current Goal

- Build approximately 90% of the application's user-facing screens and
  interactions before implementing new feature backends. Clearly identify
  prototype content and record integration and validation requirements.

## Completed

- Read the product, frontend, UX, technical foundation, and implementation
  backlog context.
- Scaffolded the Next.js + TypeScript + Tailwind web application in `apps/web`.
- Selected npm workspaces for this initial monorepo setup.
- Built responsive public landing and sign-in preview routes using the CH-08
  visual direction.
- Added clear development-state messaging; sign-in fields are disabled and no
  credentials are accepted or stored.
- Verified web lint, TypeScript checks, and the production build.
- Added the NestJS API workspace and Prisma schema foundation under `apps/api` and `prisma`.
- Implemented tenant request boundary checks that accept only server-established tenant context; client-provided headers, paths, query strings, and bodies cannot select a tenant.
- Kept tenant routes fail-closed until authentication middleware can establish an authorized tenant context.
- Scoped PostgreSQL tenant settings to Prisma transactions and added unit tests for context setup and request validation.
- Added an opt-in PostgreSQL isolation suite for forced RLS, missing context, pooled-connection reuse, and cross-tenant read/write denial.
- Added local PostgreSQL provisioning and validation scripts; they prompt locally for the database administrator password, keep generated credentials in the ignored `.env`, migrate isolated development/test databases, and run API/web validation.
- Added pull-request and main-branch CI with disposable PostgreSQL databases, least-privilege app roles, migrations, tenant-isolation integration tests, and web/API quality checks.
- Updated the PostgreSQL isolation suite to seed fixtures through the restricted runtime role rather than requiring migration/admin credentials at test time.
- Applied the versioned schema migration to both local development/test databases and verified the Prisma schema.
- Passed PostgreSQL tenant-isolation integration tests covering forced RLS, missing context, pooled-connection reuse, and cross-tenant read/write denial.
- Added JSON-formatted API logging, UUID correlation-ID propagation, sanitized request completion logs, and separate liveness/readiness endpoints.
- Added safe correlation-aware HTTP error responses that do not expose internal exception details.
- Added unit coverage for correlation ID validation, safe route logging, error response sanitization, and database readiness behavior.
- Added an informational npm audit report to CI so existing dependency findings remain visible while major-version fixes are evaluated.
- Selected PostgreSQL as the server-managed web-session store and recorded the decision in the architecture context.
- Added `UserAccount` and `UserSession` models with normalized-email and expiry constraints, plus a reviewed migration applied to local development and test databases.
- Implemented opaque session creation with SHA-256 digest storage, verified/active-account checks, idle renewal bounded by absolute expiry, and per-session/account-wide revocation.
- Added unit and PostgreSQL integration coverage for token hashing, expiry, renewal, and revocation.
- Passed the complete local validation script: database migrations, 30 API unit tests, 6 PostgreSQL integration tests, API/web lint, TypeScript, builds, and API liveness/readiness probes.
- Implemented public registration requests that create no account or access until the recipient completes a single-use, expiring email challenge.
- Added Argon2id password hashing with a 15-character minimum and 256-character maximum, PostgreSQL-backed HMAC-keyed network/email rate limits, and SMTP-based verification delivery configuration.
- Added registration API endpoints and responsive registration/verification screens; registration creates an account only and grants no organization or tenant permissions.
- Implemented sign-in/session inspection/sign-out endpoints, rate-limited credential checks, session-bound CSRF tokens, production-secure HttpOnly session cookies, and logout revocation.
- Connected the sign-in page to account/session APIs without persisting session credentials in browser storage.
- Added PostgreSQL audit events for registration completion, successful/failed sign-in, and sign-out; registration audit writes are atomic with account activation, and the runtime role cannot modify or delete audit records.
- Applied the authentication-audit migration to both local PostgreSQL databases; full validation passed with 41 API unit tests, 6 PostgreSQL integration tests, API/web lint, type checks, builds, and health probes. A follow-up audit-failure regression test also passed with API lint and type checking.
- Implemented password recovery with generic account-independent responses, hashed single-use expiring tokens, SMTP delivery, rate limits, atomic password update/audit writes, invalidation of other recovery links, and revocation of all active sessions. Added request/reset pages and integration coverage.
- Implemented verified email changes requiring an authenticated CSRF-protected session and the current password. Email updates only after confirmation at the new address; the transaction invalidates competing recovery/email links, revokes all sessions, and records an audit event. Added authenticated settings UI and confirmation flow.
- Replaced the per-email hard login limit with a bounded progressive delay backed by HMAC-keyed PostgreSQL counters; delays rise from 100 ms to at most 2 seconds and reset after success or a 15-minute window. A network-level rate limit remains, without a hard per-account lockout.
- Implemented TOTP authenticator enrollment and second-factor sign-in with AES-256-GCM-encrypted secrets, replay protection, short-lived one-use login challenges, ten one-time recovery codes stored as digests, rate limits, and authentication audit events. Password recovery and verified email changes invalidate pending MFA login challenges without removing the factor.
- Applied the authenticator-MFA migration to both local PostgreSQL databases. Full local validation passed with 66 API unit tests, 6 PostgreSQL integration tests (including TOTP and recovery-code sign-in, replay rejection, session revocation, and MFA preservation through password recovery), API/web lint, type checks, production builds, and health probes.
- Full local validation after the email-change and progressive-throttle features passed: 59 API unit tests, 6 PostgreSQL integration tests (including recovery, verified email update, concurrent invalidation, session revocation and audit), API/web lint, type checks, builds, and health probes.
- Applied the password-recovery migration to both local PostgreSQL databases; full validation passed with 50 API unit tests, 6 PostgreSQL integration tests, API/web lint, type checks, builds, and health probes. Sign-in rechecks the credential hash before accepting a session to prevent a concurrent password reset from leaving a newly-created session active.
- Kept organization/tenant routes fail-closed because verified authentication alone does not grant an organization assignment or authorization.
- Added tenant-consistent organization assignments with RLS, session-protected organization selection, and a server-verified `organization.read` policy limited to organization administrators, pastors/church leaders, and read-only auditors.
- Added a controlled first-organization-administrator bootstrap. It requires an active, verified, MFA-enrolled account and active organization/tenant, refuses when an active administrator exists, revokes the target's active sessions, and writes an audit event.
- Applied the organization-assignment migration to both local PostgreSQL databases. The full local validation script passed: 72 API unit tests, 6 PostgreSQL integration tests, Prisma validation, API/web lint, type checks, production builds, and API liveness/readiness probes.
- Added an authenticated organization workspace that lists only server-authorized assignments, rechecks the selected organization through the tenant guard, stores only the active organization ID in session-scoped browser storage, cancels stale selection requests, and exposes organization/tenant metadata without member or business data.
- Refined the organization-access experience with responsive selection and verification states, server-provided organization and tenant status, and a clear boundary message; corrected the stylesheet scope so the workspace renders for all motion preferences.
- Added a presentation-only workspace shell and responsive UI previews for overview, members, membership requests, transfers, attendance, events, ministries, announcements, reports, subscription, and organization settings. All preview data is synthetic and clearly labelled; write actions are disabled and member search/status filters operate only on local sample records.
- Expanded the preview to cover organization setup/structure, assignments and roles, duplicate review, audit/activity history, controlled exports, account profile/notification/security screens, workflow forms and detail views, announcement/transfer/request review panels, a local event-calendar toggle, platform operations, and preview-only legal notice pages.
- Added clear public landing-page entry points, mobile workspace navigation, app loading/error/not-found states, presentation-only subscription lifecycle and payment/evidence layouts, and dedicated platform administration navigation for organizations, subscriptions, support access, audit, operations, and configuration.
- Synthetic data remains marked as preview content; no new API mutations, fake authentication, real file uploads, privileged actions, or persistent changes were introduced. Existing organization access and identity flows remain separate.
- Validated the expanded web UI with ESLint, TypeScript, and a production build; all passed. Production HTTP smoke checks returned 200 for 53 public, workspace, form, detail, and platform routes. Browser visual automation could not run because the Playwright Chromium binary is not installed.

## In Progress

- The primary MVP user-facing route inventory is now represented by responsive preview screens, forms, and workflow details. Final visual/accessibility review and comprehensive edge-state coverage remain; the exact "90%" target is not a measured release gate.
- The narrow organization-read access foundation is implemented and locally validated. The complete role matrix, general assignment/delegation/revocation workflows, permission-cache invalidation, platform-support access, and role-based MFA enforcement remain pending.

## UI Prototype â€” Wire Later / Validate

| UI area | Backend wiring deferred | Validation required before live use |
|---|---|---|
| Workspace shell and organization switcher | Replace sample organization/account labels with verified session and assignment data; connect selector to the existing organization access flow. | Session expiry/revocation, authorized organization list, switch revalidation, direct-link denial, stale-request cancellation, keyboard/mobile navigation, and screen-reader labels. |
| Overview dashboard | Connect only approved organization-scoped summary, attention, event, and announcement endpoints; remove synthetic metrics. | Define each metric's calculation, scope, freshness, and role visibility; verify tenant isolation, permission checks, empty/error/loading states, and no cross-organization cache leakage. |
| Members and duplicate review | Connect authorized search/list/detail/create/update APIs, membership lifecycle, duplicate-candidate services, and approved resolution actions. | Approved role/field access, privacy and minimization, pagination/filter semantics, human-only duplicate review, audit events, RLS/cross-tenant isolation, and destructive-action confirmation. |
| Membership requests | Connect request queue, detail, and permitted review transitions; separate identity verification from membership approval. | Verify request state machine, actor permissions, identity verification, duplicate review, audit history, notifications, and concurrent/repeated decisions. |
| Transfers | Connect transfer list/detail and source/receiving organization actions. | Approve transfer states and governance rules; test narrow cross-tenant access, minimum disclosure, actor/organization authorization, history, concurrency, notification, and audit behavior. |
| Attendance | Connect gathering lists, recording, correction, and summaries. | Define attendance units/scope and correction policy; test duplicate submissions, write permissions, time zone/date handling, tenant boundaries, and summary calculations. |
| Events | Connect event CRUD, publication, attendance linkage, and calendar data. | Validate event lifecycle, time zones, accessible calendar/list behavior, permissions, audit events, and authorization on every operation. |
| Ministries | Connect ministry directory, assignment, leadership, and participation data. | Resolve ministry scope and role/participant visibility; validate tenant isolation, delegation, and membership-data exposure. |
| Announcements and notification inbox | Connect drafts, recipient resolution, scheduling, publication, delivery, notifications, and own-notification endpoints. | Validate audience authorization, recipient scope, delivery-provider behavior, publication state, failure/retry handling, preference enforcement, audit events, and do-not-claim-delivery semantics. |
| Reports and exports | Connect approved report definitions, export request/status, secure file storage, and authorized download services. | Approve calculations and data scope; test report/export-specific permissions, justified purpose, audit, secure download expiry, partial failures, and tenant isolation. |
| Subscription and payment | Connect subscription, coverage, entitlement, manual payment submission/verification, and restricted-state data. | Finalize commercial terms, plan limits, grace/restriction rules, payer separation, evidence file controls, no implicit data access, audit, and entitlement enforcement. |
| Organization settings, onboarding, and hierarchy | Connect approved profile, hierarchy, configuration, onboarding, suspension, closure, and organization-relationship workflows. | Resolve onboarding/verification and hierarchy policies, retention/separation rules, assignment authority, privileged MFA, audit, and tenant-boundary effects. |
| Assignments, roles, and organization audit | Connect effective assignments/permission catalog, role delegation/revocation, permission invalidation, and append-only audit APIs. | Close the complete role matrix, delegation rules, privileged MFA and revocation latency; validate deny-by-default behavior, audit integrity, and tenant scope. |
| Account profile, notifications, and security | Connect profile and preference APIs; retain the existing authenticated login/recovery/email/MFA flows as authoritative. | Validate CSRF/session handling, MFA/recovery/email-change behavior, notification preference policy, permissions, audit events, and responsive/accessibility requirements. |
| Platform operations | The UI-only control plane has organization, subscription, support, audit, health/operations, and configuration views; connect them to dedicated platform APIs. | Define support-access authorization and audit policy; validate privileged role checks, justification, time limits, tenant isolation, operational signals, and audited changes. |
| Forms and workflow details | Replace local preview forms and record fixtures with approved API contracts; keep form controls/write actions inert until integration. | Validate server-side field rules, accessible errors, unsaved-change behavior, idempotency, confirmation and error states, workflow concurrency, and no success-shaped fallback. |
| Legal pages | Replace privacy/terms preview placeholders with legally reviewed and approved documents. | Legal, data-protection, customer-contract, commercial, and accessibility review before public launch. |
| Shared UI states | Connect loading, empty, network, authorization, error, and completion states to actual server responses and telemetry standards. | Manual keyboard/screen-reader/responsive checks; contrast, reduced motion, WCAG 2.2 AA, localized date/time behavior, and safe error language. |

Prototype completion is not feature completion. Do not enable a screen's
mutations or present its synthetic records as live data until its wiring and
validation above are completed.

## Next Up

- Run the cross-route manual UX/accessibility review and refine uncovered empty, error, authorization, and mobile states.
- Browser visual automation is pending installation of the Playwright Chromium binary.
- Keep all preview writes inert and continue backend wiring only after the remaining UI review is accepted, one module at a time using the integration/validation gates above.
- Add secret scanning to CI and decide how to gate the current dependency findings after their remediation paths are evaluated.
- Confirm the CI workflow passes in GitHub Actions.
- Document and rehearse a safe database backup/restore process; local migrations are verified, but a restore drill is not yet complete.
- Configure and verify the chosen SMTP transport.
- Close the role-to-permission decision, then implement authorized assignment creation/revocation, delegation constraints, permission invalidation, and server-side MFA enforcement for privileged assignments.
- Keep organization onboarding, membership, dashboards, and business-data endpoints gated until their authorization and isolation tests pass.

## Open Questions

- API contract generation, client-state strategy, form validation, and test
  framework remain open per CH-07.
- Registration, sign-in, password recovery, verified email changes, progressive login throttling, and TOTP MFA enrollment/sign-in are implemented, but SMTP provider settings still need configuration and verification. Organization read access is limited to the implemented assignment policy; general role administration, the complete authorization matrix, privileged-role MFA enforcement, and platform-support access remain pending.
- The CI dependency audit is informational and reports existing advisories (including critical findings in the developer toolchain and high findings associated with Prisma); resolve them before making audit failures a merge gate.
- `npm audit` reports a moderate `minimatch` advisory in the development
  toolchain. The suggested forced fix would downgrade ESLint across a major
  version; resolve with a compatibility-safe update before CI hardening.

## Architecture Decisions

- Use npm workspaces with Next.js in `apps/web` and NestJS in `apps/api`.
- Store revocable opaque authentication sessions in PostgreSQL; store only SHA-256 token digests and keep idle/absolute timeout policy explicit at session creation.
- In presentation prototypes, use clearly labelled synthetic data only; never imply that it is live or persisted. Do not fake authentication, authorization, or successful backend actions.
- Emit operational logs as JSON; keep request logging separate from business audit events and omit raw URLs, query strings, and request bodies.

## Session Notes

- User requested a UI-first workflow. The first screen was clarified as the
  public landing page and sign-in visuals.
- The user subsequently expanded the UI-first scope to the full system before new backend feature work; synthetic previews and per-module wiring/validation gates were added.
- The backlog explicitly blocks dashboard and membership screens until
  tenant isolation and authorization are implemented and tested.
- The user changed the sequence to prioritize approximately 90% UI coverage before new backend feature work; prototype routes and their later wiring/validation gates are listed above.
- The initial dependency lockfile was regenerated after validation exposed an
  incomplete package install; the clean install now passes all web checks.
