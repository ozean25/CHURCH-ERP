# Church ERP

Church ERP is a multi-tenant church administration platform being built from
the product and technical specifications in [`Context/`](./Context/).

## Current development slice

The public landing page, account registration and email verification are
available. Verified accounts can sign in and out using revocable PostgreSQL
sessions, HttpOnly cookies and session-bound CSRF protection. New accounts
receive no organization, membership, or permissions. Organization assignments
and assignment-verified organization reads are implemented in a deliberately
limited scope. The workspace member directory and profile are connected to the
read-only, organization-scoped member APIs; member changes and other protected
business workflows are not implemented yet.
Password recovery is available with single-use email links and revokes existing
sessions when a reset is completed. Users can change their verified email after
current-password confirmation and verification of the new address. Login
applies progressive throttling without hard-locking an account. Accounts can
enroll a TOTP authenticator with one-time recovery codes; mandatory enforcement
for privileged roles is still gated on implementing role assignments.

Tenant context is established only after the API verifies an active
organization assignment and active organization and tenant. Protected tenant
reads require an authenticated session and an organization selector; a
client-supplied tenant ID is never authorization. PostgreSQL row-level security
and integration tests provide additional tenant isolation. The API now has
read-only, organization-scoped member directory and profile endpoints. Their
role allowlist is a limited implementation baseline, not the final role
matrix; member writes and other business workflows remain unavailable.
Sessions, email verification, password recovery, and email-change challenges
are stored in PostgreSQL; opaque authentication tokens are stored as SHA-256
digests. Passwords use Argon2id.

## Requirements

- Node.js and npm
- PostgreSQL 15 or newer

## Run the web app

```powershell
npm install
npm run dev:web
```

Open `http://localhost:3000`.

## Configure the API and database

1. Run `.\scripts\setup-local-postgres.ps1` from PowerShell. The script prompts
   for the local PostgreSQL administrator password without echoing it, creates
   `church_erp` and `church_erp_test`, generates separate migrator/runtime role
   passwords, authentication rate-limit, CSRF, and MFA encryption secrets,
   and writes them to the ignored, user-permission-restricted `.env`.
   Credentials are not printed.
2. Run `.\scripts\validate-local.ps1`. It generates the Prisma client, applies
   migrations to both local databases with the migrator role, runs Prisma
   validation, API unit and PostgreSQL isolation tests, and the web/API lint,
   typecheck, build, and API health-startup checks. The script reads credentials
   from `.env` without printing them.
3. Start the API with `npm run dev:api`. The health endpoint is
   `http://localhost:4000/api/v1/health`; dependency readiness is available at
   `http://localhost:4000/api/v1/health/ready`.

To enable registration and verification email, configure `AUTH_RATE_LIMIT_SECRET`,
`SMTP_URL`, `EMAIL_FROM`, and `PUBLIC_APP_URL` in the ignored `.env`; the local
PostgreSQL setup script generates the rate-limit secret.

For local email testing, run `.\scripts\configure-mailtrap-sandbox.ps1`. It
prompts for the Mailtrap sandbox credentials without echoing the password and
updates only the email settings in the ignored `.env`. Sandbox messages are
captured by Mailtrap and are not delivered to real inboxes. Do not use these
settings for production.

Registration collects an email address and a 15-256 character password at
`POST /api/v1/auth/registration/request`. It creates a pending account, stores
the Argon2id password hash, and sends a single-use, 30-minute verification
link. `POST /api/v1/auth/registration/complete` consumes the link, marks the
email verified, and activates the account. Sign-in is denied until then.
Registration never grants organization or tenant access. Passwords are not
silently truncated.

Registration is rate-limited by email and network. Passwords are hashed with
Argon2id and never logged or stored in plaintext.
Verification tokens are high-entropy random values; only their SHA-256 digests
are stored. If delivery fails, the challenge is removed and registration
returns a service-unavailable error; inspect sanitized API email events without
logging or sharing SMTP credentials, tokens, or recipient details.

