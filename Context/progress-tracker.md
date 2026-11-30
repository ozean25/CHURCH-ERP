# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- Authorization, organization-scoped validation, and remaining MVP workflow wiring are now the active implementation priority.

## Current Goal

- Work through the remaining "wire later / validate" backlog in order, starting with the authorization matrix, assignment enforcement, and the remaining dashboard/member/workflow validation gates. Keep every unimplemented route fail-closed and clearly identify synthetic UI data until its backend contract has been implemented and verified.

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
- Implemented public registration with a single-use email-verification challenge and password collection at signup; the flow was temporarily revised and is now restored by the user's current requirement.
- Added Argon2id password hashing with a 15-character minimum and 256-character maximum, PostgreSQL-backed HMAC-keyed network/email rate limits, and SMTP-based verification delivery configuration.
- Added registration API endpoints and responsive registration/verification screens. Registration does not grant organization or tenant permissions.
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
- Restored the requested email-verification-before-sign-in behavior: registration collects the email and password up front, creates a pending account, sends a hashed-token challenge, and activates the account only after successful token consumption. Verification does not ask users to re-enter their password; rate limits, one-time token consumption, expiry, SMTP failure cleanup, and non-enumerating responses are retained.
- Revalidated registration with PostgreSQL: signup, blocked pre-verification sign-in, token consumption, activation, and subsequent sign-in pass. API unit tests pass (113 passed, 10 skipped); Prisma validation, API/web lint, type checks, and production builds pass. The full integration suite has one separate tenant-isolation permission assertion failure (expected permission list omits permissions present on the organization administrator context); its other nine tests, including registration, pass. Live SMTP delivery and browser visual checks remain unverified.
- Applied the password-recovery migration to both local PostgreSQL databases; full validation passed with 50 API unit tests, 6 PostgreSQL integration tests, API/web lint, type checks, builds, and health probes. Sign-in rechecks the credential hash before accepting a session to prevent a concurrent password reset from leaving a newly-created session active.
- Kept organization/tenant routes fail-closed because verified authentication alone does not grant an organization assignment or authorization.
- Added tenant-consistent organization assignments with RLS, session-protected organization selection, and a server-verified `organization.read` policy limited to organization administrators, pastors/church leaders, and read-only auditors.
- Added a controlled first-organization-administrator bootstrap. It requires an active, verified, MFA-enrolled account and active organization/tenant, refuses when an active administrator exists, revokes the target's active sessions, and writes an audit event.
- Applied the organization-assignment migration to both local PostgreSQL databases. The full local validation script passed: 72 API unit tests, 6 PostgreSQL integration tests, Prisma validation, API/web lint, type checks, production builds, and API liveness/readiness probes.
- Added an authenticated organization workspace that lists only server-authorized assignments, rechecks the selected organization through the tenant guard, stores only the active organization ID in session-scoped browser storage, cancels stale selection requests, and exposes organization/tenant metadata without member or business data.
- Refined the organization-access experience with responsive selection and verification states, server-provided organization and tenant status, and a clear boundary message; corrected the stylesheet scope so the workspace renders for all motion preferences.
- Added a presentation-only workspace shell and responsive UI previews for overview, members, membership requests, transfers, attendance, events, ministries, announcements, reports, subscription, and organization settings. Preview data was synthetic and clearly labelled; write actions were disabled and member search/status filters initially operated only on local sample records.
- Expanded the preview to cover organization setup/structure, assignments and roles, duplicate review, audit/activity history, controlled exports, account profile/notification/security screens, workflow forms and detail views, announcement/transfer/request review panels, a local event-calendar toggle, platform operations, and preview-only legal notice pages.
- Added clear public landing-page entry points, mobile workspace navigation, app loading/error/not-found states, presentation-only subscription lifecycle and payment/evidence layouts, and dedicated platform administration navigation for organizations, subscriptions, support access, audit, operations, and configuration.
- Drafted organization-assignment list/create/revoke routes and service logic. **Not functional and now gated fail-closed (2026-11-30):** the runtime role has SELECT-only grants on `organization_assignments` and RLS limits rows to the caller's own assignment, so list returned only the caller's row and create/revoke failed at the database. No migration accompanied the change; unit tests passed only because Prisma was mocked. The assignment permissions are withheld from every role until the database support, API rework and integration tests land (plan increments 2–3).
- Added the organization dashboard summary authorization gate to require the verified organization read permission before returning live org-scoped summary counts.
- Added MFA enrollment checks for `ORGANIZATION_ADMINISTRATOR` and `PASTOR_CHURCH_LEADER` on the organization-metadata path. The member-data path initially lacked them; fixed by increment 1 below (DEC-082).
- Browser testing (2026-11-30): added `@playwright/test` 1.65.1 (exact pin, web dev dependency) with desktop and mobile Chromium projects against the production build, `npm run test:e2e:web`, a CI step that installs Chromium and uploads the report on failure, and a step in `validate-local.ps1`. The first specs stub the API at the network layer (UI-contract tests) and verify organization selection for Membership Secretary, member and administrator contexts, rejection of a context response for a different organization, the empty state, and the dashboard's not-permitted state; 12 pass. Reintroducing the original 1b defect made 4 fail. Browser checks for 1b and 1c are therefore complete at the UI-contract level; authenticated end-to-end tests against the real API remain pending.
- Increment 1c member self-service organization listing (2026-11-30): added migration `20261130120000_member_self_membership_listing` with the purpose-scoped `memberships_linked_person_listing` RLS policy (keyed on transaction-local settings, deliberately not referencing `account_person_links` to avoid policy recursion). `available-organizations` now includes organizations where the caller's linked person has a non-rejected membership, as MEMBER with self-service permissions, excluding organizations covered by a permission-granting assignment. Unit tests cover listing, exclusion and the empty case; PostgreSQL integration tests cover the listing, exclusion of a rejected membership, and that the policy reveals nothing without its purpose flag or in another tenant. Selection-screen copy no longer says only assigned organizations are listed.
- Increment 1b web organization selection (2026-11-30): the organization screen verifies a selection through `GET /tenants/current/context`, shows the server-verified role, requests tenant details only when the role includes `organization.read`, and links to the workspace; the stale "member information unavailable" notice was replaced. The dashboard shows a non-error "not included in your role" state on HTTP 403 instead of a retry prompt. A PostgreSQL integration assertion covers a Membership Secretary listing, resolving and describing their organization without `organization.read`. Web lint, type check and build pass; browser verification awaits the Playwright install.
- Increment 1 central authorization policy (2026-11-30): added `apps/api/src/authorization/` with the executable role→permission matrix, one `OrganizationContextService` resolver and one `OrganizationContextGuard` with per-route `@RequirePermissions` declarations (undeclared routes are denied), replacing `TenantGuard`, `MemberAccessGuard` and their two role allowlists. Privileged MFA is now enforced on every organization-scoped route, closing the member-directory bypass for administrators/pastors without MFA. Hard-coded `MEMBERSHIP_SECRETARY` checks in the request and transfer services became permission checks, with in-transaction re-verification of the context's exact role; transfer review now requires the stage-specific permission. `available-organizations` now lists every permission-granting assignment (fixing Membership Secretaries being unable to select their organization) with its role and permissions, and `GET /tenants/current/context` exposes the caller's verified context. Added golden-matrix tests for every role × permission pair, resolver and guard tests, and a coverage test requiring a permission declaration on every guarded route; mutation checks confirmed the tests catch a removed MFA check, an unintended grant and a missing declaration. Recorded DEC-082–DEC-085.
- Increment 0 stabilization (2026-11-30): withheld non-functional assignment permissions, added CSRF protection and UUID validation to the revoke route, added a regression test requiring the CSRF guard on every state-changing session route, and removed the `context/` `.gitignore` rule that (case-insensitively on Windows) hid new `Context/` files from git.
- Synthetic data remains marked as preview content outside the connected member reads; no fake authentication, real file uploads, privileged actions, or unapproved mutations were introduced. Existing organization access and identity flows remain separate.
- Validated the expanded web UI with ESLint, TypeScript, and a production build; all passed. Production HTTP smoke checks returned 200 for 53 public, workspace, form, detail, and platform routes. Browser visual automation could not run because the Playwright Chromium binary is not installed.
- Added tenant-scoped `Person`, explicit one-to-one `AccountPersonLink`, and organization-scoped `Membership` data with RLS and read-only runtime grants. Family name is optional, following the approved UX/privacy refinement.
- Added authenticated `GET /api/v1/members` and `GET /api/v1/members/:memberId` endpoints with role-scoped reads, pagination/search/status filtering, profile minimization, and member self-read only through a pre-provisioned account/person link. No member write or lifecycle workflows were added.
- Applied the member-directory migration to local development/test databases. Full local validation passed: Prisma validation, 86 API unit tests (8 skipped), 8 PostgreSQL integration tests, API/web lint, type checks, builds, and API health/readiness checks. A subsequent focused member-service run passed all 5 tests, including formatting when no family name is available.
- Connected the workspace member directory and profile routes to the read-only member APIs. Search, status filtering, server pagination, organization context, request cancellation, and explicit loading/error/empty states are implemented; synthetic member rows and unsupported profile history were removed. Member creation remains disabled.
- Web lint, type checking, and production build passed. Browser checks confirmed that the directory requires an organization selection and exposed/fixed the dynamic member-profile route allowlist. Authenticated live-data behavior still requires a valid session and assignment.
- Connected the account profile and security screens to the authenticated session-read API. The screens show the signed-in email and verification state, MFA enrollment state, and current session expiry without persisting session data; account mutations and remote-session management remain unavailable.
- Web lint, type checking, and the production build passed after account wiring. Browser visual verification remains blocked because the Playwright Chromium binary is not installed; authenticated account data still requires a valid signed-in session.
- Added a repository secret scan to CI so committed credentials are detected before merge. The existing npm audit remains visible as a non-blocking report while dependency remediations are evaluated.
- Wired the workspace shell to the live session and organization APIs so the sidebar, breadcrumb, and account/organization labels reflect the verified signed-in account and active organization instead of static preview labels when the backend is available.
- Recorded the approved membership-request contract: verified-account self-service, minimal applicant fields, authenticated active-organization finder, same-tenant account/person reuse, distinct verification and approval states, and Membership Secretary review only until scoped permission grants exist.
- Implemented the membership-request API, owner-only list/detail reads, active-organization finder, reviewer queue and state decisions, transactional audit events, RLS/grants, and a live request form/queue/detail UI. API/web builds, lint, type-checks, Prisma validation, and 95 API tests pass. Authenticated PostgreSQL workflow coverage specific to membership requests remains pending.
- Implemented the approved same-tenant membership-transfer contract: member/self or secretary/on-behalf initiation with authorization recording, source release followed by receiving acceptance, atomic membership transition, audit events, strict transfer RLS, and member/queue/detail UI wiring. Both transfer RLS migrations are applied to the local development and test databases; all 99 API unit tests and 9 PostgreSQL integration tests pass, including transfer disclosure, staged approvals, atomic completion, concurrency, and tenant-isolation cases. API/web lint, type checks, and production builds pass. Fixed module-level guard dependency registration; the API starts successfully and both liveness and PostgreSQL readiness probes pass. Authenticated browser-flow validation remains pending.

