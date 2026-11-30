# API & Service Communication Contracts

The repository exposes a versioned REST API with 34 HTTP endpoints, consumed by the web client; internal business modules communicate through direct calls. Membership requests and same-tenant membership transfers support authenticated self-service or organization-scoped workflows with server-enforced authorization.

## Service Catalog

| Service | Port | Category | Purpose |
|---|---:|---|---|
| Web (`@church-erp/web`) | 3000 (development default) | Client | Next.js workspace and public account flows |
| API (`@church-erp/api`) | 4000 (default; configurable) | API Layer / Business | NestJS REST API, authentication, authorization, membership requests/transfers, and dashboard summary |
| PostgreSQL | Defined by `DATABASE_URL` | Infrastructure | Persistent identity, organization, membership, assignment, and audit data |

The web and API are separate npm workspaces. No Docker Compose, service-discovery, or deployment manifest defining additional services was found in the repository. The database port and production service ports depend on deployment configuration.

## API Endpoints Inventory

All application routes are prefixed with `/api/v1`. The auth routes apply DTO validation with transformation, whitelisting, and rejection of unknown fields. Explicit response codes are noted where set by the controller; otherwise NestJS defaults apply.

| Service | Method | Path | Request Type | Response Type |
|---|---|---|---|---|
| Auth | POST | `/api/v1/auth/registration/request` | `RequestRegistrationDto` | Message response; 202 |
| Auth | POST | `/api/v1/auth/registration/complete` | `CompleteRegistrationDto` | Message response; 200 |
| Auth | POST | `/api/v1/auth/password-recovery/request` | `RequestPasswordRecoveryDto` | Message response; 202 |
| Auth | POST | `/api/v1/auth/password-recovery/complete` | `CompletePasswordRecoveryDto` | Message response; 200 |
| Auth | POST | `/api/v1/auth/email-change/request` | `RequestEmailChangeDto` | Message response; 202; session and CSRF required |
| Auth | POST | `/api/v1/auth/email-change/complete` | `CompleteEmailChangeDto` | Message response; 200 |
| Auth | POST | `/api/v1/auth/login` | `LoginDto` | Login result or MFA challenge; sets session cookies after completed login |
| Auth | POST | `/api/v1/auth/login/mfa` | `CompleteMfaLoginDto` | Login result; sets session cookies |
| Auth | POST | `/api/v1/auth/mfa/enrollment/start` | `StartMfaEnrollmentDto` | MFA enrollment result; session and CSRF required |
| Auth | POST | `/api/v1/auth/mfa/enrollment/complete` | `CompleteMfaEnrollmentDto` | MFA enrollment result; session and CSRF required; clears session cookies |
| Auth | GET | `/api/v1/auth/session` | Session cookie | Account and session-expiry data plus CSRF token |
| Auth | POST | `/api/v1/auth/logout` | Session cookie and CSRF header | Empty response; 204 |
| Tenant | GET | `/api/v1/tenants/available-organizations` | Authenticated session | Authorized organization list |
| Tenant | GET | `/api/v1/tenants/current/context` | `X-Organization-ID` and authenticated session | Organization identity plus the caller's verified role and permissions |
| Tenant | GET | `/api/v1/tenants/current` | `X-Organization-ID` and authenticated session | Authorized tenant summary or `null` |
| Tenant | GET | `/api/v1/tenants/current/organizations` | `X-Organization-ID` and authenticated session | Authorized organization list |
| Tenant | GET | `/api/v1/tenants/current/assignments` | `X-Organization-ID`, session; `organization.assignment.read` | `{ items: Assignment[] }` (id, userAccountId, email, role, createdAt) |
| Tenant | POST | `/api/v1/tenants/current/assignments` | `CreateOrganizationAssignmentDto` (`email`, `role`), `X-Organization-ID`, session, CSRF; `organization.assignment.create` | `Assignment`; 201. 400 non-assignable role, 403 self, 409 duplicate, 422 no eligible account, 429 rate limited |
| Tenant | DELETE | `/api/v1/tenants/current/assignments/:assignmentId` | UUID, `X-Organization-ID`, session, CSRF; `organization.assignment.revoke` | `{ id, userAccountId, role, revokedAt }`. 403 self, 404 not found, 409 last administrator |
| Members | GET | `/api/v1/members` | `ListMembersQueryDto` and `X-Organization-ID` | Paginated member list |
| Members | GET | `/api/v1/members/:memberId` | UUID path parameter and `X-Organization-ID` | Member record |
| Members | POST | `/api/v1/members` | `CreateMemberDto`, `X-Organization-ID`, session, CSRF; `member.create` | Member (`PENDING_APPROVAL`); 201. 400 invalid date, 409 duplicate membership number |
| Members | PATCH | `/api/v1/members/:memberId` | `CorrectMemberDto` (fields + required `reason`), CSRF; `member.update` | Member. 400 no change, 404, 409 duplicate number or transferred/rejected |
| Members | POST | `/api/v1/members/:memberId/status` | `ChangeMemberStatusDto` (`status`, `reason`), CSRF; `membership.status.manage` | Member. 404, 409 disallowed move, concurrent change, or active elsewhere |
| Attendance | GET | `/api/v1/attendance/summary` | `from`, `to` (local dates), `X-Organization-ID`; `attendance.summary.read` | Totals, average and per-gathering breakdown |
| Attendance | GET | `/api/v1/attendance/sessions` | `from`, `to`; `attendance.summary.read` | `{ timeZone, items: Session[] }` (max 500) |
| Attendance | GET | `/api/v1/attendance/sessions/:sessionId` | UUID; `attendance.summary.read` | Session with history; `members` only with `attendance.read` |
| Attendance | POST | `/api/v1/attendance/sessions` | `RecordSessionDto`, CSRF; `attendance.record` (+ `attendance.member.mark` with members) | Session; 201. 400 counts or date, 409 duplicate, 422 ineligible member |
| Attendance | PATCH | `/api/v1/attendance/sessions/:sessionId` | `CorrectSessionDto` (+ `reason`), CSRF; `attendance.update` | Session. 400 no change, 404, 409 duplicate or headcount |
| Attendance | PUT | `/api/v1/attendance/sessions/:sessionId/members` | `UpdateSessionMembersDto`, CSRF; `attendance.member.mark` | Session. 400, 404, 409 headcount, 422 ineligible member |
| Members | GET | `/api/v1/members/:memberId/history` | `X-Organization-ID`; `membership.history.read` | `{ items: HistoryEntry[] }` newest first |
| Dashboard | GET | `/api/v1/dashboard/summary` | `X-Organization-ID` and authenticated session | `DashboardSummary` |
| Membership requests | GET | `/api/v1/membership-requests/organizations` | `ListRequestableOrganizationsQueryDto` and authenticated session | Paginated `RequestableOrganization` list; only active organization ID, name, and type |
| Membership requests | POST | `/api/v1/membership-requests` | `CreateMembershipRequestDto`, session cookie, and CSRF header | `MembershipRequest` response; 201 |
| Membership requests | GET | `/api/v1/membership-requests/mine` | `ListMembershipRequestsQueryDto` and authenticated session | Paginated requester-owned `MembershipRequest` list |
| Membership requests | GET | `/api/v1/membership-requests/mine/:requestId` | UUID path parameter and authenticated session | Requester-owned `MembershipRequest` detail |
| Membership requests | GET | `/api/v1/membership-requests` | `ListMembershipRequestsQueryDto`, `X-Organization-ID`, and authenticated session | Paginated organization review queue; Membership Secretary authorization |
| Membership requests | GET | `/api/v1/membership-requests/:requestId` | UUID path parameter, `X-Organization-ID`, and authenticated session | Organization-scoped request detail; Membership Secretary authorization |
| Membership requests | POST | `/api/v1/membership-requests/:requestId/verify` | UUID path parameter, `X-Organization-ID`, session cookie, and CSRF header | `MembershipRequest` response; 200 |
| Membership requests | POST | `/api/v1/membership-requests/:requestId/approve` | UUID path parameter, `X-Organization-ID`, session cookie, and CSRF header | `MembershipRequest` response; 200 |
| Membership requests | POST | `/api/v1/membership-requests/:requestId/reject` | UUID path parameter, `X-Organization-ID`, session cookie, and CSRF header | `MembershipRequest` response; 200 |
| Membership transfers | GET | `/api/v1/membership-transfers/organizations` | `X-Organization-ID` and authenticated session | Same-tenant active organization IDs, names, and types |
| Membership transfers | GET | `/api/v1/membership-transfers` | `ListMembershipTransfersQueryDto`, `X-Organization-ID`, and authenticated session | Paginated transfers visible to the member or assigned Membership Secretary |
| Membership transfers | POST | `/api/v1/membership-transfers` | `CreateMembershipTransferDto`, `X-Organization-ID`, session cookie, and CSRF header | `MembershipTransfer` response; 201 |
| Membership transfers | GET | `/api/v1/membership-transfers/:transferId` | UUID path parameter, `X-Organization-ID`, and authenticated session | Visible transfer detail with minimized member data |
| Membership transfers | POST | `/api/v1/membership-transfers/:transferId/review` | `ReviewMembershipTransferDto`, UUID path parameter, `X-Organization-ID`, session cookie, and CSRF header | Updated `MembershipTransfer`; 200 |
| Health | GET | `/api/v1/health` | None | Liveness status |
| Health | GET | `/api/v1/health/ready` | None | Readiness status; 503 when database probe fails |

