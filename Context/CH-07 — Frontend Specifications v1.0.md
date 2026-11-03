# CHURCH ERP
## Frontend Specifications

**Document ID:** CH-07  
**Version:** 1.0  
**Status:** Proposed implementation baseline  
**Product:** Multi-tenant Church ERP SaaS  
**Frontend:** Next.js + TypeScript  
**Backend:** NestJS + TypeScript  
**API:** Versioned REST/JSON  
**Database:** PostgreSQL  
**Architecture:** Modular monolith with a separately deployed web frontend and API  
**Initial delivery:** Responsive web application and installable PWA

---

# 1. Purpose

This document defines the technical requirements for implementing the Church ERP frontend.

It covers:

- Frontend architecture and project structure.
- Application routing and layouts.
- Authentication and session handling.
- Organization selection and tenant context.
- Permission-aware interfaces.
- API integration and data handling.
- Forms, validation and error handling.
- Reusable components.
- Accessibility and responsive behavior.
- Performance and security.
- Testing, deployment and acceptance criteria.

This document defines frontend behavior and implementation constraints. It does not replace the UI/UX specification, product requirements, backend API specification or authorization matrix.

# 2. Frontend Design Principles

The frontend must follow these principles.

## 2.1 Type safety

Use TypeScript with strict compiler settings.

Avoid `any` unless there is a documented, narrowly scoped reason. External data must be validated rather than trusted because it has a TypeScript type.

## 2.2 Server-authoritative security

The frontend must not be treated as a security boundary.

Hiding a menu item or disabling a button does not prevent a user from calling the corresponding API directly.

The NestJS backend must enforce authentication, authorization, organization scope and workflow constraints.

## 2.3 Separation of concerns

Separate:

- Presentation components.
- Page and route composition.
- Domain-specific UI components.
- API clients.
- Authentication and organization context.
- Data-fetching logic.
- Form validation.
- Shared types and schemas.
- Error handling.
- Telemetry and logging.

## 2.4 Reusability without excessive abstraction

Shared components should represent genuine repeated behavior or design patterns.

Avoid creating generic abstractions that make simple features harder to understand or maintain.

## 2.5 Progressive enhancement

Core workflows should work reliably on ordinary devices and variable-quality internet connections.

The application must communicate loading, empty, error and offline states clearly.

Sensitive operations must not appear successful until the server confirms the outcome.

## 2.6 Mobile-responsive web

The initial frontend must support desktop, tablet and mobile browsers.

The application must not require the user to install the PWA to access its core functionality.

# 3. Approved Technology Baseline

| Concern | Selected technology or approach | Status |
|---|---|---|
| Web framework | Next.js | Selected |
| Language | TypeScript | Selected |
| Backend API | NestJS | Selected |
| API style | Versioned REST/JSON | Selected |
| API contract | OpenAPI-generated or validated client types | Strategy to finalize |
| Styling | Tailwind CSS | Provisionally selected |
| Accessible UI primitives | Radix UI-based component layer | Provisionally selected |
| Form handling | React Hook Form candidate | Requires dependency validation |
| Schema validation | Zod candidate | Requires dependency validation |
| Server-state management | Native Next.js fetching and caching where suitable; TanStack Query candidate for complex client interactions | Requires implementation decision |
| Testing | Vitest or Jest for unit tests; Playwright candidate for end-to-end tests | Tooling to finalize |
| Package management | A single lockfile and consistent package manager | Exact manager to finalize |
| PWA | Installable web application with controlled service worker | Selected direction |
| Mobile application | React Native + Expo + TypeScript, later | Selected future direction |

The provisionally selected libraries must be checked for maintenance status, licensing, security advisories, Next.js compatibility and accessibility before adoption.

Do not introduce a second library for the same responsibility without a clear technical reason.

# 4. Frontend Application Architecture

## 4.1 High-level structure

The web frontend communicates with the NestJS API through a defined API client layer.

