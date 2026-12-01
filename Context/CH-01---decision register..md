# CHURCH ERP
## Master Design Decisions Register

**Document ID:** CH-01  
**Version:** 1.0  
**Status:** Consolidated planning baseline  
**Market:** Zambia first  
**Purpose:** Record confirmed decisions, recommended defaults, and unresolved decisions governing the design and implementation of CHURCH ERP.

## 1. Purpose

This register is the central reference for significant product, architectural, security, commercial, and operational decisions. It prevents conflicting assumptions from being introduced as the project moves from planning to implementation.

A decision is considered confirmed only where the project history supports it. Recommended defaults remain subject to validation where necessary.

## 2. Product and Commercial Direction

| ID | Decision | Status |
|---|---|---|
| DEC-001 | Build a commercial Church ERP SaaS product. | Confirmed |
| DEC-002 | Target Zambia first, with potential expansion to broader markets. | Confirmed |
| DEC-003 | Support independent churches, multi-branch churches, denominations, and configurable organizational structures. | Confirmed |
| DEC-004 | Start with shared multi-tenant SaaS; consider dedicated deployments later if justified. | Confirmed |
| DEC-005 | Exclude church financial management from the current MVP. Platform subscription administration remains in scope. | Confirmed |
| DEC-006 | Use phased delivery rather than attempting to implement every ERP module at launch. | Confirmed |
| DEC-007 | Validate subscription prices, plan limits, trial duration, and billing terms before commercial commitment. | Open |

## 3. Organizational and Tenant Model

| ID | Decision | Status |
|---|---|---|
| DEC-008 | Represent organizational hierarchy separately from authorization. | Confirmed |
| DEC-009 | A hierarchy relationship alone must not grant unrestricted access to subordinate churches' records. | Confirmed |
| DEC-010 | Subscription coverage and payment authority are separate from permissions to access church data. | Confirmed |
| DEC-011 | A user account may have authorized assignments in multiple organizations. | Confirmed |
| DEC-012 | Tenant boundaries must reflect genuine governance and data-isolation requirements, not simply the displayed organizational hierarchy. | Confirmed |
| DEC-013 | Final tenant-boundary rules and exceptional cross-tenant workflows must be documented before implementation. | Requires detailed specification |

## 4. Membership and Identity

| ID | Decision | Status |
|---|---|---|
| DEC-014 | Account registration does not automatically establish formal church membership. | Confirmed |
| DEC-015 | Self-registration creates a pending membership request that requires authorized review. | Confirmed |
| DEC-016 | Use a platform-generated person identifier and allow church-specific membership numbers. | Confirmed |
| DEC-017 | Potential duplicate records require human review; do not automatically merge based on matching personal details. | Confirmed |
| DEC-018 | Formal membership must be distinguished from attendance, visiting, volunteering, and ministry participation. | Confirmed |
| DEC-019 | The current membership policy permits one primary formal congregation at a time. | Confirmed baseline |
| DEC-020 | Exact membership invariants, exceptions, and concurrency controls must be specified before implementation. | Requires detailed specification |
| DEC-021 | Transfers must preserve relevant history and follow authorized workflows. | Confirmed |
| DEC-022 | Cross-church transfers must disclose only the information necessary for the approved process. | Confirmed |

## 5. Authorization and Governance

| ID | Decision | Status |
|---|---|---|
| DEC-023 | Use role-based access control with permissions scoped by organization, action, and sensitivity. | Confirmed |
| DEC-024 | Support predefined roles and controlled customization where approved. | Confirmed |
| DEC-025 | Enforce authorization in the backend; frontend visibility is not a security control. | Confirmed |
| DEC-026 | Separate platform operations, church administration, denominational oversight, billing authority, and technical support. | Confirmed |
| DEC-027 | Privileged roles require stronger authentication, including MFA. | Confirmed |
| DEC-028 | Exceptional platform support access must be limited, justified, auditable, and revocable. | Confirmed principle; detailed policy open |
| DEC-029 | Final role-permission assignments must be reconciled against actual workflows. | Open |

## 6. Technical Architecture