## In Progress

- Improved registration confirmation with explicit next steps and Mailtrap inbox guidance, and made sign-in failures explain the email-verification requirement without disclosing account existence. Added a local Mailtrap configuration script that securely prompts for the SMTP password and updates only ignored `.env` email settings. Web lint, type checking, production build, and rendered registration-page checks pass; the setup script still must be run with the full SMTP password because the shared value was masked. The existing Brevo SMTP URL has not been replaced, and no email was sent.
- The primary MVP user-facing route inventory is now represented by responsive preview screens, forms, and workflow details. A targeted review of the workspace shell/dashboard, organization access, members, requests, transfers, and auth states fixed unsupported request-count/sample values and an organization-load failure that had also appeared as a signed-in/no-access state. Web lint, type checking, production build, and manual browser checks of dashboard preview and organization API failure/retry pass. Full route, mobile keyboard, screen-reader, and comprehensive edge-state review remain; the exact "90%" target is not a measured release gate.
- The member directory/profile API and UI are connected. Member creation/updates, complete membership-history screens, and authenticated end-to-end testing remain pending. Self-read needs an operator-provisioned account/person link; Ministry Leader access remains denied pending ministry-scoped authorization.
- Account profile/security screens expose only fields from the authenticated current-session read. Profile updates, notification preferences, account-wide session listing/revocation, and authenticated end-to-end verification remain pending.
- The complete role matrix, general assignment/delegation/revocation workflows, permission-cache invalidation, platform-support access, and role-based MFA enforcement remain pending.