```text
Browser / Installed PWA
          |
          v
Next.js Application
          |
          +-- Public Routes
          |
          +-- Authenticated Application
          |       |
          |       +-- Organization Context
          |       +-- Permission-Aware UI
          |       +-- Domain Features
          |       +-- Forms and Validation
          |       +-- Server / Client State
          |
          v
Typed API Client
          |
          v
NestJS REST API
          |
          v
PostgreSQL
```

The browser must not connect directly to PostgreSQL or receive database credentials.

The frontend must not use a second, undocumented API path to bypass the established backend.

## 4.2 Server and client components

Use Next.js Server Components by default where they simplify secure data retrieval, rendering and performance.

Use Client Components when browser interactivity requires them, such as:

- Interactive forms.
- Dialogs and dropdowns.
- Client-side filtering.
- Rich tables.
- Dynamic validation.
- Browser APIs.
- Installability-related interactions.

Do not mark entire route trees as Client Components merely for convenience.

Sensitive data must not be exposed through server-rendered HTML, serialized component props, browser storage or client-side caches beyond what the current user is authorized to access.

## 4.3 Frontend and backend separation

The frontend may contain presentation logic and convenience validation.

Business invariants must remain on the backend.

For example, the frontend may validate that a transfer reason has been entered, but the backend must decide whether the actor can initiate the transfer and whether the source membership is eligible.

# 5. Proposed Monorepo Structure

The repository should preserve the agreed separation between the web frontend, API and shared contracts.

```text
church-erp/
├── apps/
│   ├── web/
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── components/
│   │   │   │   ├── ui/
│   │   │   │   ├── layout/
│   │   │   │   ├── feedback/
│   │   │   │   └── forms/
│   │   │   ├── features/
│   │   │   │   ├── auth/
│   │   │   │   ├── organizations/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── membership/
│   │   │   │   ├── transfers/
│   │   │   │   ├── attendance/
│   │   │   │   ├── events/
│   │   │   │   ├── ministries/
│   │   │   │   ├── communications/
│   │   │   │   ├── subscriptions/
│   │   │   │   ├── reports/
│   │   │   │   └── settings/
│   │   │   ├── lib/
│   │   │   │   ├── api/
│   │   │   │   ├── auth/
│   │   │   │   ├── permissions/
│   │   │   │   ├── organization-context/
│   │   │   │   ├── validation/
│   │   │   │   ├── errors/
│   │   │   │   └── observability/
│   │   │   ├── hooks/
│   │   │   ├── types/
│   │   │   └── styles/
│   │   ├── tests/
│   │   ├── next.config.ts
│   │   └── package.json
│   │
│   └── api/
│       └── ...
│
├── packages/
│   ├── contracts/
│   ├── shared-types/
│   ├── config/
│   └── shared-utils/
│
├── prisma/
├── docs/
├── scripts/
└── package.json
```

The exact directory names may change during implementation, but the architectural boundaries must remain clear.

### Directory responsibilities

- `app/`: route definitions, layouts, loading states and route-level error boundaries.
- `components/ui/`: reusable visual primitives.
- `components/layout/`: application shell and navigation components.
- `features/`: domain-specific screens, forms and feature components.
- `lib/api/`: centralized API communication.
- `lib/auth/`: session-aware frontend behavior.
- `lib/permissions/`: permission-aware rendering helpers.
- `lib/organization-context/`: active organization selection and context management.
- `lib/validation/`: reusable client-side validation.
- `lib/errors/`: API error normalization and display.
- `tests/`: frontend-specific automated tests.

Shared packages must not become a route for leaking server secrets or importing backend-only dependencies into browser bundles.

# 6. Route Architecture

Routes must be organized by public, authenticated and administrative responsibilities.

The following is a proposed route baseline.

## 6.1 Public routes

| Route | Purpose |
|---|---|
| `/` | Public landing page |
| `/login` | Sign in |
| `/register` | Account registration |
| `/verify-email` | Email verification |
| `/forgot-password` | Start account recovery |
| `/reset-password` | Complete account recovery |
| `/terms` | Terms of service |
| `/privacy` | Privacy notice |

Public routes must not expose private organization or membership information.

## 6.2 Authenticated routes