| ID | Decision | Status |
|---|---|---|
| DEC-030 | Frontend: Next.js and TypeScript. | Confirmed |
| DEC-031 | Backend: NestJS and TypeScript. | Confirmed |
| DEC-032 | Primary database: PostgreSQL. | Confirmed |
| DEC-033 | Use a modular monolith rather than microservices for the initial release. | Confirmed |
| DEC-034 | Build a responsive web application/PWA first. | Confirmed |
| DEC-035 | Design the API for a future dedicated React Native application using Expo and TypeScript. | Confirmed |
| DEC-036 | Flutter is excluded from the current mobile direction. | Confirmed |
| DEC-037 | Prisma is the provisional ORM choice. | Provisional |
| DEC-038 | Use a versioned REST/JSON API, with `/api/v1` as the proposed initial prefix. | Proposed baseline |
| DEC-039 | Validate PostgreSQL row-level security, Prisma, transactions, and connection-pooling behavior before relying on them in production. | Mandatory validation |

## 7. Security and Data Protection

| ID | Decision | Status |
|---|---|---|
| DEC-040 | Tenant isolation is a release-blocking security requirement. | Confirmed |
| DEC-041 | Use server-side authorization, scoped queries, database constraints, and PostgreSQL RLS as appropriate layers of defense. | Confirmed design direction |
| DEC-042 | Use secure password storage, server-managed sessions, recovery controls, rate limiting, and MFA for privileged roles. | Confirmed design direction |
| DEC-043 | Maintain protected business audit records for important actions. | Confirmed |
| DEC-044 | Keep secrets out of source control, frontend bundles, and logs. | Confirmed |
| DEC-045 | Apply least privilege to staff, support personnel, integrations, and database access. | Confirmed |
| DEC-046 | Verify the applicable Zambian data-protection and data-residency requirements before production deployment. | Mandatory release gate |
| DEC-047 | Production hosting and backup locations must be validated against the applicable legal requirements. | Open until verified |

## 8. Hosting and Operations

| ID | Decision | Status |
|---|---|---|
| DEC-048 | Begin with a secured VPS for development and a controlled initial pilot. | Confirmed direction |
| DEC-049 | Preserve portability toward managed application hosting and managed PostgreSQL. | Confirmed |
| DEC-050 | Keep PostgreSQL private and externalize environment-specific configuration and secrets. | Confirmed |
| DEC-051 | Version and review database migrations. | Confirmed |
| DEC-052 | Maintain backups and demonstrate restoration before relying on real pilot data. | Confirmed |
| DEC-053 | Validate production availability, recovery, retention, monitoring, and support targets against cost and risk. | Open |
| DEC-054 | Keep background processing and file storage portable. | Confirmed design principle |

## 9. Subscription and Communications

| ID | Decision | Status |
|---|---|---|
| DEC-055 | Begin with manual payment verification and subscription administration. | Confirmed |
| DEC-056 | Separate payment records, subscription status, entitlements, and authorization. | Confirmed |
| DEC-057 | Use a configurable grace period followed by restricted access, while preserving records and recovery paths. | Confirmed direction |
| DEC-058 | Do not store raw payment-card details. | Confirmed |
| DEC-059 | Include announcements, in-app notifications, and email in the MVP communications scope. | Confirmed |
| DEC-060 | Defer SMS, WhatsApp, push notifications, and richer messaging until separately justified. | Confirmed |
| DEC-061 | Select providers only after validating availability, cost, security, privacy, and reliability. | Open |

## 10. Development Governance