## Management & Observability Endpoints

| Service | Endpoint | Custom Metrics (if any) |
|---|---|---|
| API | `GET /api/v1/health` | None found |
| API | `GET /api/v1/health/ready` | None found; database readiness probe |

No metrics-export endpoint or API documentation endpoint was found.

## DTOs & Contracts

Request classes include `RequestRegistrationDto`, `CompleteRegistrationDto`, `RequestPasswordRecoveryDto`, `CompletePasswordRecoveryDto`, `RequestEmailChangeDto`, `CompleteEmailChangeDto`, `LoginDto`, `CompleteMfaLoginDto`, `StartMfaEnrollmentDto`, `CompleteMfaEnrollmentDto`, `ListMembersQueryDto`, `CreateMembershipRequestDto`, `ListMembershipRequestsQueryDto`, `ListRequestableOrganizationsQueryDto`, `CreateMembershipTransferDto`, `ReviewMembershipTransferDto`, and `ListMembershipTransfersQueryDto`. These mutable NestJS classes define request-body or query-parameter roles.

Member, dashboard, and membership-request responses are represented by service-level TypeScript types or inline results, not dedicated immutable response DTO classes. Membership request reads are requester-scoped or organization-scoped; request creation uses only the approved name fields and derives contact identity from the verified account. Tenant and auth response shapes are mostly returned as inline objects. No OpenAPI/Swagger, GraphQL, or protobuf schema was found. NestJS uses its standard JSON serialization; there is no custom API serializer identified. Entity and persistence details are documented separately in the data architecture.