| Route | Purpose |
|---|---|
| `/app` | Main application dashboard |
| `/app/organizations` | Organizations available to the account |
| `/app/organizations/select` | Explicit organization selection |
| `/app/profile` | Personal profile |
| `/app/account/security` | Account security settings |
| `/app/notifications` | User's notifications |

The server must verify that the authenticated account can access each protected route's data.

## 6.3 Organization-scoped routes

A consistent route structure should be used for organization-specific features.

Proposed examples:

| Route | Purpose |
|---|---|
| `/app/o/[organizationId]/dashboard` | Organization dashboard |
| `/app/o/[organizationId]/members` | Membership listing |
| `/app/o/[organizationId]/members/new` | Create or initiate a membership record |
| `/app/o/[organizationId]/members/[memberId]` | Authorized member details |
| `/app/o/[organizationId]/membership-requests` | Review pending membership requests |
| `/app/o/[organizationId]/transfers` | Transfer list |
| `/app/o/[organizationId]/transfers/[transferId]` | Transfer details and permitted actions |
| `/app/o/[organizationId]/attendance` | Attendance management |
| `/app/o/[organizationId]/events` | Event management |
| `/app/o/[organizationId]/ministries` | Ministry management |
| `/app/o/[organizationId]/communications` | Announcements and communications |
| `/app/o/[organizationId]/reports` | Authorized reports |
| `/app/o/[organizationId]/settings` | Organization settings |
| `/app/o/[organizationId]/subscription` | Applicable subscription information |

Route names are illustrative. Final routes must be reconciled with the navigation and UI/UX specifications.

### Route security

The organization identifier in the URL is a selector, not proof of authorization.

Every route and data request must validate the user's effective access.

Avoid redirect loops when an account has no organization assignments, when an organization is suspended or when a subscription restricts particular features.

## 6.4 Platform administration routes

Proposed route:

`/platform/...`

Potential functions include:

- Tenant administration.
- Subscription administration.
- Platform health and operational views.
- Support-case management.
- Controlled exceptional access workflows.

Platform routes must be available only to explicitly authorized platform personnel.

They must not expose unrestricted church records simply because the user has a platform role.

# 7. Layouts and Navigation

## 7.1 Public layout

The public layout should contain:

- Product branding.
- Public navigation.
- Authentication actions.
- Accessible page structure.
- Responsive presentation.
- Links to applicable legal and privacy information.

## 7.2 Authenticated application shell

The authenticated layout should provide:

- Primary navigation.
- Active organization selector.
- Page title and contextual actions.
- User account menu.
- Notification entry point.
- Main content area.
- Consistent loading, error and empty states.

## 7.3 Navigation behavior

Navigation items must be derived from the user's effective permissions and the application's feature availability.

The frontend should not render links to unavailable or unauthorized actions.

However, the backend remains responsible for authorization if a user manually enters a URL.

## 7.4 Organization switching

When a user switches organizations, the frontend must:

1. Submit the selected organization to the approved context-resolution process.
2. Receive confirmation that the account has the required assignment.
3. Clear or invalidate organization-specific cached data.
4. Reset relevant navigation state.
5. Reload organization-specific data.
6. Display the active organization clearly.
7. Handle denied or suspended organizations without leaking data.

The frontend must not assume that membership in one organization implies membership or administrative authority in another.

# 8. Authentication and Session Handling

## 8.1 Session model

The initial design uses server-managed sessions with secure cookies.

The browser must not store long-lived session credentials in `localStorage` or `sessionStorage`.

Cookie configuration must include appropriate `Secure`, `HttpOnly` and `SameSite` attributes, with deployment-specific domain and path settings.

CSRF protection must be implemented where applicable to the chosen cookie and request architecture.

## 8.2 Authentication states

The frontend should represent these states explicitly:

- Loading session.
- Unauthenticated.
- Authenticated, awaiting required security setup.
- Authenticated, organization selection required.
- Authenticated, organization selected.
- Session expired.
- Access restricted.
- Authentication service unavailable.

Do not treat a network failure as proof that the user is unauthenticated.

## 8.3 MFA

