# CHURCH ERP
## UI/UX Design Specification

**Document ID:** CH-08  
**Version:** 1.0  
**Status:** Proposed design baseline  
**Product:** Multi-tenant Church ERP SaaS  
**Primary market:** Zambia  
**Initial platform:** Responsive web application and installable PWA  
**Frontend:** Next.js + TypeScript  
**Accessibility target:** WCAG 2.2 Level AA, where applicable

---

# 1. Purpose

This document defines the visual design system and interaction patterns for Church ERP.

It establishes:

- Product design principles.
- Visual identity.
- Colour, typography, spacing and layout.
- Navigation and information architecture.
- Dashboard design.
- Standard page templates.
- Tables, forms and dialogs.
- Membership and transfer interactions.
- Notifications and communication interfaces.
- Responsive behavior.
- Accessibility requirements.
- Usability testing and acceptance criteria.

The design must provide a coherent experience across the product without assuming that every church has the same organizational structure, administrative practices or technical capabilities.

# 2. Product Design Philosophy

Church ERP should feel like a reliable administrative platform rather than a collection of unrelated church-management screens.

The experience must prioritize five qualities.

## 2.1 Clarity

Users should understand:

- Which organization they are working in.
- What information they are viewing.
- Which actions they can perform.
- Whether an action has succeeded.
- Whether a decision requires their attention.

Avoid unnecessary jargon, unexplained icons and ambiguous status labels.

## 2.2 Trust

The interface must communicate that membership information, administrative decisions and organizational records are handled carefully.

Trust should be supported by predictable workflows, clear permissions, appropriate confirmations and transparent status information.

## 2.3 Efficiency

Frequently performed tasks should require as few steps as practical without sacrificing accuracy or security.

Examples include:

- Finding a member.
- Reviewing membership requests.
- Recording attendance.
- Publishing an announcement.
- Reviewing a transfer.
- Checking subscription status.

## 2.4 Accessibility

The interface must accommodate users with different abilities, devices and levels of technical confidence.

Accessibility is a design requirement, not a final-stage visual adjustment.

## 2.5 Organizational flexibility

The interface must support different governance structures without hard-coding assumptions such as:

- Every church belongs to a denomination.
- Every denomination controls all subordinate churches.
- Every church has the same departments.
- Every administrator can access every module.
- Every subscription payer can view all covered organizations' records.

# 3. Target Users and Design Needs

| User | Primary needs | Important design considerations |
|---|---|---|
| Platform Administrator | Platform operations, tenant administration and support | Clear separation between platform and church administration |
| Organization Administrator | Church configuration and administrative oversight | Accessible settings, assignment management and organization context |
| Pastor / Church Leader | Authorized oversight and church operations | Concise dashboards and clear pending actions |
| Membership Secretary | Membership records, verification and transfers | Efficient search, structured forms, history and workflow status |
| Ministry Leader | Ministry-specific activities | Focused access without unnecessary administrative complexity |
| Communications Officer | Announcements and member engagement | Recipient scope, previews, publication status and delivery feedback |
| Read-only Auditor | Approved records and audit information | Read-only interactions and traceable information |
| Member | Personal information, notifications and self-service | Simple navigation, clear language and privacy |

Treasurer and Finance Approver roles may exist in the role catalogue, but full church financial management remains outside the MVP.

The interface must not expose unfinished financial functionality as though it were operational.

# 4. Visual Identity

## 4.1 Design direction

The proposed visual direction is:

**Professional, calm, trustworthy and modern.**

The interface should feel appropriate for churches of different sizes and denominations.

Avoid excessive religious imagery, denomination-specific symbols or visual elements that imply Church ERP belongs to a particular church organization.

The product brand should be distinct from the branding of each customer church.

## 4.2 Proposed colour system

Use a restrained palette with a strong primary colour, neutral surfaces and clearly differentiated semantic colours.

The following are proposed starting values. They must be checked for WCAG contrast compliance and refined during implementation.

