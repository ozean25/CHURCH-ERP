# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- Phase 3 — Identity, authentication and authorization (in progress)

## Current Goal

- Complete the conservative organization-access foundation without treating it
  as approval of the open role matrix or enabling member/business-data access.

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

## In Progress

- The narrow organization-read access foundation is implemented and locally validated. The complete role matrix, general assignment/delegation/revocation workflows, permission-cache invalidation, platform-support access, and role-based MFA enforcement remain pending.

## Next Up

- Add secret scanning to CI and decide how to gate the current dependency findings after their remediation paths are evaluated.
- Confirm the CI workflow passes in GitHub Actions.
- Document and rehearse a safe database backup/restore process; local migrations are verified, but a restore drill is not yet complete.
- Configure and verify the chosen SMTP transport.
- Close the role-to-permission decision, then implement authorized assignment creation/revocation, delegation constraints, permission invalidation, and server-side MFA enforcement for privileged assignments.
- Build organization onboarding/administration after its workflow decisions are closed; keep membership, dashboards, and business-data endpoints gated until their authorization and isolation tests pass.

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
- Keep the initial UI static and explicit about unavailable authentication; do
  not fake successful sign-in or use fabricated member data.
- Emit operational logs as JSON; keep request logging separate from business audit events and omit raw URLs, query strings, and request bodies.

## Session Notes

- User requested a UI-first workflow. The first screen was clarified as the
  public landing page and sign-in visuals.
- The backlog explicitly blocks dashboard and membership screens until
  tenant isolation and authorization are implemented and tested.
- The initial dependency lockfile was regenerated after validation exposed an
  incomplete package install; the clean install now passes all web checks.