The runtime login must remain a non-owner, non-superuser role without
`BYPASSRLS`. The migration connection is separate from the runtime connection.
Production deployments should use `db:migrate:deploy`, never `migrate dev`.
Some database objects cannot be expressed in `schema.prisma` (for example the
partial unique index on active organization assignments, RLS policies,
functions and triggers). They live only in reviewed migrations; do not accept a
`migrate dev` diff that would drop them.
Restrict `CORS_ORIGINS` to the exact web origins that need browser access.
Authentication rate limits are keyed on the client address. When the API runs
behind a reverse proxy or load balancer, set `TRUST_PROXY_HOPS` to the number
of trusted proxies in front of it (for example `1`); otherwise every request
appears to come from the proxy and all users share one limit. Leave it unset
(`0`) when clients connect directly, so a forged `X-Forwarded-For` is ignored.
The local bootstrap script is for a developer workstation only; production
role passwords must be provisioned through the deployment secret manager.

Password recovery and email-change verification require `SMTP_URL`,
`EMAIL_FROM`, and `PUBLIC_APP_URL`. Configure them in the ignored `.env`.
Recovery requests always return a generic response to avoid account
enumeration; delivery failures are logged without exposing account status.

Notification emails (DEC-117) are queued in the database and sent by a worker
inside the API every 30 seconds, one message per recipient, using the same
`SMTP_URL` and `EMAIL_FROM`. Each message is tried at most five times with
exponential backoff; recipients who turned a category off are skipped. Failures
are recorded on the outbox row as an error code only (no addresses). Set
`EMAIL_WORKER=off` to stop sending from an instance, and
`EMAIL_WORKER_INTERVAL_SECONDS` (1 to 3600) to change the interval. Several API
instances can run the worker safely: each message is claimed by one of them.
The local setup script generates separate `AUTH_RATE_LIMIT_SECRET` and
`CSRF_SECRET` values (at least 32 bytes) and a 32-byte base64url
`MFA_ENCRYPTION_KEY`. Provision all three as secrets in deployed environments.
Keep the MFA key stable and backed up securely: losing or rotating it without
re-encrypting enrolled secrets prevents MFA sign-in. Do not commit or log it.

Sign-in endpoints are `POST /api/v1/auth/login`,
`GET /api/v1/auth/session`, and `POST /api/v1/auth/logout`. Browser requests
must use credentials; the login response returns a CSRF token for the
`X-CSRF-Token` header on logout. The API requires an allowed `Origin` on
login and logout, and invalid or expired server-side sessions are rejected.
Session and CSRF cookies are `SameSite=Lax`, path-scoped to `/api/v1`, and
HttpOnly is enabled for the session cookie. Both cookies are Secure in
production. Configure exact `CORS_ORIGINS` values for the browser application.
Session length depends on the strictest role the person holds (DEC-105):
members 30 minutes idle and 7 days at most, church staff roles 30 minutes and
12 hours, Organization Administrators, Pastors and Finance Approvers 15 minutes
and 8 hours; it is fixed when the session starts. Sign-in refuses a network
address after 30 failed attempts in an hour
(successful sign-ins are not counted, DEC-097) and applies a HMAC-keyed
progressive delay per normalized email after failed attempts (100 ms up to a
2-second cap). The delay resets after successful sign-in or a 15-minute failure
window; accounts are not hard-locked by failed passwords. A correct password
for an account whose email is not yet verified returns `403` with code
`EMAIL_NOT_VERIFIED` and sends a fresh verification link (at most three an hour,
DEC-095); a wrong password always gets the generic `401`.

New passwords (registration, recovery and `POST /api/v1/auth/password/change`)
are checked against known breaches with the Pwned Passwords range API
(DEC-098): only the first five characters of the SHA-1 digest are sent, with
padded responses. A breached password returns `400` with code
`PASSWORD_BREACHED`; if the service is unreachable the password is accepted
and the failure is logged. Set `PASSWORD_BREACH_CHECK=disabled` for isolated
environments (the browser tests do). Changing the password signs out every
other session and keeps the current one. Security notices (DEC-099) are emailed
for password change or reset, two-step verification on or off, regenerated
recovery codes, and email change (to the previous address); a delivery failure
is logged and never undoes the change.

Emailed links (email verification, password recovery, email change) return
`400` when the link is invalid, expired or already used, so the page can say
so; the tokens are unguessable, so this reveals nothing about accounts. Each
registration request keeps the password chosen with it, and verifying a link
activates that password; using one link consumes the account's other pending
links.