| Token | Proposed value | Purpose |
|---|---|---|
| Primary | `#234E70` | Primary actions and key interface elements |
| Primary Hover | `#193B55` | Hover state for primary actions |
| Accent | `#D6A84F` | Highlights and limited emphasis |
| Background | `#F6F8FB` | Application background |
| Surface | `#FFFFFF` | Cards, dialogs and content surfaces |
| Text Primary | `#172B3A` | Main text |
| Text Secondary | `#526273` | Supporting text |
| Border | `#D8E0E8` | Dividers and control boundaries |
| Success | `#237A57` | Successful outcomes |
| Warning | `#946200` | Warnings and attention required |
| Danger | `#B42318` | Errors and destructive actions |
| Information | `#175CD3` | Informational messages |

These values are design tokens, not permission to use every colour combination.

Text, controls and focus indicators must be tested against their actual backgrounds.

## 4.3 Semantic colour use

Colour must have a consistent meaning.

- Success: completed or verified.
- Warning: pending attention or an approaching deadline.
- Danger: errors, rejection or destructive actions.
- Information: explanatory or neutral status.
- Neutral: ordinary inactive or informational states.

Do not communicate status through colour alone. Pair colours with text, icons or other accessible indicators.

## 4.4 Dark mode

Dark mode is not required for the MVP unless implementation capacity and user validation justify it.

The design system should avoid choices that make future dark-mode support unnecessarily difficult.

# 5. Typography

Use a readable sans-serif typeface with broad character support.

A system-font stack is acceptable for the initial release if it provides consistent rendering and reduces unnecessary external dependencies.

Proposed type scale:

| Token | Size | Typical use |
|---|---:|---|
| Display | 32–40 px | Public landing-page hero content |
| H1 | 28–32 px | Main page heading |
| H2 | 22–24 px | Major section headings |
| H3 | 18–20 px | Cards and subsection headings |
| Body Large | 16 px | Main body text |
| Body | 14–16 px | General interface text |
| Small | 12–14 px | Supporting metadata |
| Label | 14 px | Form labels |

These are starting values. The final scale must be validated on mobile and desktop.

Avoid excessively small text for table data, status indicators and form instructions.

### 5.1 Implemented scale (validated 2026-11-30)

Measured on the rendered workspace, platform and public pages at 1366px and
390px widths:

| Use | Size |
|---|---|
| Uppercase eyebrows, group labels, badges, help text, footnotes | 12 px |
| Breadcrumbs, secondary navigation labels | 13 px |
| Body, table cells, buttons, form labels, navigation links | 14 px |
| Page descriptions | 15–16 px |
| Card and panel headings (H3) | 16–20 px |
| Page heading (H1) | 28–32 px |
| Metric values | 28–32 px |