| ID | Decision | Status |
|---|---|---|
| DEC-062 | Complete the implementation-oriented design set before substantial feature development. | Confirmed approach |
| DEC-063 | Use automated testing and manual verification, with explicit release gates. | Confirmed |
| DEC-064 | Treat tenant-isolation and authorization tests as mandatory. | Confirmed |
| DEC-065 | Record material changes through documented decision and change-control processes. | Confirmed |
| DEC-066 | Use synthetic data in ordinary development and test environments. | Confirmed direction |
| DEC-067 | Keep church finance, payroll, advanced analytics, and dedicated deployments outside the initial MVP unless formally reconsidered. | Confirmed baseline |
| DEC-068 | Persist revocable web sessions in PostgreSQL and store only a digest of each opaque session token. | Confirmed |
| DEC-069 | Permit public account registration, but grant no organization, membership, or permissions until separate authorized workflows do so. | Confirmed |
| DEC-070 | A verified signed-in account may submit a membership request to an active organization without an existing organization assignment; submission does not activate membership. | Confirmed |
| DEC-071 | Self-service membership requests collect only given name, optional middle/family names, and the verified account email; no additional identity/contact fields are collected. | Confirmed |
| DEC-072 | Self-service membership requests cannot cross tenants when the account is already linked to a person in another tenant; cross-tenant identity and transfer handling remain separate workflows. | Confirmed |
| DEC-073 | Membership Secretaries may verify and decide requests in their assigned organization. Organization Administrators and Pastors require an explicit scoped permission; deny them request-review actions until that permission is represented and enforced. Requesters cannot approve their own requests. | Confirmed |
| DEC-074 | Membership verification and approval are distinct states: verification moves a request to `PENDING_APPROVAL`; approval activates it and rejection moves it to `REJECTED`. | Confirmed |
| DEC-075 | Verified signed-in applicants may use an organization finder that exposes only active organization ID, name, and type, with no tenant or member data. | Confirmed |
| DEC-076 | A requester cannot verify, approve, or reject their own membership request. | Confirmed |
| DEC-077 | A person may have at most one active membership per tenant; approving a request is denied while any other active membership exists in that tenant. | Confirmed |
| DEC-078 | The initial transfer workflow is limited to organizations within the same tenant; cross-tenant transfer is out of scope. | Confirmed |
| DEC-079 | A member may initiate a transfer of their own active membership. A Membership Secretary assigned to the source organization may initiate on the member's behalf after recording that the member authorized it. | Confirmed |
| DEC-080 | A transfer requires source Membership Secretary release followed by receiving Membership Secretary acceptance. The source membership remains active until final acceptance; completion changes the source and receiving memberships atomically. | Confirmed |
| DEC-081 | The receiving organization may see only the member's name and source membership status for transfer review; no contact details or unrelated history are disclosed. | Confirmed |
| DEC-082 | Organization Administrator and Pastor/Church Leader assignments require an enrolled authenticator (TOTP). The backend enforces this on every organization-scoped request; other organization roles and member self-service do not require MFA in the MVP. (Approved 2026-11-30.) | Confirmed |
| DEC-083 | An Organization Administrator may grant the Organization Administrator role to another account, provided both actor and target have MFA enabled and the grant is audited. The last active Organization Administrator of an organization cannot be revoked. (Approved 2026-11-30.) | Confirmed |
| DEC-084 | Organization-assignment targets are identified by exact match on a verified account email. Missing and ineligible accounts receive the same response, and the lookup is rate-limited, to prevent account enumeration. (Approved 2026-11-30.) | Confirmed |
| DEC-085 | An account holds at most one active assignment (one role) per organization in the MVP. (Approved 2026-11-30.) | Confirmed |
| DEC-086 | Preview screens are development and stakeholder aids, not product functionality. They stay clearly labelled as previews with synthetic content, are not filtered by role, and each preview is removed and replaced when its module is implemented (or earlier if it obstructs development). No preview may present synthetic data as live or simulate a saved action. (Approved 2026-11-30.) | Confirmed |
| DEC-087 | A Membership Secretary may add a member directly. The record starts as `PENDING_APPROVAL` and is approved or rejected through the existing approval step; the account that created it cannot approve or reject it. (Approved 2026-11-30.) | Confirmed |
| DEC-088 | In this release a staff-created member record holds only given name, optional middle and family names, an optional church membership number, and the date joined. Contact details and date of birth are deferred until field-level visibility and retention rules are approved (CH-10). (Approved 2026-11-30.) | Confirmed |
| DEC-089 | Only an assigned Membership Secretary may change a membership's status (`ACTIVE` ↔ `INACTIVE`, and `ACTIVE`/`INACTIVE` → `TERMINATED`). A reason is required and every change is audited and kept in membership history. Organization Administrators and Pastors keep read access only. (Approved 2026-11-30.) | Confirmed |
| DEC-090 | `TERMINATED` is final for that membership record and remains as history. A person who rejoins receives a new membership through the request or staff-add workflow (resolves CH-06 WF-05). (Approved 2026-11-30.) | Confirmed |
| DEC-091 | Attendance records, for each gathering, a total headcount and a visitor count. Recorders may also mark which members were present. Visitors are counted, never named; no visitor personal data is stored. Summaries use the headcounts. (Approved 2026-11-30.) | Confirmed |
| DEC-092 | Organization Administrators, Pastors and Membership Secretaries may record attendance and correct it. Corrections require a reason, are kept in attendance history and are audited. Because marking members reveals who attended (DEC-093), Administrators record and correct headcounts only; marking individual members is limited to Pastors and Membership Secretaries. (Approved 2026-11-30.) | Confirmed |
| DEC-093 | Attendance totals and trends are visible to Organization Administrators, Pastors, Membership Secretaries and Read-only Auditors. Which members attended is visible only to Pastors and Membership Secretaries (CH-10 §8.3). Members do not see their own attendance in this release. (Approved 2026-11-30.) | Confirmed |
| DEC-094 | An attendance session is a named gathering at a date and time, interpreted in the organization's time zone. The same gathering name (case-insensitive) at the same time cannot be recorded twice in an organization, and a member can be marked at most once per session. Linking sessions to Events is deferred until Events is implemented. (Approved 2026-11-30.) | Confirmed |
| DEC-095 | Signing in with the correct password to an account whose email is not yet verified says so and sends a fresh verification link (at most three an hour per address). A wrong password always gets the same generic failure, so nothing is revealed to someone who does not know the password. Each registration request keeps the password chosen with it; verifying a link activates that password and consumes the account's other pending links. Emailed links that are invalid, expired or already used are reported as such. (Approved 2026-12-01.) | Confirmed |
| DEC-096 | An account accepts at most ten wrong MFA codes in 15 minutes across all sign-in attempts; further codes are refused until the window passes. The per-attempt limit of five codes remains. (Approved 2026-12-01.) | Confirmed |
| DEC-097 | The per-network sign-in limit (30 an hour) counts failed sign-ins only, so many people signing in from one network (for example church Wi-Fi) are never blocked by each other's successful sign-ins. The registration limit stays at 10 an hour per network address. (Approved 2026-12-01.) | Confirmed |
| DEC-098 | New passwords (registration, recovery, change) are checked against known breaches with the Have I Been Pwned Pwned Passwords range API (k-anonymity: only the first five characters of the SHA-1 digest leave the server). A breached password is refused with an explanation. If the service cannot be reached the password is accepted and the failure is logged, so sign-up never depends on a third party. (Approved 2026-12-01.) | Confirmed |
| DEC-099 | Security notification emails go to the account holder for credential changes only: password changed or reset, two-step verification turned on or off, recovery codes regenerated, and email address changed (sent to the previous address). Routine sign-ins send no email. (Approved 2026-12-01.) | Confirmed |
| DEC-100 | Turning off two-step verification requires the current password and a current authenticator or recovery code, and is refused while the person holds an assignment whose role requires MFA (Organization Administrator, Pastor/Church Leader, DEC-082). (Approved 2026-12-01.) | Confirmed |
| DEC-101 | Passkeys (WebAuthn) are planned as a separate increment after the account-security work, with their own decisions; they are not part of this release step. (Approved 2026-12-01.) | Confirmed |
| DEC-102 | Ministry leadership is set on each ministry and is separate from the organization role (DEC-085): an Organization Administrator or Pastor names one or more leaders from accounts assigned in the organization, so, for example, a Membership Secretary can also lead a ministry. The organization-wide Ministry Leader role remains for people whose only duty is leading. (Approved 2026-12-01.) | Confirmed |
| DEC-103 | Ministry participants are active or inactive members of the organization. A ministry's own leaders, Pastors and Membership Secretaries see its participants; Organization Administrators and Read-only Auditors see counts only, as with attendance (DEC-093). Each member can see the ministries they take part in. Non-member participants are out of scope until a separate privacy decision. (Approved 2026-12-01.) | Confirmed |
| DEC-104 | Organization Administrators and Pastors create, rename and archive ministries and name or remove leaders. A ministry's own leaders, Pastors and Membership Secretaries add and remove its participants. Ministries are archived, never deleted, and changes are audited. (Approved 2026-12-01.) | Confirmed |
| DEC-105 | Session lengths follow the CH-00 section 8.5 starting points by role: members 30 minutes idle and 7 days at most; church staff roles (Membership Secretary, Treasurer, Ministry Leader, Communications Officer, Read-only Auditor) 30 minutes and 12 hours; Organization Administrators, Pastors/Church Leaders and Finance Approvers 15 minutes and 8 hours. The strictest role a person holds in any organization decides, fixed when the session starts (a role change applies from the next sign-in). (Approved 2026-12-01.) | Confirmed |
| DEC-106 | All preview screens are removed (supersedes the retention part of DEC-086, at the owner's request on 2026-12-01). The workspace lists and routes only modules backed by live, permission-checked APIs; any other workspace address returns "not found". A module returns to the navigation when it is implemented. The platform control-plane preview is removed until platform roles and APIs exist. Privacy and terms pages state plainly that the full documents are being prepared, and give the principles that apply meanwhile. (Approved 2026-12-01.) | Confirmed |
| DEC-107 | The first organization and its first administrator are created by an operator with `scripts/provision-organization.ps1`, in one audited transaction (`organization.provisioned` plus the first-administrator event), under the same eligibility checks as the first-administrator bootstrap; a name already used in any letter case is refused. Self-service church sign-up and a platform-operator screen are out of scope until their commercial and verification decisions exist. (Approved 2026-12-01.) | Confirmed |
| DEC-108 | Events are managed by Organization Administrators and Pastors (every event) and by a ministry's own leaders (DEC-102) for that ministry's events only. Membership Secretaries, Communications Officers and Read-only Auditors read every event, drafts included; holders of the Ministry Leader role otherwise read what members read plus their own ministries' events. Nobody else creates or edits events. (Approved 2026-12-01.) | Confirmed |
| DEC-109 | An event has a title, an optional description and venue, and a start and end in the organization's time zone (end after start, at most 31 days long). It moves Draft → Published → Cancelled: drafts and published events may be edited, publishing and cancelling are explicit, cancelling needs a reason and is final. Events are never deleted, and every change is audited. (Approved 2026-12-01.) | Confirmed |
| DEC-110 | Each event is for the whole church or for one current ministry. Members see published church-wide events and published events of ministries they currently take part in; drafts are never visible to members. (Approved 2026-12-01.) | Confirmed |
| DEC-111 | No registration or RSVP and no recurring events in the MVP; a "Duplicate event" action creates a new draft from an existing event. Event notifications wait for the communications module. Attendance remains recorded through the Attendance module. (Approved 2026-12-01.) | Confirmed |
| DEC-112 | An organization's profile holds its name, contact email, phone, physical address and time zone. Organization Administrators edit it (audited); Pastors, Membership Secretaries and Auditors read it; members see the name only. A time-zone change alters how stored instants are displayed, not the instants. The organization type stays as provisioned. (Approved 2026-12-01.) | Confirmed |
| DEC-113 | An Organization Administrator of a church may create a branch or congregation in the same tenant. The relationship (church operates branch, church contains congregation) is stored explicitly, and the creating administrator is explicitly assigned as the new unit's first administrator (MFA required, audited) to assign its staff. (Approved 2026-12-01.) | Confirmed |
| DEC-114 | A relationship between organizations grants no access to member or activity data (CH-06 §4.2): staff of a church see their branches' and congregations' names, types and status, and need an assignment in a unit to see anything inside it. (Approved 2026-12-01.) | Confirmed |
| DEC-115 | Suspending, reactivating and closing an organization are operator actions (a controlled script now, the platform console later), each with a reason and audited. A suspended organization cannot be opened by anyone; closure is final. Church administrators cannot suspend or close their own organization. (Approved 2026-12-01.) | Confirmed |
| DEC-116 | Announcements are for the whole church, one ministry, or staff only. Organization Administrators, Pastors and Communications Officers publish to any audience; a ministry's own leaders publish to their ministry only; Membership Secretaries and Read-only Auditors read every announcement. An announcement moves Draft → Published → Withdrawn (with a reason), is never deleted, and every change is audited. (Approved 2026-12-01.) | Confirmed |
| DEC-117 | Every published announcement appears in the app and notifies its recipients in the app. Its author may also send it by email: one message per recipient (never a shared recipient list), through a duplicate-safe outbox with bounded retries. Account-security emails stay separate. SMS, WhatsApp, push and member-to-member messaging remain deferred (CH-12). (Approved 2026-12-01.) | Confirmed |
| DEC-118 | In-app notifications in the MVP: a new announcement for you; an event published or cancelled for your audience; your membership request approved or rejected; your transfer changing status; new membership and transfer requests waiting for Membership Secretaries; a role given to or removed from you; being added to or removed from a ministry; being named or removed as a ministry leader. Notifications name no other person beyond what the recipient may already see, and are created once per cause (duplicate-safe). (Approved 2026-12-01.) | Confirmed |
| DEC-119 | In-app notifications always arrive. Members may turn off announcement and event emails; account-security emails and messages about their own membership cannot be turned off. (Approved 2026-12-01.) | Confirmed |
| DEC-120 | Duplicate review compares people within one organization unit (a church, branch or congregation) whose memberships there are current (pending, active or inactive), because Membership Secretaries act only within their own unit. Possible duplicates across units of the same church, or across churches, are not detected in the MVP; moves between them use transfers. (Approved 2026-12-01; scoped to one unit at implementation.) | Confirmed |
| DEC-121 | Possible duplicates are found from names only (DEC-071): given and family names equal after ignoring case, accents and spacing, in either order, with middle names compatible (either missing, equal, or one the initial of the other). Staff adding a member are warned before saving and may continue, which flags the pair; a new self-service request that matches is flagged; a scan finds pairs among existing records. Similarity is never proof of identity and nothing is merged automatically (DEC-017). (Approved 2026-12-01.) | Confirmed |
| DEC-122 | Membership Secretaries of the unit review possible duplicates and decide them (`duplicate.review`, `duplicate.resolve`); Organization Administrators and Read-only Auditors may read reviews and decisions (`duplicate.review`). (Approved 2026-12-01.) | Confirmed |
| DEC-123 | A review ends as Not the same person (final for that pair, with a reason, so it is not flagged again) or Merged. A merge is proposed by one Secretary, naming the record to keep and a reason, and approved or declined by a different Secretary (a declined proposal reopens the review). On approval the other membership becomes Merged (final, kept as history); its attendance marks move to the kept membership unless it was already marked for that gathering; its current ministry places move unless the kept member already takes part; its membership number moves if the kept record has none; its sign-in link moves if the kept person has none. A merge is refused while either record has a transfer in progress, when both people have their own sign-in account, or when the record to keep is still pending while the other is approved. Every step is audited and recorded in membership history. (Approved 2026-12-01.) | Confirmed |

## 11. Outstanding Decision Register

The following items require explicit closure before the relevant implementation or release milestone:

1. Final tenant-boundary and cross-tenant data-sharing rules.
2. Final role-permission matrix and remaining delegation rules (MFA roles, administrator delegation, target identification and one-role-per-organization are settled by DEC-082–DEC-085).
3. Membership invariants, exceptions, and rejoining behavior beyond the one-active-membership-per-tenant rule.
4. Transfer deadlines, cancellation, notification, and escalation policy.
5. Platform support-access policy.
6. The audited recovery procedure for accounts that lose
   both an authenticator and all one-time recovery codes.
7. Subscription plans, pricing, limits, trial, and grace-period values.
8. Email and other future integration providers.
9. Background-job and queue technology.
10. Hosting, backup, monitoring, and disaster-recovery targets.
11. Data retention, deletion, and data-subject request procedures.
12. Applicable Zambian legal, regulatory, and data-residency requirements.

## 12. Change Control

A material decision change must record:

- The existing decision and proposed replacement.
- The reason for the change.
- The affected requirements and documents.
- Security, privacy, cost, and migration implications.
- The approving decision owner.
- The date and resulting implementation actions.

No unresolved item should be represented as approved merely because it appears in a technical specification.

## 13. Governing Rule

Where documents appear to conflict, use the following order of review:

1. Explicitly approved project decisions.
2. CH-01 decision register.
3. Product requirements and MVP scope.
4. Detailed architecture, workflow, security, and interface specifications.
5. Implementation backlog and individual task assumptions.

A conflict must be recorded and resolved rather than silently choosing whichever document is easiest to implement.