## UI Prototype â€” Wire Later / Validate

| UI area | Backend wiring deferred | Validation required before live use |
|---|---|---|
| Workspace shell and organization switcher | Replace sample organization/account labels with verified session and assignment data; connect selector to the existing organization access flow. | Session expiry/revocation, authorized organization list, switch revalidation, direct-link denial, stale-request cancellation, keyboard/mobile navigation, and screen-reader labels. |
| Overview dashboard | Connect the approved organization-scoped summary endpoint for member totals, review queue, and active assignments. Keep event, announcement, and attendance widgets preview-only until their contracts and calculations are approved. | Define each metric's calculation, scope, freshness, and role visibility; verify tenant isolation, permission checks, empty/error/loading states, and no cross-organization cache leakage. |
| Members and duplicate review | Directory/profile reads are connected to the implemented APIs. Add create/update, membership lifecycle, duplicate-candidate services, and resolution actions only after policies and permissions are approved. | Validate authenticated UI/API behavior, approved role/field access, privacy and minimization, pagination/filter semantics, human-only duplicate review, audit events, RLS/cross-tenant isolation, and destructive-action confirmation. |
| Membership requests | API and UI are wired for verified self-service submission, requester-owned reads, minimal organization discovery, and Membership Secretary review. The requester self-review block and one-active-membership-per-tenant rule are confirmed. | Run authenticated PostgreSQL workflow tests; verify state transitions, actor permissions, duplicate submissions, audit rollback, RLS/cross-tenant isolation, and concurrent/repeated decisions. |
| Transfers | The approved same-tenant list/detail/initiation/review API and UI are connected; PostgreSQL migrations and RLS/concurrency integration tests pass. | Authenticated browser-flow validation remains pending. Notifications, cancellation, and cross-tenant transfer remain out of scope. |
| Attendance | Connect gathering lists, recording, correction, and summaries. | Define attendance units/scope and correction policy; test duplicate submissions, write permissions, time zone/date handling, tenant boundaries, and summary calculations. |
| Events | Connect event CRUD, publication, attendance linkage, and calendar data. | Validate event lifecycle, time zones, accessible calendar/list behavior, permissions, audit events, and authorization on every operation. |
| Ministries | Connect ministry directory, assignment, leadership, and participation data. | Resolve ministry scope and role/participant visibility; validate tenant isolation, delegation, and membership-data exposure. |
| Announcements and notification inbox | Connect drafts, recipient resolution, scheduling, publication, delivery, notifications, and own-notification endpoints. | Validate audience authorization, recipient scope, delivery-provider behavior, publication state, failure/retry handling, preference enforcement, audit events, and do-not-claim-delivery semantics. |
| Reports and exports | Connect approved report definitions, export request/status, secure file storage, and authorized download services. | Approve calculations and data scope; test report/export-specific permissions, justified purpose, audit, secure download expiry, partial failures, and tenant isolation. |
| Subscription and payment | Connect subscription, coverage, entitlement, manual payment submission/verification, and restricted-state data. | Finalize commercial terms, plan limits, grace/restriction rules, payer separation, evidence file controls, no implicit data access, audit, and entitlement enforcement. |
| Organization settings, onboarding, and hierarchy | Connect approved profile, hierarchy, configuration, onboarding, suspension, closure, and organization-relationship workflows. | Resolve onboarding/verification and hierarchy policies, retention/separation rules, assignment authority, privileged MFA, audit, and tenant-boundary effects. |
| Assignments, roles, and organization audit | Connect effective assignments/permission catalog, role delegation/revocation, permission invalidation, and append-only audit APIs. | Close the complete role matrix, delegation rules, privileged MFA and revocation latency; validate deny-by-default behavior, audit integrity, and tenant scope. |
| Account profile, notifications, and security | Current-session profile and security status reads are connected; retain the existing authenticated login/recovery/email/MFA flows as authoritative. Profile updates, notification preferences, and account-wide session management remain unwired. | Validate CSRF/session handling, MFA/recovery/email-change behavior, notification preference policy, permissions, audit events, and responsive/accessibility requirements. |
| Platform operations | The UI-only control plane has organization, subscription, support, audit, health/operations, and configuration views; connect them to dedicated platform APIs. | Define support-access authorization and audit policy; validate privileged role checks, justification, time limits, tenant isolation, operational signals, and audited changes. |
| Forms and workflow details | Replace local preview forms and record fixtures with approved API contracts; keep form controls/write actions inert until integration. | Validate server-side field rules, accessible errors, unsaved-change behavior, idempotency, confirmation and error states, workflow concurrency, and no success-shaped fallback. |
| Legal pages | Replace privacy/terms preview placeholders with legally reviewed and approved documents. | Legal, data-protection, customer-contract, commercial, and accessibility review before public launch. |
| Shared UI states | Connect loading, empty, network, authorization, error, and completion states to actual server responses and telemetry standards. | Manual keyboard/screen-reader/responsive checks; contrast, reduced motion, WCAG 2.2 AA, localized date/time behavior, and safe error language. |