The interface must support the approved privileged-user MFA workflow:

- Enrollment.
- Verification.
- Recovery options.
- Confirmation of security changes.
- Clear error handling.

The backend determines whether MFA is required and whether enrollment is complete.

The frontend must not allow a user to bypass a required MFA step by navigating directly to another route.

## 8.4 Session expiration and revocation

When a session expires or is revoked:

- Stop protected requests.
- Clear sensitive in-memory state.
- Clear organization-specific cached data.
- Redirect to the appropriate authentication flow.
- Preserve only non-sensitive form state where safe and useful.
- Display a clear explanation without revealing security-sensitive details.

The server must revoke the session. Clearing frontend state alone is insufficient.

# 9. API Client and Contract Management

## 9.1 Centralized API access

All frontend API requests must use a centralized, tested API client or a small set of clients built on shared infrastructure.

Feature components must not independently construct inconsistent authentication headers, error handling or organization context.

## 9.2 Contract strategy

The API contract should be maintained through OpenAPI generated or validated from the NestJS backend.

The team must decide whether to:

- Generate TypeScript client types from OpenAPI.
- Generate a typed API client.
- Share runtime validation schemas where appropriate.
- Combine these methods without creating duplicate sources of truth.

The backend API contract remains authoritative for request and response shapes.

## 9.3 Request requirements

The API layer must provide:

- Correct base URL configuration.
- Typed request and response handling.
- Consistent error normalization.
- Request cancellation where appropriate.
- Safe retry rules.
- Correlation identifiers where supported.
- Appropriate credentials and CSRF handling.
- Timeouts or cancellation policies for long-running requests.
- No hard-coded production secrets.

Do not automatically retry non-idempotent operations unless the backend supports safe idempotency.

## 9.4 API versioning

The initial API namespace is `/api/v1`.

Frontend changes must remain compatible with the active API version or be coordinated with an explicit migration.

Breaking contract changes must be reviewed and tested.

## 9.5 Runtime validation

TypeScript types disappear at runtime.

Validate untrusted external data where necessary, particularly:

- Query parameters.
- URL identifiers.
- API responses at critical trust boundaries.
- Imported or uploaded data.
- User-provided form values.
- Data restored from browser persistence.

Validation should be proportionate to risk and must not duplicate every backend business rule unnecessarily.

# 10. Data Fetching and State Management

## 10.1 State categories

Separate state into:

1. **Server state:** membership records, events, subscriptions and reports returned by the API.
2. **Session state:** authentication and security status.
3. **Organization context:** currently selected organization and permitted assignments.
4. **UI state:** dialogs, tabs, filters and temporary selections.
5. **Form state:** user input, validation and submission status.
6. **Persistent preferences:** non-sensitive settings that are appropriate to retain.

Avoid storing the same server data independently in multiple state systems.

## 10.2 Caching

Caching must respect authorization and tenant boundaries.

Requirements:

- Scope cache keys to the appropriate organization and resource.
- Clear or invalidate affected caches after organization switching.
- Invalidate relevant data after mutations.
- Do not place sensitive responses in shared caches.
- Do not rely on cache invalidation to enforce authorization.
- Avoid caching sensitive data in persistent browser storage.
- Review Next.js rendering and caching defaults for authenticated routes.

Server authorization must remain correct even when a client cache is stale.

## 10.3 Pagination and filtering

Large datasets must use server-side pagination and filtering where appropriate.

The frontend must not download every member record merely to implement a searchable table.

The API must validate pagination and filter parameters and enforce organization scope.

## 10.4 Concurrent updates

Where multiple users may edit the same record, the interface should handle stale data.

For high-impact operations, use versioning, optimistic concurrency controls or equivalent backend safeguards.

A successful button click must not be treated as proof that the server committed the change.

# 11. Forms and Validation

## 11.1 Form design

Forms must provide:

- Clear labels.
- Appropriate input types.
- Required-field indicators.
- Inline validation.
- Accessible error messages.
- Submission state.
- Prevention of accidental duplicate submissions.
- Clear success or failure feedback.