Authenticator setup is available from the signed-in account panel. It requires
the current password and session-bound CSRF protection. TOTP secrets are
encrypted with AES-256-GCM before storage; accepted time steps cannot be reused.
Successful setup displays ten one-time recovery codes, stored only as SHA-256
digests. MFA login challenges expire after five minutes and accept either a
valid TOTP code or an unused recovery code. An account accepts at most ten wrong
codes in 15 minutes across all sign-in attempts (DEC-096). Password recovery and verified
email changes invalidate pending MFA login challenges; password recovery does
not disable MFA. The API provides MFA enrollment and login endpoints under
`/api/v1/auth/mfa/` and `/api/v1/auth/login/mfa`.
Once on, `POST /api/v1/auth/mfa/recovery-codes/regenerate` replaces the
recovery codes (current password plus an authenticator code) and
`POST /api/v1/auth/mfa/disable` turns two-step verification off (current
password plus an authenticator or recovery code); turning it off is refused
with `409 MFA_REQUIRED_BY_ROLE` while the person holds an Organization
Administrator or Pastor/Church Leader assignment (DEC-100), and signs out the
person's other sessions. `GET /api/v1/auth/sessions`,
`POST /api/v1/auth/sessions/:id/revoke` and
`POST /api/v1/auth/sessions/revoke-others` list and sign out the account's
own devices; sessions store only a coarse device label, never the raw
User-Agent.

Organization Administrator and Pastor/Church Leader assignments are usable only
when the account has an enrolled authenticator (DEC-082). The API enforces this
on every organization-scoped request; such an assignment without MFA is
omitted from the organization list and denied with a 403. Platform-support
access is not implemented.

## Organization access foundation

Authorization is centralized in `apps/api/src/authorization/`.
`permissions.ts` holds the executable role-to-permission matrix (the only place
roles are mapped to permissions) and the privileged-MFA role list. Every
organization-scoped route uses `OrganizationContextGuard` and declares the
permissions it requires with `@RequirePermissions(...)`; a route without a
declaration is denied, and a unit test fails if one is missing.

`GET /api/v1/tenants/available-organizations` lists active organizations in
which the signed-in account holds an active assignment that grants at least
one permission, plus organizations where the account's linked person has a
non-rejected membership (member self-service), each with the role and its
permissions. Select an organization with
the `x-organization-id` header. The API derives tenant context from the
verified assignment, or from an explicit account/person link for member
self-service. It never trusts a client-supplied tenant ID.
`GET /api/v1/tenants/current/context` returns the organization identity and the
caller's verified role and permissions for any resolvable context.
`GET /api/v1/tenants/current` and `GET /api/v1/tenants/current/organizations`
require `organization.read` (Organization Administrators, Pastors/Church
Leaders, and Read-only Auditors).

## Organization assignment administration

Organization Administrators (who must have MFA) manage roles in the selected
organization:

- `GET /api/v1/tenants/current/assignments` lists active assignments with the
  account email and role.
- `POST /api/v1/tenants/current/assignments` with `{ "email", "role" }`
  assigns a role to the account with that exact verified email (DEC-084).
  Missing and ineligible accounts receive the same `422` response, lookups are
  rate-limited to 30 per administrator per 15 minutes, and an existing active
  assignment returns `409`. Organization Administrator and Pastor roles require
  the person to have MFA. `MEMBER`, `TREASURER` and `FINANCE_APPROVER` cannot be
  assigned.
- `DELETE /api/v1/tenants/current/assignments/:assignmentId` revokes an
  assignment. Administrators cannot change their own access, and the last
  active administrator cannot be revoked (`409`).

Changes take effect on the affected account's next request and are recorded
as `organization.assignment.created` / `.revoked` audit events in the same
transaction. Write routes require the CSRF header.

## Member directory read foundation

The API exposes `GET /api/v1/members` for a paginated, searchable,
organization-scoped directory and `GET /api/v1/members/:memberId` for a
profile. Both require a verified session and an active organization selected
with the `x-organization-id` header; tenant context is derived from the
verified assignment. Directory query parameters are `page` (default 1),
`pageSize` (default 25, maximum 100), `q` (up to 100 characters), and
`status`.