Prototype completion is not feature completion. Do not enable a screen's
mutations or present its synthetic records as live data until its wiring and
validation above are completed.

## Authorization Delivery Plan (approved 2026-11-30)

| # | Increment | Status |
|---|---|---|
| 0 | Stabilize `main`: gate non-functional assignment permissions, CSRF on revoke, `.gitignore` fix, tracker correction | Complete |
| 1 | Central authorization policy: one machine-readable role→permission map, one organization-context resolver and guard, per-route permission declaration, uniform privileged-MFA enforcement, role × permission allow/deny tests | Complete |
| 1b | Web: verify organization selection with `GET /tenants/current/context` (any permitted role, not only `organization.read`) so Membership Secretaries can enter the workspace; distinct dashboard state when the role lacks the summary | Complete; browser-verified |
| 1d | Web: drive workspace navigation from the verified permissions as a usability aid (server enforcement unchanged) | Not started |
| 1c | Member self-service organization listing: RLS policy letting an account read memberships of its linked person, then list those organizations in `available-organizations` | Complete; browser-verified |
| 2 | Assignment-administration database support (migration only): org-admin-scoped RLS read/write without policy recursion, partial unique index on active assignments, PostgreSQL integration tests incl. concurrency | Not started |
| 3 | Assignment-administration API: re-enable permissions, 409 on conflict, atomic audit on create/revoke, delegation limits (DEC-083), email-based target lookup (DEC-084), one role per organization (DEC-085), last-administrator protection | Not started |
| 4 | Assignment-administration UI wiring | Not started |