Membership transfer responses are inline service-level objects. They expose transfer state and organization names, plus only the member's name and source membership status. Transfer detail includes stage decisions and timestamps without approver account identifiers; contact details and unrelated membership history are omitted.

## Communication Patterns

- The browser calls the API synchronously over REST using cookie-based sessions and organization context in `X-Organization-ID`.
- NestJS controllers call application services directly within a modular monolith; services use Prisma to query PostgreSQL.
- Membership request submission requires a verified signed-in account. The organization finder discloses only active organization ID, name, and type. Requester reads are limited to that account; review and decision endpoints revalidate active organization and Membership Secretary assignment. Organization Administrators and Pastors are denied until scoped permissions are implemented.
- Requesters cannot verify, approve, or reject their own requests. Approval is rejected if the person has any other active membership in the tenant; the dashboard pending-request count includes both verification and approval stages.
- Membership request create and decision audit events are written in the same database transaction. Email or other reviewer notifications are not implemented and are not implied by a successful submission or decision.
- Membership transfers are same-tenant only. A member may initiate for their own active membership; an assigned source Membership Secretary may initiate on their behalf after recording authorization. Source release precedes receiving acceptance; only Membership Secretaries may decide, and an initiator cannot review their own transfer. The receiving reviewer sees only the member's name and source membership status.
- Transfer completion uses a per-person transaction advisory lock and atomically marks the source membership transferred, creates the receiving active membership, completes the transfer, and writes audit events. A database uniqueness constraint also enforces at most one active membership per person and tenant. Rejection leaves the source membership active. Cross-tenant transfers, cancellation, notifications, and escalation are not implemented.
- Email verification, password recovery, and email-change messages are sent synchronously through SMTP in the initiating API request. No queue, outbox, or background-job processor was identified.
- No HTTP client integration, service discovery, gateway aggregation, circuit breaker, or retry policy was found. Database operations use Prisma transactions where needed; the readiness check returns 503 when the database probe fails.
- Authentication uses opaque server-side sessions. Organization-scoped reads resolve the authenticated account's assignment and active organization server-side; member reads add role and person-link checks. Client-supplied tenant identifiers are not trusted as authorization context.
- CSRF protection is applied to authenticated state-changing account operations. Request correlation middleware and a safe HTTP exception filter are installed globally.
- The NestJS listener does not itself configure TLS; TLS termination is a deployment responsibility and is not evidenced by the repository configuration.
- Dashboard count semantics are implemented in code, but product sign-off for exact inclusion rules and role visibility is not recorded here.