Organization administrators, pastors/church leaders, membership secretaries,
and read-only auditors can read the basic directory/profile fields. A member
can read only their own non-rejected membership when an operator has
provisioned an explicit one-to-one account/person link. Ministry Leaders and
unassigned roles remain denied until ministry-scoped authorization is
implemented. Responses omit date of birth and contact details.

Membership Secretaries manage member records (DEC-087 to DEC-090); write routes
need the CSRF header:

- `POST /api/v1/members` adds a member with `givenName`, optional `middleName`,
  `familyName`, `membershipNumber` and `joinedOn` (YYYY-MM-DD). The record
  starts `PENDING_APPROVAL` and appears in the membership-request queue with
  `source: "STAFF_ADDED"`; the secretary who added it cannot approve or reject
  it. A staff-entered join date is kept on approval.
- `PATCH /api/v1/members/:memberId` corrects names, membership number or join
  date with a required `reason` (omitted fields are unchanged, `null` clears an
  optional field). Previous values are kept in membership history.
- `POST /api/v1/members/:memberId/status` with `status` (`ACTIVE`, `INACTIVE`
  or `TERMINATED`) and a required `reason`. Allowed moves: active ↔ inactive,
  active or inactive → terminated. Terminated is final.
- `GET /api/v1/members/:memberId/history` returns the membership's history,
  newest first.

## Attendance

Attendance follows DEC-091 to DEC-094; write routes need the CSRF header.
Dates and times are local to the organization's time zone.

- `POST /api/v1/attendance/sessions` records a gathering: `gatheringName`,
  `occurredOn` (YYYY-MM-DD), `occurredTime` (HH:MM), `headcountTotal`,
  `visitorCount`, and optionally `membershipIds` present (Pastors and
  Membership Secretaries only). The same gathering at the same time returns
  `409`; visitors plus marked members may not exceed the headcount.
- `PATCH /api/v1/attendance/sessions/:id` corrects totals, name or time with a
  required `reason` (Administrators, Pastors, Secretaries).
- `PUT /api/v1/attendance/sessions/:id/members` with `add` / `remove`
  membership ids (removals need a `reason`); only active or inactive members
  of the organization can be marked.
- `GET /api/v1/attendance/sessions?from=&to=`, `GET
  /api/v1/attendance/sessions/:id` and `GET /api/v1/attendance/summary?from=&to=`
  (inclusive local dates, at most 366 days). Totals are visible to
  Administrators, Pastors, Secretaries and Read-only Auditors; the list of
  members present only to Pastors and Secretaries.

Membership numbers are unique per organization, ignoring case and surrounding
spaces (`409` on conflict). Reactivation is refused with `409` while the person
is active in another organization of the same church (DEC-077).

To create a church and its first administrator in one step, have the future
administrator sign up, verify their email and turn on two-step verification,
then run:

```powershell
.\scripts\provision-organization.ps1 -Name "Grace Fellowship" -Type CHURCH `
  -AdminEmail admin@example.com -OperatorName "Your name"
```

`-Type` is `CHURCH`, `CONGREGATION`, `BRANCH`, `DENOMINATION` or
`OTHER_APPROVED_UNIT`; `-TimeZone` defaults to `Africa/Lusaka`. The script asks
you to type `PROVISION`, then creates an active tenant and organization, records
an `organization.provisioned` audit event and assigns the first administrator
with the checks below, all in one transaction: if any check fails (unknown
email, no two-step verification, a church with the same name in any letter
case), nothing is created. Further administrators and other roles are then
assigned from the workspace.

To suspend, reactivate or close an organization (DEC-115), give its ID, the
action, a reason and your name; the script asks you to type the action to
confirm:

```powershell
.scriptsset-organization-status.ps1 -OrganizationId <uuid> -Action suspend `
  -Reason "Unpaid invoice since October" -OperatorName "Your name"
```

A suspended organization cannot be opened by anyone until it is reactivated.
Closing is final, ends the unit's relationship to its church, and is refused
for a church that still has open branches or congregations. Every change is
audited with the reason.

For an organization that already exists, the first organization administrator
can be provisioned through the controlled operator bootstrap. For local
development, after migrations have been applied, enter the IDs and operator
identity when prompted:

```powershell
$userAccountId = Read-Host "Verified MFA account UUID"
$organizationId = Read-Host "Active organization UUID"
$operatorName = Read-Host "Operator identity"
.\scripts\bootstrap-first-organization-admin.ps1 `
  -UserAccountId $userAccountId `
  -OrganizationId $organizationId `
  -OperatorName $operatorName
```

The target account must be active, email-verified, and enrolled in MFA; the
organization and tenant must be active; and no active organization
administrator may already exist. The operation records an audit event and
revokes the target account's current sessions, so that administrator must sign
in again with MFA. This is a local operator workflow, not a production
provisioning or general assignment-management interface. Do not use it for
production until an appropriately controlled operator process is established.

Password recovery uses `POST /api/v1/auth/password-recovery/request` and
`POST /api/v1/auth/password-recovery/complete`; the web flows are available at
`/forgot-password` and `/reset-password`. Recovery tokens expire after 30
minutes, are single-use, and are stored only as digests. A successful reset
revokes all active sessions and outstanding recovery links. Invalid recovery
links produce the same generic completion response as valid links.

Signed-in users can request an email change from the sign-in page's account
panel. The request requires the current password and the session-bound CSRF
token; the original address remains active until the new address is verified.
Confirmation revokes active sessions and outstanding recovery/change links.
The API endpoints are `POST /api/v1/auth/email-change/request` and
`POST /api/v1/auth/email-change/complete`; the verification page is
`/verify-email-change`.

API responses include an `X-Correlation-Id`. Valid UUID correlation IDs
supplied by trusted callers are propagated; invalid values are replaced.
Structured HTTP logs include the correlation ID, route template, status, and
duration, but omit query strings and request bodies. The liveness route does
not check dependencies; the readiness route returns `503` if PostgreSQL is
unavailable. API errors use a consistent response with `statusCode`, `code`,
`message`, and `requestId`; unhandled server errors return a generic message
and never expose exception details.

## Validate

```powershell
npm run lint:web
npm run typecheck:web
npm run build:web
npm run prisma:validate
npm run lint:api
npm run typecheck:api
npm run build:api
```

Browser tests use Playwright against the production web build. Install the
browser once, then build and run:

```powershell
npx --workspace @church-erp/web playwright install chromium
npm run build:web
npm run test:e2e:web
```

`npm run test:e2e:web` stubs the API at the network layer, so it verifies UI
behaviour for given server responses.

`npm run test:e2e:web:api` is the real end-to-end suite: browser, web app, API
and the PostgreSQL `*_test` database, with nothing stubbed. It needs
`npm run build:api` and `npm run build:web` first, the
`TENANT_ISOLATION_TEST_DATABASE_URL` and `TENANT_ISOLATION_SETUP_DATABASE_URL`
variables (as for the integration tests), and free ports 4000 and 3101; it
refuses to reuse a running development API. Each run seeds its own accounts
and organizations through the migration role, generates throwaway MFA, CSRF
and rate-limit secrets for the API it starts, signs in through the real login
screen (including TOTP for the administrator), and removes its data afterwards.
`.\scriptsalidate-local.ps1` runs both suites.

The PostgreSQL integration suite requires a dedicated `*_test` database with
the migrations applied. `.\scripts\validate-local.ps1` configures the
restricted `church_erp_runtime` URL for application tests and a separate
`church_erp_migrator` URL for controlled assignment-fixture setup. Prefer that
script for a complete local run. When invoking the suite directly, provide
`TENANT_ISOLATION_TEST_DATABASE_URL` (runtime role) and
`TENANT_ISOLATION_SETUP_DATABASE_URL` (migrator role, test database only),
then run:

```powershell
npm run test:api:integration
```

The suite verifies both connection roles and refuses test databases that are
not named with the `_test` suffix. The setup URL must never point to a
production database.

The organization-assignment migration and tenant-isolation integration suite
have been applied and verified locally. The project is not production-ready
until the complete role matrix, role-based MFA enforcement, assignment
administration, CI, backup/restore validation, and operational controls are
complete.

The GitHub Actions CI workflow runs the web and API checks against disposable
PostgreSQL databases and executes the tenant-isolation integration suite on
pushes to `main`/`master` and on pull requests.
It also uploads an npm dependency audit report for 14 days. The report is
currently informational while existing advisories, including fixes that may
require major-version upgrades, are evaluated; dependency findings do not
silently block unrelated work.