## Next Up

- Continue the cross-route manual UX/accessibility review for remaining platform/account/preview routes, including mobile keyboard and screen-reader states.
- Add authenticated browser tests against the real API and a seeded `_test` database (current Playwright specs stub the API and verify UI behaviour only).
- Add automated accessibility checks (for example axe) to the Playwright suite.
- Keep unapproved preview writes inert and continue backend wiring one module at a time using the integration/validation gates above.
- Add secret scanning to CI and decide how to gate the current dependency findings after their remediation paths are evaluated.
- Confirm the CI workflow passes in GitHub Actions.
- Document and rehearse a safe database backup/restore process; local migrations are verified, but a restore drill is not yet complete.
- Configure and verify the chosen SMTP transport.
- Close the role-to-permission decision, then implement authorized assignment creation/revocation, delegation constraints, permission invalidation, and server-side MFA enforcement for privileged assignments.
- Keep member mutations/lifecycle, transfers, organization onboarding, dashboards, and other business-data endpoints gated until their policies are resolved and authorization/isolation tests pass.

## Open Questions

- Resolved 2026-11-30 (see CH-01 DEC-082–DEC-085): privileged MFA roles, administrator delegation, assignment target identification, and one role per account per organization.

- API contract generation, client-state strategy, and form validation remain open per CH-07. Test frameworks in use: Vitest (API unit/integration) and Playwright (web browser tests).
- Registration, sign-in, password recovery, verified email changes, progressive login throttling, and TOTP MFA enrollment/sign-in are implemented, but SMTP provider settings still need configuration and verification. Organization reads, member directory/profile reads, membership requests, and the approved same-tenant transfer workflow use scoped policies; the complete authorization matrix, general role administration, privileged-role MFA enforcement, and platform-support access remain pending.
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
- The user later deferred SMTP/auth troubleshooting and prioritized backend wiring across the UI. The read-only member API was approved with tenant-scoped people, explicit account/person links for self-read, no Ministry Leader directory access until ministry scoping exists, and optional family names.
- The initial dependency lockfile was regenerated after validation exposed an
  incomplete package install; the clean install now passes all web checks.