Validation must distinguish field-level errors from general server errors.

## 11.2 Validation layers

Use three validation layers:

1. **Frontend validation:** immediate usability feedback.
2. **Backend validation:** authoritative input and business-rule validation.
3. **Database constraints:** final enforcement of data integrity.

Frontend validation must not be considered a security control.

## 11.3 Sensitive workflows

Membership approval, role assignment, transfers, exports and subscription administration should require an explicit confirmation where the action is consequential.

The confirmation must explain the intended action and relevant consequences.

The backend must independently validate the operation and current workflow state.

## 11.4 Error preservation

Where safe, preserve user input after recoverable errors.

Do not preserve passwords, authentication tokens or other secrets in browser persistence.

After session expiry, do not silently resubmit a sensitive operation.

# 12. Reusable Component Specifications

The shared UI layer should provide reusable components with consistent behavior.

## 12.1 Foundation components

- Button.
- Input.
- Textarea.
- Select.
- Checkbox.
- Radio group.
- Switch.
- Label.
- Dialog.
- Dropdown menu.
- Tooltip.
- Tabs.
- Table.
- Pagination.
- Badge.
- Card.
- Breadcrumb.
- Skeleton.
- Alert.
- Toast or equivalent notification.
- Form field and validation message.

Components must have documented accessibility behavior and consistent interaction patterns.

## 12.2 Application components

- Application shell.
- Primary navigation.
- Organization selector.
- User menu.
- Page header.
- Search and filter bar.
- Data table toolbar.
- Empty-state panel.
- Error-state panel.
- Loading-state panel.
- Confirmation dialog.
- Status badge.
- Permission-aware action wrapper.
- Audit-event viewer.
- Notification list.
- File-upload control.
- Pagination controls.

## 12.3 Permission-aware components

Permission-aware components may improve usability by hiding or disabling unavailable actions.

They must not be used as the only authorization mechanism.

A component should receive a clear permission or capability result from the application's authorization context rather than independently guessing a user's role from display names.

# 13. Frontend Security Requirements

## 13.1 Cross-site scripting

- Prefer framework-safe rendering.
- Avoid injecting raw HTML.
- Sanitize content when rendering approved rich text.
- Apply an appropriate Content Security Policy.
- Treat user-provided text as untrusted.
- Do not render announcement content as executable markup.

## 13.2 Cross-site request forgery

Where authentication relies on cookies, implement CSRF protection appropriate to the deployment architecture.

SameSite cookie attributes are useful defense in depth, not a universal replacement for CSRF analysis.

## 13.3 Sensitive information

Never expose the following in browser code, logs or client-visible configuration:

- Database credentials.
- Private API secrets.
- Email-provider credentials.
- Signing keys.
- Session secrets.
- Verification tokens.
- Server-only environment variables.

Only explicitly approved public configuration may be included in browser bundles.

## 13.4 Access control

- Validate authorization on the backend for every protected operation.
- Avoid trusting client-supplied role names or permission lists.
- Avoid exposing unauthorized data in hidden components or serialized page props.
- Restrict platform administration routes.
- Clear sensitive client state after logout and organization switching.
- Ensure export downloads are independently authorized.

## 13.5 File uploads

The frontend may validate file type and size for usability, but the backend must perform authoritative validation.

The interface must support:

- Clear allowed-format guidance.
- File-size limits.
- Upload progress where practical.
- Failure and retry states.
- No direct public access to private files.
- Safe presentation of scan or processing status where applicable.

The backend must enforce file validation, quarantine and malware-scanning policies.

## 13.6 Dependency security

- Commit the package lockfile.
- Review dependencies before adoption.
- Run automated dependency and vulnerability checks.
- Remove unused packages.
- Review dependency updates for breaking changes.
- Avoid installing packages solely for trivial functionality.
- Keep development tooling out of production bundles where possible.

# 14. Accessibility

Target **WCAG 2.2 Level AA**, where applicable.

Requirements include:

- Semantic HTML.
- Keyboard-accessible navigation.
- Visible focus indicators.
- Correct labels and accessible names.
- Sufficient contrast.
- Appropriate heading hierarchy.
- Accessible validation messages.
- Focus management for dialogs.
- Screen-reader announcements for relevant state changes.
- Reduced-motion support where appropriate.
- Accessible table navigation.
- No reliance on colour alone to communicate status.

Accessibility testing must combine automated checks with manual keyboard and assistive-technology testing.

# 15. Responsive Design

The application must support:

- Mobile phones.
- Tablets.
- Laptop screens.
- Desktop monitors.

The UI/UX specification will define the final breakpoints and visual behavior.

Frontend implementation must avoid fixed-width layouts that force horizontal scrolling for ordinary content.

Complex tables may use carefully designed responsive alternatives, controlled horizontal scrolling or a mobile-specific presentation.

Forms, dialogs and menus must remain usable on small screens.

# 16. Performance

Performance targets must be measured on representative devices and networks before being treated as release commitments.

The implementation should:

- Minimize unnecessary JavaScript.
- Use Server Components where appropriate.
- Split code by route and feature.
- Optimize images and other static assets.
- Paginate large datasets.
- Avoid repeated API requests.
- Prevent unnecessary component re-renders.
- Use appropriate caching for non-sensitive data.
- Monitor slow API responses.
- Avoid blocking the main thread with expensive client-side processing.

Suggested initial targets for field validation:

| Metric | Initial target |
|---|---|
| Largest Contentful Paint | ≤ 2.5 seconds at the 75th percentile |
| Interaction to Next Paint | ≤ 200 milliseconds at the 75th percentile |
| Cumulative Layout Shift | ≤ 0.1 at the 75th percentile |

These are proposed targets, not measured results. Validate them against the actual hosting, devices, network conditions and authenticated application workflows.

# 17. PWA and Offline Behavior

The initial product is a responsive web application with installable PWA support.

## 17.1 Permitted offline behavior

The initial offline strategy may support:

- Loading the approved application shell.
- Displaying non-sensitive static resources.
- Showing a clear offline indicator.
- Displaying previously loaded, explicitly approved non-sensitive content where safe.

## 17.2 Restricted offline behavior

The application must not silently queue or execute sensitive membership, permission, transfer or administrative mutations offline.

The initial release must not cache sensitive membership data in the service worker or browser storage by default.

The service worker must not cache authenticated API responses indiscriminately.

If offline data entry is introduced later, it requires a separate design covering local encryption, device compromise, conflict resolution, user logout, data expiry and secure synchronization.

# 18. Loading, Empty, Error and Success States

Every significant page and asynchronous operation must define its user-visible states.

| State | Expected behavior |
|---|---|
| Loading | Display a suitable loading indicator without implying success |
| Empty | Explain that no matching records are available and offer an appropriate next action |
| Validation error | Identify the affected fields and how to correct them |
| Unauthorized | Deny access and display a safe message |
| Session expired | Redirect through the approved authentication flow |
| Network failure | Explain that the operation could not be confirmed |
| Server error | Display a safe message and correlation reference where appropriate |
| Success | Confirm only after the backend reports a successful outcome |
| Offline | Clearly indicate unavailable server-dependent actions |

For an operation with an uncertain outcome, the frontend must not blindly submit it again if doing so could duplicate a transfer, approval or other consequential action.

# 19. Logging and Observability

Frontend telemetry must be data-minimizing.

Permitted telemetry may include:

- Route-level failures.
- Client exceptions.
- Performance measurements.
- API latency summaries.
- Correlation identifiers.
- Non-sensitive feature usage information.

Do not record passwords, session credentials, verification tokens, unnecessary member information or sensitive form contents.

Production error messages must not expose stack traces, database details or private configuration.

Any analytics or monitoring provider must be assessed for privacy, security, data residency and applicable legal obligations before deployment with real personal data.

# 20. Frontend Testing Strategy

## 20.1 Unit tests

Test:

- Validation helpers.
- Permission-aware rendering.
- Data formatting.
- Error normalization.
- State transitions represented in the UI.
- Reusable component behavior.

## 20.2 Component tests