Text colours use the tokens in `globals.css` (`--text-primary`,
`--text-secondary`, `--success`, `--warning`, `--danger`, `--information`);
`--text-secondary` (#526273) is the lightest colour permitted for text on white
or the application background (6.26:1 and 5.89:1). Nothing smaller than 12 px
is used for visible text other than decorative, `aria-hidden` illustration
labels. The browser test `e2e/typography-contrast.spec.ts` enforces the 12 px
floor and WCAG AA contrast on representative routes.

# 6. Spacing, Layout and Shape

## 6.1 Spacing system

Use a consistent spacing scale based on multiples of four.

| Token | Value |
|---|---:|
| `space-1` | 4 px |
| `space-2` | 8 px |
| `space-3` | 12 px |
| `space-4` | 16 px |
| `space-5` | 20 px |
| `space-6` | 24 px |
| `space-8` | 32 px |
| `space-10` | 40 px |
| `space-12` | 48 px |

Components may use other values where necessary, but exceptions should remain limited.

## 6.2 Content width

Use responsive content containers rather than forcing every page into the same width.

- Dashboard pages may use the available content width.
- Long forms should have a readable maximum width.
- Dense administrative tables may use wider layouts.
- Public content pages should use a comfortable reading width.

## 6.3 Borders and elevation

Use subtle borders and restrained shadows.

Avoid excessive gradients, decorative shadows or heavily rounded containers that reduce information density.

Cards and panels should be used when they establish a meaningful grouping, not merely to wrap every element.

## 6.4 Corner radius

Use a consistent radius system:

- Small controls: approximately 4–6 px.
- Cards and dialogs: approximately 8–12 px.
- Pills: fully rounded only where the shape supports the intended meaning.

# 7. Application Shell

## 7.1 Desktop layout

The desktop application should use:

- A left navigation sidebar.
- A top header.
- A clearly identifiable active organization.
- A main content area.
- Contextual actions near page titles.
- User account and notification controls.

The sidebar may collapse when additional workspace is beneficial.

The main content should remain visually distinct from the navigation and header.

## 7.2 Mobile layout

On smaller screens:

- Replace the persistent desktop sidebar with a suitable mobile navigation pattern.
- Keep the active organization identifiable.
- Ensure important actions remain discoverable.
- Avoid overcrowding the header.
- Use full-width form controls where appropriate.
- Make dialogs usable within the available viewport.
- Prevent accidental activation of destructive actions.

Do not simply shrink the desktop interface to fit a phone.

## 7.3 Organization context

The active organization should be visible in the authenticated application shell.

Where an account has multiple organization assignments, provide an organization selector that shows the organizations the account is authorized to access.

The selector must not display organizations merely because they share a denomination or subscription payer.

## 7.4 Account menu

The account menu should provide access to:

- Personal profile.
- Account security.
- Applicable notification preferences.
- Session-related actions.
- Sign out.

Organization settings belong in the organization context, not solely in the personal account menu.

# 8. Navigation and Information Architecture

## 8.1 Main organization navigation

The proposed navigation groups are:

**Overview**
- Dashboard

**People**
- Members
- Membership requests
- Transfers

**Activities**
- Attendance
- Events
- Ministries

**Communication**
- Announcements
- Notifications, where applicable

**Administration**
- Organization settings
- User assignments and roles
- Reports
- Subscription information, when authorized

The final navigation must be generated from approved routes and the user's effective permissions.

## 8.2 Platform navigation

Platform administration should have a distinct visual and navigational context.

It may include:

- Tenants and organizations.
- Subscription administration.
- Support cases.
- Platform configuration.
- Security and operational information.

Platform administration must not be mixed indiscriminately with church-level settings.

## 8.3 Breadcrumbs

Use breadcrumbs on deeply nested pages where they help users understand context.

A breadcrumb must not imply that a user can access a parent organization or record simply because it appears in the hierarchy.

## 8.4 Navigation consistency

A given feature should appear in a predictable location.

Avoid placing the same action in multiple competing navigation areas unless there is a clear usability benefit.

# 9. Dashboard Design

## 9.1 Purpose

The dashboard should answer three questions:

1. What is happening in this organization?
2. What requires my attention?
3. What can I do next?

It should not attempt to display every available metric.

## 9.2 Dashboard components

Proposed components include:

- Welcome and active organization.
- Key operational summaries.
- Pending tasks.
- Upcoming events.
- Recent authorized activity.
- Relevant announcements.
- Subscription status for users authorized to view it.

## 9.3 Role-aware dashboard

Dashboard content must reflect the user's responsibilities.

For example:

- Membership Secretaries see membership requests and transfer tasks.
- Ministry Leaders see relevant ministry activity and upcoming events.
- Communications Officers see draft announcements and permitted publication tasks.
- Organization Administrators see operational summaries and administrative tasks.
- Members see relevant announcements, upcoming events and personal notifications.

These are examples, not fixed assumptions about every church.

## 9.4 Metric integrity

Every dashboard metric must have a defined meaning.

For example, “Active Members” must specify whether it counts:

- Active membership records.
- Unique people.
- Active memberships within a selected congregation.
- Active memberships across a permitted organizational scope.

Do not display a metric until its calculation, scope and freshness are defined.

## 9.5 Empty dashboards

New organizations may have no members, events or announcements.

The interface should explain the absence of data and provide an appropriate next step to authorized users.

Avoid presenting misleading zero-value charts as evidence of system failure.

# 10. Standard Page Templates

The application should use a small set of consistent page templates.

## 10.1 List pages

Typical structure:

1. Breadcrumb, where needed.
2. Page title.
3. Brief contextual description.
4. Primary action, if authorized.
5. Search and filters.
6. Data table or responsive list.
7. Pagination.
8. Empty, loading and error states.

Examples include members, events, ministries, announcements and transfer requests.

## 10.2 Detail pages

Typical structure:

1. Page title and record status.
2. Authorized actions.
3. Summary information.
4. Relevant tabs or sections.
5. Activity history where appropriate.
6. Related records within the permitted scope.

The detail page must not fetch or serialize unrelated sensitive information merely because it is available in the backend.

## 10.3 Form pages

Typical structure:

1. Clear title.
2. Explanation of the task.
3. Grouped form fields.
4. Inline validation.
5. Primary submission action.
6. Secondary cancellation action.
7. Confirmation or success state.

Long forms should be divided into logical sections. Multi-step forms should be used only when they materially improve comprehension or reduce error.

## 10.4 Workflow pages

Workflow pages should display:

- Current status.
- Actions currently available.
- Required next step.
- Responsible party, where appropriate.
- Relevant timestamps.
- Decision history.
- Reasons for rejection or exception, when authorized.

Users should not need to infer workflow state from the presence or absence of buttons.

# 11. Tables, Search and Filtering

## 11.1 Table principles

Tables must prioritize the information needed for the task.

For membership lists, suitable columns may include:

- Member name.
- Membership identifier.
- Congregation.
- Membership status.
- Relevant date.
- Permitted actions.

Do not display unnecessary personal information in every list view.

## 11.2 Search

Search must provide clear feedback for:

- Loading.
- No matches.
- Invalid filters.
- Server errors.
- Restricted results.

The backend must enforce search scope. Client-side filtering cannot be used as the security boundary.

## 11.3 Filters

Use task-relevant filters, such as:

- Membership status.
- Congregation.
- Request date.
- Transfer status.
- Event date.

Do not overwhelm users with every possible database field.

## 11.4 Pagination

Show the current page and an understandable way to navigate results.

Preserve appropriate filters when moving between pages.

The backend must enforce maximum page sizes and permitted filter combinations.

## 11.5 Bulk actions

Bulk actions must be introduced cautiously.

Before a bulk operation:

- Verify that every selected record is within the authorized scope.
- Explain the action's effect.
- Require confirmation for consequential changes.
- Handle partial failures clearly.
- Record appropriate audit events.

A bulk action must not silently skip failed records or imply that all records were updated when only some succeeded.

# 12. Forms and Interaction Patterns

## 12.1 Field design

Each field should have:

- A persistent label.
- Appropriate input type.
- Required or optional status.
- Relevant help text.
- Clear validation feedback.

Placeholders should provide examples, not replace labels.

## 12.2 Confirmation dialogs

Use confirmation dialogs for consequential actions, including:

- Revoking an administrative assignment.
- Rejecting a membership request.
- Cancelling a transfer.
- Publishing a significant announcement.
- Performing a permitted bulk operation.

The dialog should explain what will happen.

Avoid confirmation dialogs for every minor interaction, as excessive prompts encourage users to dismiss them without reading.

## 12.3 Destructive actions

Destructive actions should be visually distinct from ordinary actions.

Use precise labels such as “Revoke assignment” rather than vague labels such as “Proceed.”

The backend must enforce the actual permission and workflow conditions.

## 12.4 Unsaved changes

Where a user could lose substantial work, warn them before navigating away from an edited form.

Do not create unnecessary warnings for trivial or automatically saved preferences.

## 12.5 Duplicate submission

Disable or otherwise protect the submission control while a request is in progress.

For consequential operations, frontend protection must be combined with backend idempotency and transaction safety.

# 13. Membership User Experience

## 13.1 Member directory

The member directory should prioritize quick identification and clear membership status.

It should support authorized search, filtering and pagination.

The directory must not expose private details by default.

## 13.2 Member profile

The profile should separate information into logical sections, such as:

- Basic profile.
- Contact information.
- Membership details.
- Congregation affiliation.
- Relevant history.
- Authorized administrative notes, if such notes are later approved.

Access to sensitive sections must be controlled independently where necessary.

The MVP must not introduce unrestricted pastoral-note functionality.

## 13.3 Membership request review

The reviewer should be able to:

1. View the request's status.
2. Examine authorized information.
3. Identify missing information.
4. Review a possible duplicate warning.
5. Approve or reject the request where authorized.
6. Record the decision.
7. View the result and relevant history.

The interface must distinguish identity verification from formal membership approval.

## 13.4 Membership status

Use clear, consistent status labels:

- Pending Verification.
- Active.
- Transfer Pending.
- Transferred.
- Inactive.
- Terminated.
- Rejected.

A status badge must not imply that the user has permissions beyond those granted by their assignment.

# 14. Transfer User Experience

Transfer workflows must be especially clear because they affect formal membership relationships.

## 14.1 Transfer detail page

Display:

- Transfer reference.
- Source organization, where disclosure is authorized.
- Receiving organization.
- Current status.
- Initiating actor.
- Relevant dates.
- Required approvals.
- Outstanding actions.
- Decision history.

Cross-tenant details must be limited to the information the viewer is authorized to access.

## 14.2 Receiving-side review

The reviewer should see:

- The minimum information needed for the decision.
- Any required verification tasks.
- Available decisions.
- The consequences of accepting or rejecting the transfer.
- Any outstanding additional approval.

## 14.3 Completion state

A completed transfer should show the final outcome and effective date.

A failed network request must not be displayed as a completed transfer.

Where the server's result is uncertain, provide a safe way to refresh or check the existing transfer rather than immediately submitting a second operation.

# 15. Events and Attendance

## 15.1 Events

The event interface should provide:

- Event title.
- Date and time.
- Venue or approved location details.
- Description.
- Publication status.
- Authorized editing and cancellation actions.

Time displays must use the organization's configured timezone while preserving correct underlying timestamps.

## 15.2 Attendance

Attendance entry should minimize unnecessary steps.

The interface should:

- Identify the relevant event or attendance session.
- Make the recording status clear.
- Support correction by authorized users.
- Prevent accidental duplicate entries where required.
- Provide a clear save result.

Attendance reports must clearly state their organizational scope and date range.

# 16. Communications and Member Engagement

## 16.1 Announcement creation

The announcement editor should include:

- Title.
- Message content.
- Authorized recipient scope.
- Draft and preview modes.
- Publication action.
- Publication status.

Recipient scope must be validated by the backend.

## 16.2 Publishing confirmation

Before publication, display a summary of:

- The intended audience.
- The publication channel.
- The content to be published.
- Any relevant scheduling or delivery settings supported by the MVP.

Do not imply that every recipient has received or read a message merely because it was published.

## 16.3 Notification preferences

Members should be able to manage eligible personal notification preferences.

Security-critical account messages must be handled separately from optional announcements and must not be suppressed where doing so would undermine required security controls.

## 16.4 MVP channel boundaries

The MVP supports:

- In-app announcements and notifications.
- Email communications.

SMS, WhatsApp and push notifications remain deferred unless explicitly approved through a later scope change.

# 17. Subscription Experience

Subscription information must be visible only to users authorized to access it.

The interface should distinguish:

- Current subscription status.
- Applicable plan.
- Renewal or expiry information, where available.
- Payment records and verification status, where authorized.
- Restricted features.
- Available recovery or renewal actions.

A restricted subscription must not cause the interface to suggest that organizational records have been deleted.

Subscription payment authority must not imply permission to read covered organizations' member data.

# 18. Notifications and Feedback

## 18.1 Toast notifications

Use transient notifications for simple outcomes that do not require further action.

Examples:

- A preference was saved.
- A filter was applied.
- A non-sensitive setting was updated.

Do not rely exclusively on transient notifications for important workflow decisions.

## 18.2 Persistent feedback

Use a persistent status area or detail page for:

- Membership approval outcomes.
- Transfer decisions.
- Subscription restrictions.
- Export availability.
- Security-related actions.
- Long-running tasks.

## 18.3 Error language

Errors should explain the problem and the next reasonable action.

Avoid exposing database errors, stack traces, internal service names or security-sensitive details.

# 19. Accessibility

The interface must target WCAG 2.2 AA, where applicable.

Requirements include:

- Full keyboard operation.
- Visible focus indicators.
- Appropriate semantic HTML.
- Correct heading hierarchy.
- Accessible labels and descriptions.
- Clear validation messages.
- Sufficient text and interface contrast.
- Meaningful link and button labels.
- Accessible dialogs and focus management.
- Status communication that does not rely on colour alone.
- Responsive layouts at increased zoom.
- Reduced-motion support where appropriate.

Touch controls must be designed for reliable use on mobile devices. Apply WCAG 2.2 target-size requirements and exceptions correctly rather than relying on visual estimates alone.

Automated accessibility checks must be supplemented by manual keyboard testing and appropriate assistive-technology testing.

# 20. Localization and Regional Considerations

## 20.1 Initial language

English is the initial interface language.

Nyanja and Bemba are potential later additions and must not be treated as committed MVP requirements.

## 20.2 Date and time

Display dates and times according to clear, consistent locale conventions.

Use the organization's configured timezone for event scheduling and other local-time concepts.

Store timestamps consistently on the backend and distinguish date-only values from instants.

## 20.3 Currency

Church financial management is excluded from the MVP.

Subscription pricing and payment records must use the currency configured for the relevant commercial offering. Zambian kwacha may be the initial market currency, but the implementation must not hard-code currency assumptions into general-purpose formatting components.

## 20.4 Names and contact details

Forms must accommodate realistic name and contact formats.

Avoid unnecessary assumptions about name order, surname availability or the formatting of phone numbers.

# 21. Design Tokens and Component Governance

The design system should be implemented through shared tokens and reusable components.

The initial token categories include:

- Colour.
- Typography.
- Spacing.
- Border radius.
- Borders.
- Shadows.
- Focus indicators.
- Layering and z-index.
- Responsive breakpoints.
- Animation and reduced-motion behavior.

Components must use approved tokens rather than repeatedly defining unrelated values.

Changes to shared tokens require visual regression testing of affected screens.

The team should document when a component is appropriate, its accessibility requirements and any supported variants.

# 22. Usability Testing

Before the controlled pilot, test representative users completing core tasks.

Suggested tasks include:

1. Sign in and select an organization.
2. Find a member.
3. Submit a membership request.
4. Review and approve a membership request.
5. Review a transfer.
6. Record attendance.
7. Create and publish an announcement.
8. Find a subscription restriction notice.
9. Update personal information.
10. Sign out securely.

Evaluate:

- Task completion rate.
- Completion time.
- User errors.
- Confusion about organization context.
- Misunderstanding of membership and transfer statuses.
- Accessibility barriers.
- Mobile usability.
- Clarity of authorization failures.

Testing must include users with differing levels of technical experience.

# 23. Acceptance Criteria

The UI/UX design is ready for implementation when:

- The design tokens are approved and contrast-tested.
- Desktop and mobile application shells are specified.
- Navigation reflects the approved information architecture.
- Role-aware dashboards have defined content rules.
- Standard list, detail, form and workflow templates are documented.
- Membership and transfer interfaces match CH-06.
- Permission-aware actions match CH-05.
- Subscription interfaces preserve the separation between billing and data access.
- Accessibility requirements are incorporated into components and page templates.
- Responsive behavior is defined.
- Usability testing criteria are measurable.
- Shared components have documented interaction and accessibility behavior.

---

**End of **