## Service Technology Matrix

| Service | Web | Data Access | Discovery | Gateway | Health | Cache | Metrics |
|---|---|---|---|---|---|---|---|
| Web | Next.js / React | None | None | None | None | No shared data cache identified | None found |
| API | NestJS | Prisma / PostgreSQL | None | REST API | Liveness and readiness | None found | None found |
| PostgreSQL | N/A | PostgreSQL | N/A | N/A | Probed by API readiness | N/A | Not identified |

## Service Communication Sequence

<!-- mermaid-checked: every participant uses `participant Id as "Label"`, no \n in aliases/messages/notes, every alt/opt/loop closed by end, no `:` inside any alias -->
```mermaid
sequenceDiagram
    participant Client as "Web Client"
    participant Api as "NestJS API"
    participant Session as "Session Auth Guard"
    participant Access as "Member Access Guard"
    participant Controller as "Membership Transfer Controller"
    participant Service as "Membership Transfer Service"
    participant DB as "PostgreSQL"

    Client->>Api: GET /api/v1/membership-transfers/organizations
    Api->>Session: Validate server-side session
    Session-->>Api: Authenticated account
    Api->>Access: Resolve active organization and membership role
    Access-->>Api: Tenant, organization, role, and person context
    Api->>Controller: List active same-tenant destinations
    Controller->>Service: listOrganizations
    Service->>DB: Select active organizations in current tenant
    DB-->>Service: Minimal organization choices
    Service-->>Client: 200 organization list

    Client->>Api: POST transfer with CSRF and organization context
    Api->>Session: Validate session and CSRF token
    Session-->>Api: Authenticated account
    Api->>Access: Revalidate source organization access
    Access-->>Api: Member or Membership Secretary context
    Api->>Controller: CreateMembershipTransferDto
    Controller->>Service: createTransfer
    Service->>DB: Validate active source, same-tenant target, and consent
    Service->>DB: Insert transfer and transactional audit event
    DB-->>Service: Transfer PENDING_SOURCE_APPROVAL
    Service-->>Client: 201 MembershipTransfer

    Client->>Api: POST transfer review decision
    Api->>Access: Resolve assigned Membership Secretary
    Access-->>Api: Active source or receiving assignment
    Api->>Controller: ReviewMembershipTransferDto
    Controller->>Service: reviewTransfer
    Service->>DB: Insert stage approval
    alt Source approves
        Service->>DB: Set PENDING_RECEIVING_APPROVAL and audit
        DB-->>Service: Transfer awaiting receiving review
    else Any reviewer rejects
        Service->>DB: Set REJECTED and audit
        DB-->>Service: Source membership remains ACTIVE
    else Receiving organization approves
        Service->>DB: Lock person and revalidate source membership
        Service->>DB: Mark source TRANSFERRED and create target ACTIVE
        Service->>DB: Complete transfer and write audit events
        DB-->>Service: Atomic completion committed
    end
    Service-->>Client: 200 MembershipTransfer
```