Test:

- Form interaction.
- Dialog focus management.
- Accessible error display.
- Pagination.
- Organization selector behavior.
- Loading, empty and failure states.

## 20.3 Integration tests

Test:

- Authentication state handling.
- Organization switching.
- API error responses.
- Permission-aware navigation.
- Cache invalidation after mutations.
- Session expiration.
- Data refresh after role changes.

## 20.4 End-to-end tests

At minimum, cover:

1. Registration and email verification.
2. Login and logout.
3. Password recovery.
4. Required privileged MFA.
5. Organization selection.
6. Membership request and review.
7. Membership transfer.
8. Unauthorized organization access.
9. Announcement creation and publication.
10. Subscription restriction behavior.
11. Export authorization.
12. Session revocation.
13. Mobile-responsive navigation.
14. Keyboard accessibility for major workflows.

Security tests must verify backend enforcement, not merely the absence of frontend buttons.

# 21. Environment and Deployment

## 21.1 Environment separation

Maintain separate configuration for development, testing, staging and production.

Production credentials must not be committed to source control.

The frontend must validate required public configuration at startup or build time as appropriate.

## 21.2 Deployment requirements

- Reproducible builds.
- Lockfile-based dependency installation.
- Automated linting and type checks.
- Automated tests.
- Dependency vulnerability checks.
- Appropriate security headers.
- HTTPS in production.
- Correct cookie and CSRF configuration.
- Versioned API compatibility checks.
- Controlled rollback.
- Production source-map access controls.
- Error and performance monitoring.

## 21.3 Configuration validation

The team must explicitly document which variables are safe for browser exposure.

Server-only secrets must remain on the server.

Environment variables intended for browser exposure must never be used to store credentials.

# 22. Frontend Definition of Done

A frontend feature is complete only when:

- Its requirements and route are documented.
- TypeScript checks pass.
- Linting and applicable tests pass.
- Loading, empty, success and error states are implemented.
- Validation is accessible.
- Authorization-aware rendering is correct.
- Backend authorization has been tested independently.
- Tenant-specific cache behavior is correct.
- No unauthorized data is exposed to the browser.
- Responsive behavior has been checked.
- Keyboard accessibility has been reviewed.
- Logging does not expose sensitive data.
- Relevant documentation is updated.

# 23. Outstanding Frontend Decisions

| ID | Decision | Required resolution |
|---|---|---|
| FE-01 | Package manager and monorepo tooling | Select and document the supported setup |
| FE-02 | API client generation | Finalize the OpenAPI-to-TypeScript strategy |
| FE-03 | Server-state management | Decide where native fetching is sufficient and where a client query library is justified |
| FE-04 | Form and validation libraries | Validate compatibility and approve dependencies |
| FE-05 | Testing framework | Finalize unit, component and end-to-end tooling |
| FE-06 | Session integration | Finalize cookie, CSRF and frontend/API origin configuration |
| FE-07 | PWA caching | Approve an explicit cache allowlist |
| FE-08 | Performance measurement | Define representative test devices, networks and release thresholds |
| FE-09 | Frontend telemetry | Select a privacy-compliant monitoring approach |
| FE-10 | Final routes | Reconcile the route map with the UI/UX and API specifications |
| FE-11 | Design tokens | Define spacing, typography, colour, focus and responsive tokens in CH-08 |
| FE-12 | Production hosting | Validate the frontend deployment model against security and data-residency requirements |

# 24. Acceptance Criteria

The frontend specification is ready for implementation when:

- The frontend and API responsibilities are clearly separated.
- Routes and layout boundaries are defined.
- Authentication and organization context are explicit.
- API contracts have a governed source of truth.
- Server data, session state and UI state are separated.
- Authorization and tenant isolation do not depend on frontend behavior.
- Sensitive caching and offline behavior are restricted.
- Accessible and responsive behavior is testable.
- Security and observability requirements are documented.
- Build, test and deployment checks are reproducible.
- Outstanding tooling choices are resolved before they become architectural dependencies.

---

**End of CH-07 — Frontend Specifications v1.0**