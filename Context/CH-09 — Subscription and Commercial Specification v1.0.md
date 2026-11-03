# CHURCH ERP
## CH-09 — Subscription and Commercial Specification

**Document ID:** CH-09  
**Version:** 1.0  
**Status:** Design baseline — pending resolution of open commercial decisions  
**Product:** Church ERP  
**Initial market:** Zambia  
**Commercial model:** Multi-tenant Software as a Service (SaaS)  
**Currency consideration:** Zambian Kwacha (ZMW), subject to final commercial and accounting validation  
**Dependencies:** CH-01 Master Design Decisions Register, CH-02 Product Requirements and MVP Scope, CH-03 Technical Foundation Design, CH-04 Logical Database Design, CH-05 Authorization and Role Matrix, CH-06 Organization, Membership and Transfer Workflows, CH-07 Frontend Specifications, and CH-08 UI/UX Design Specification.

---

# 1. Purpose

This document specifies the subscription, billing, payment-verification and entitlement mechanisms for Church ERP.

The objective is to establish a commercially viable SaaS model while ensuring that:

1. Each church or denomination receives only the functionality included in its subscription.
2. Subscription payment does not automatically grant access to church records.
3. A denomination can pay for subordinate churches without automatically receiving access to their member information.
4. Subscription expiry does not delete church data.
5. Manual payment verification is auditable and resistant to unauthorized activation.
6. Subscription restrictions are predictable, proportionate and reversible where appropriate.
7. Future payment automation can be introduced without redesigning the core subscription model.
8. Church financial management remains outside the MVP.

This specification defines the system behaviour and design constraints. It does not finalize prices, plan limits, payment providers or contractual terms.

# 2. Commercial Model

## 2.1 Subscription-based SaaS

Church ERP will operate as a subscription-based software service.

Churches and eligible church-governing organizations pay for access to defined system capabilities. The platform maintains the subscription state and determines which subscription-dependent features are available.

The subscription model must support:

- Independent churches.
- Churches operating multiple branches or congregations.
- Denominations and other governing organizations.
- Denominations sponsoring subscriptions for subordinate churches where the commercial arrangement permits.
- Future plan changes and additional subscription packages.
- Future automated payment processing.

The initial release will use **manual payment verification and subscription administration**. Automated payment-provider integration will be introduced only after the initial commercial and operational requirements have been validated.

## 2.2 Commercial principles

The following principles are mandatory:

| Principle | Requirement |
|---|---|
| Explicit coverage | Every subscription must identify the organization or organizations it covers. |
| Separation of duties | Recording a payment must not automatically authorize the same user to approve it when approval separation is required. |
| Entitlement enforcement | The backend must enforce plan restrictions on every protected operation. |
| Tenant isolation | Subscription relationships must not create unintended access to another organization's records. |
| Data preservation | Expiry, suspension or cancellation must not automatically delete church records. |
| Auditability | Material subscription and payment changes must be traceable. |
| Reconciliation | Recorded payments and subscription states must be reconcilable. |
| Provider independence | Core subscription logic must not depend on a single payment provider. |
| Configurability | Prices, limits, trial periods and grace periods must not be scattered as hard-coded application values. |
| Least privilege | Subscription administration must not imply unrestricted membership or organizational-data access. |

# 3. Subscription Ownership and Coverage

## 3.1 The coverage model

The system must distinguish four concepts:

1. **Payer:** The individual or organization responsible for paying.
2. **Subscription:** The commercial agreement governing access to the platform.
3. **Coverage:** The organization or set of organizations included in the subscription.
4. **Entitlements:** The features, capacity limits and service capabilities granted by the subscription.

These concepts must be represented separately.

For example, a denomination may pay for a church's subscription without receiving permission to view that church's membership register.

Likewise, a church administrator may be authorized to manage members but may not be authorized to change subscription pricing or approve payments on behalf of the platform.

## 3.2 Independent church

An independent church may:

- Register its organization.
- Select an available subscription plan.
- Nominate an authorized billing contact.
- Submit payment evidence.
- Receive subscription activation after the required verification.
- View its own subscription status and permitted billing information.
- Request renewal, plan changes or cancellation.

Its subscription does not grant it access to another church's data.

## 3.3 Multi-branch church

A church operating multiple branches may use a subscription that covers the parent organization and explicitly included branches.

The system must distinguish:

- Branches covered by the subscription.
- Branches not covered by the subscription.
- Branches awaiting activation or inclusion.
- Branches that have been removed from coverage.

The commercial configuration must specify whether branches are included in a plan or counted toward a configurable limit.

Adding a branch to the organizational hierarchy must not silently change the subscription price or coverage. If the change affects the subscription, the system must evaluate the change and communicate any required commercial action before applying it.

## 3.4 Denomination-sponsored subscriptions

A denomination may sponsor subscriptions for subordinate churches.

The subscription record must identify the sponsoring payer and the covered organizations.

The following controls apply:

- Sponsorship does not automatically grant access to covered churches' membership records.
- Each covered church retains its own organizational permissions.
- Coverage changes require authorization from an appropriate billing administrator.
- Removing a church from sponsorship must not delete its data.
- The system must define whether removal triggers a separate subscription, a grace period or another approved transition.
- Subscription administrators may see the billing information necessary to manage sponsorship, but not unrelated church records.

A denomination may receive additional governance access only through explicit organizational authorization and permissions, not merely because it pays.

## 3.5 Tenant and subscription boundaries

A tenant is a governance and data-isolation boundary; a subscription is a commercial boundary.

They must not be treated as interchangeable.

One tenant may have a subscription covering multiple organizations where the commercial arrangement permits. Conversely, an organization may require a separately managed subscription even when it has a relationship with another organization.

The final database design must support explicit coverage relationships rather than assuming a universal one-tenant-to-one-subscription mapping.

# 4. Subscription Plans and Entitlements

## 4.1 Plan catalogue

Church ERP will use a configurable plan catalogue.

Potential plan dimensions include:

- Number of covered branches or congregations.
- Number of active member records.
- Number of authorized administrative users.
- Availability of membership management.
- Attendance capabilities.
- Events and ministry management.
- Communications and member engagement.
- Reporting and export capabilities.
- Support level, if differentiated plans are introduced.

These are potential pricing dimensions, not finalized plan limits.

The MVP must not launch with invented prices or unvalidated usage limits.

## 4.2 Plan configuration

Each plan should define:

- Stable plan identifier.
- Display name and description.
- Publication status.
- Billing interval.
- Price and currency.
- Applicable coverage model.
- Included features.
- Usage limits.
- Trial eligibility, where applicable.
- Effective date and retirement status.
- Rules for existing subscribers when the plan changes.

Plan configuration must be versioned or otherwise preserved so that an existing subscription can be interpreted against the terms that applied to it.

Changing a plan's current price must not silently rewrite the historical price of an existing subscription.

## 4.3 Entitlement catalogue

Entitlements represent the capabilities granted by a subscription.

Examples include:

- `membership_management`
- `attendance_management`
- `event_management`
- `ministry_management`
- `communications`
- `basic_reporting`
- `data_export`
- `multi_branch_coverage`

These identifiers are illustrative. The final catalogue must be reconciled with the approved MVP requirements and implemented consistently across the API and frontend.

Each entitlement must define:

1. The feature it controls.
2. Whether it is a binary feature or a measurable limit.
3. The scope at which it applies.
4. The subscription states in which it is available.
5. Its behaviour when a limit is reached.
6. Any exceptions required for data recovery, compliance or billing.

## 4.4 Entitlement evaluation

The backend must evaluate access using the relevant subscription, coverage, entitlement and authorization information.

Conceptually:

**Operation permitted = valid authorization + correct organizational scope + applicable entitlement + valid operational state.**

All conditions must be satisfied.

For example, a user may have permission to manage attendance within a church but still be prevented from using that feature if the church's subscription does not include attendance management.

Conversely, a subscription may include membership management, but a user without membership-management permission must not gain access.

Subscription entitlements never replace role-based authorization.

## 4.5 Usage limits

When a plan imposes a usage limit, the system must define the relevant counting rules.

For example, a member limit must clarify whether it counts active members only or includes pending, inactive and transferred records.

The application must:

- Evaluate limits on the server.
- Prevent concurrent requests from bypassing hard limits.
- Provide clear usage information to authorized administrators.
- Avoid silently deleting or deactivating records to enforce a limit.
- Define whether reaching a limit blocks new records, prompts an upgrade or initiates another approved workflow.
- Preserve existing records when a subscription is downgraded.

Where limits must be strictly enforced, database constraints, transactional checks or other concurrency-safe mechanisms should be used as appropriate.

# 5. Subscription Lifecycle

## 5.1 Proposed states

The initial lifecycle is:

`TRIAL → ACTIVE → GRACE_PERIOD → RESTRICTED → CANCELLED`

This is a proposed baseline. The implementation must define valid transitions, including renewal and reactivation, rather than relying on a single linear state machine.

Recommended state definitions:

| State | Meaning | Access behaviour |
|---|---|---|
| `TRIAL` | An approved trial is in progress. | Trial entitlements are available within their defined limits. |
| `ACTIVE` | The subscription is valid and in good standing. | Purchased entitlements are available. |
| `GRACE_PERIOD` | The subscription period has expired or renewal is unresolved, but a configured grace period applies. | Access continues according to the approved grace policy. |
| `RESTRICTED` | Normal subscription-dependent use has been limited. | Only permitted functions remain available. |
| `CANCELLED` | The subscription has ended under the applicable cancellation policy. | Normal paid access is unavailable unless another valid subscription covers the organization. |

Additional states may be needed for payment disputes, pending activation or exceptional administration. Any additional states must have documented transition rules.

A failed payment attempt should not automatically be equated with cancellation. The system must distinguish payment status from subscription status.

## 5.2 Trial

The system should support configurable trials if the commercial strategy requires them.

Trial configuration must specify:

- Eligibility criteria.
- Duration.
- Available entitlements.
- Usage limits.
- Whether payment details are required.
- Whether a trial can be extended.
- Whether an organization can receive another trial.
- What happens when the trial expires.

Trial duration and eligibility are open commercial decisions.

Trial creation and extension must be audited. Repeated account creation or organization duplication must not provide an uncontrolled way to obtain unlimited trials.

## 5.3 Activation

A subscription may become active through an approved process.

For the MVP's manual-payment workflow, activation should require:

1. An authorized organization and billing contact.
2. A valid subscription selection or approved commercial arrangement.
3. A payment record or an explicitly authorized no-payment arrangement, such as an approved trial.
4. Verification of the required payment or commercial authorization.
5. Confirmation that the subscription covers the intended organization.
6. An authorized activation operation.
7. An audit record of the outcome.

The system must not activate a subscription merely because a user uploads a receipt or enters a transaction reference.

Where practical, payment verification and entitlement activation should be separate actions. Any combined operation must still enforce appropriate authorization and produce an auditable record.

## 5.4 Renewal

Renewal must preserve the subscription's commercial history.

The system should record:

- The subscription period being renewed.
- The amount and currency due.
- The due date.
- The applicable plan and price.
- Payment evidence and verification status.
- The resulting coverage period.
- The user or process that approved the renewal.

The renewal operation must be idempotent or protected by equivalent controls so that duplicate submissions cannot extend a subscription multiple times.

## 5.5 Grace period

A configurable grace period may allow churches time to resolve payment delays.

The grace policy must define:

- Duration.
- Whether normal features remain available.
- Whether warnings are displayed.
- Which communications are sent.
- Who can approve an exception or extension.
- What happens when the grace period ends.

Grace periods must not be extended indefinitely through repeated unapproved actions.

An authorized extension must record the reason, duration, approving user and audit event.

## 5.6 Restricted mode

Restricted mode must be designed to protect both commercial interests and the church's data.

It may block subscription-dependent activities such as:

- Creating new membership records.
- Publishing new announcements.
- Creating new events.
- Recording new attendance, where the final restriction policy permits.
- Using premium reporting or other paid features.

The precise restrictions must be defined by the final commercial policy.

At a minimum, the application must provide a controlled route for authorized users to:

- Sign in.
- View subscription status and payment instructions.
- Submit payment evidence.
- Contact support or request an approved exception.
- Access the recovery or export functions explicitly permitted by the applicable policy and law.

Read access to existing church data during restriction must be decided explicitly. It should not be assumed that all read access is automatically allowed or automatically blocked.

Restrictions must not erase historical data, alter membership status or silently change organizational permissions.

## 5.7 Cancellation

Cancellation must be explicit and auditable.

The system must distinguish:

- A request to cancel.
- An approved cancellation, where approval is required.
- The effective cancellation date.
- The end of paid coverage.
- The resulting access restrictions.
- Any outstanding payment or refund issue.

The cancellation policy must specify whether cancellation takes effect immediately or at the end of the paid period.

Cancelling a subscription does not automatically close the organization or delete its records.

If an organization closes, that is a separate organizational lifecycle and data-governance process.

## 5.8 Reactivation

Reactivation must follow an authorized workflow.

The system must verify the new subscription or approved payment arrangement, establish the correct coverage period, recalculate entitlements and restore permitted access.

Reactivation must not restore access to an organization that the user is no longer authorized to access.

# 6. Payment Management

## 6.1 MVP payment approach

The MVP will support manual payment recording and verification.

This allows commercial operations to begin before the platform has a fully automated payment integration.

The exact accepted payment methods remain open. The system must not assume a specific mobile-money provider, bank or payment gateway before provider suitability is validated.

## 6.2 Payment record

A payment record should contain, where applicable:

- Internal payment identifier.
- Subscription identifier.
- Payer reference.
- Amount.
- Currency.
- Payment method.
- External transaction reference.
- Date reported.
- Date received or settled, where known.
- Evidence reference, if evidence is required.
- Payment status.
- Recording user.
- Verification user.
- Verification timestamp.
- Rejection or exception reason.
- Audit timestamps.

Payment evidence must be stored securely. The record should reference the evidence rather than exposing unrestricted file paths or public download URLs.

The system must not store raw payment-card credentials.

## 6.3 Payment statuses

Proposed payment statuses:

- `RECORDED`
- `PENDING_VERIFICATION`
- `VERIFIED`
- `REJECTED`
- `REVERSED`
- `REFUNDED`
- `EXCEPTION_REVIEW`

The final implementation must define valid transitions and the meaning of each state.

A rejected payment may be resubmitted or replaced through a controlled workflow. The original record must remain available for audit.

A reversed or refunded payment must not be represented as a successful new payment. The system must determine whether the related subscription requires review, restriction or another action under the approved policy.

## 6.4 Payment verification

Payment verification must use evidence appropriate to the payment method.

A screenshot or receipt submitted by a customer is evidence for review; it is not conclusive proof of settlement.

The verification workflow must:

1. Confirm the expected payer or transaction reference where possible.
2. Check the amount and currency.
3. Check for duplicate transaction references.
4. Confirm that the payment is associated with the correct subscription or invoice.
5. Record the verification result and reviewer.
6. Record rejection or exception reasons.
7. Trigger subscription updates only through an authorized workflow.

Where the payment provider supports authoritative transaction confirmation, that confirmation should take precedence over unverified customer-submitted evidence.

## 6.5 Separation of duties

The MVP should support separation between payment recording and verification.

For normal manual processing, the preferred baseline is:

- An authorized user records the payment.
- An authorized verifier reviews it.
- A permitted subscription operation applies the resulting entitlement change.

The final policy must determine whether a single authorized platform billing administrator can perform all three actions for low-risk transactions, exceptional circumstances or small-scale pilot operations.

Any permitted exception must be explicit, restricted and audited.

## 6.6 Duplicate prevention

Duplicate payment processing can lead to incorrect subscription periods or financial records.

Controls must include:

- Unique external transaction references where the payment method provides reliable references.
- Idempotency keys or equivalent request deduplication for repeatable operations.
- Database-level uniqueness where appropriate.
- Validation of subscription period extensions.
- Reconciliation reports for suspected duplicates.
- Audit records for any authorized correction.

The system must not assume that two transactions with the same amount are duplicates. Amount alone is insufficient to establish transaction identity.

## 6.7 Payment reconciliation

Authorized billing personnel must be able to reconcile recorded payments with available provider statements or other authoritative records.

The MVP should support at least:

- A list of payments by date and status.
- Filtering by subscription, payer, reference and verification state.
- Identification of unverified and rejected payments.
- Identification of suspected duplicate references.
- Identification of payments not yet associated with a subscription.
- Recording reconciliation outcomes.
- Reporting on discrepancies requiring follow-up.

Reconciliation must not silently rewrite the original payment record. Corrections should create traceable changes or linked adjustment records.

## 6.8 Refunds and reversals

The system must distinguish refunds, reversals, corrections and subscription cancellation.

A refund should not simply delete the original payment.

The final policy must define:

- Who may authorize refunds.
- Whether refunds can be partial.
- How refunds affect the subscription period.
- How reversed payments are handled.
- What evidence is required.
- Whether a second approval is mandatory.
- How the adjustment is reported.

Automated refund execution is not required for the MVP unless separately approved.

# 7. Billing Administration and Permissions

## 7.1 Organization billing contact

An organization may designate an authorized billing contact.

The contact may be permitted to:

- View the subscription status and applicable coverage.
- View invoices or payment instructions where supported.
- Submit payment evidence.
- View the status of their own organization's payment submissions.
- Request plan changes or cancellation.
- Receive billing notifications.

A billing contact must not automatically receive membership-management, pastoral or other organizational permissions.

## 7.2 Organization administrator

An organization administrator may view subscription information necessary to manage the organization, subject to the final permission matrix.

The administrator must not automatically be able to:

- Change platform pricing.
- Approve platform-level payment verification.
- View another organization's payment evidence.
- Modify another tenant's subscription.
- Grant themselves platform billing permissions.

## 7.3 Platform billing administrator

A platform billing administrator may be authorized to:

- Manage plan catalogue entries.
- Review payment submissions.
- Verify or reject payments.
- Manage subscription activation and renewal.
- Review reconciliation exceptions.
- Approve policy-defined adjustments.
- Generate subscription reports.

Permissions must be granular enough to separate configuration, verification, adjustment and reporting duties where required.

Platform billing access must not imply unrestricted access to church membership records.

## 7.4 Platform support personnel

Support access must be limited to the information necessary to resolve the reported issue.

Support personnel should be able to see relevant subscription identifiers, states and error details without receiving unrestricted access to payment evidence or church member information.

Any exceptional access to church data must follow the controlled support-access model defined in CH-05 and CH-10.

## 7.5 Authorization requirements

Every billing endpoint must validate:

- Authenticated identity.
- Required permission.
- Applicable organizational or platform scope.
- Subscription and payment state.
- Whether the requested transition is allowed.
- Any required approval or reauthentication.

Hiding a button in the frontend is not authorization.

# 8. Subscription Data Model

The logical database design should include the following entities or their equivalent.

| Entity | Purpose |
|---|---|
| `Plan` | Defines available commercial plans. |
| `PlanVersion` or equivalent | Preserves the applicable plan terms and pricing history. |
| `EntitlementDefinition` | Defines recognized feature permissions and usage dimensions. |
| `PlanEntitlement` | Associates features and limits with a plan version. |
| `Subscription` | Represents the commercial subscription and its lifecycle. |
| `SubscriptionCoverage` | Associates a subscription with explicitly covered organizations. |
| `SubscriptionPeriod` | Records the relevant coverage and renewal periods. |
| `Invoice` | Records amounts due and the commercial basis for payment, if invoices are included in the MVP. |
| `Payment` | Records reported and verified payments. |
| `PaymentEvidence` | References securely stored supporting documents. |
| `PaymentAdjustment` | Records refunds, reversals and other authorized corrections. |
| `SubscriptionEvent` | Records material lifecycle transitions. |
| `ReconciliationRecord` | Records reconciliation outcomes and discrepancies. |
| `BillingContact` or equivalent assignment | Associates authorized billing contacts with an organization. |
| `CommercialAuditEvent` | Records material commercial actions where the general audit model does not already provide an appropriate structure. |

These are logical entities, not a finalized migration or ORM schema.

The final model must avoid unnecessary duplication of audit records if the central audit subsystem already provides reliable, appropriately scoped records.

## 8.1 Data integrity

The database and application must enforce:

- Valid foreign-key relationships.
- Valid currency and amount representations.
- Valid lifecycle transitions.
- Valid coverage relationships.
- Appropriate uniqueness constraints.
- Protection against duplicate payment references where suitable.
- Valid date ranges.
- Consistent tenant and organizational scope.
- Preservation of historical commercial terms.

Monetary values must use exact decimal or integer minor-unit representation, never floating-point arithmetic.

The currency must be explicit. ZMW may be the initial currency, but the system must not hard-code ZMW throughout the application or assume that future international subscriptions will use the same currency.

## 8.2 Date and time handling

Store event instants using timezone-aware database timestamps, normally PostgreSQL `timestamptz`.

Store date-only commercial concepts, where appropriate, as dates rather than artificial midnight timestamps.

The system must define the applicable business timezone for:

- Trial expiry.
- Billing due dates.
- Grace-period calculations.
- Subscription-period boundaries.
- Renewal notifications.

The UI must display dates consistently with the agreed organizational or billing timezone.

## 8.3 Historical pricing

When a subscription is activated or renewed, preserve the applicable price, currency, billing interval and relevant commercial terms.

A later plan-price change must not retroactively alter the amount due for a previously established period.

If an existing subscription is migrated to new pricing, the system must follow an explicit policy and record the change.

# 9. Subscription and Entitlement Processing

## 9.1 Authoritative decision point

The NestJS backend is the authoritative point for subscription-dependent access decisions.

The frontend may display plan information and hide unavailable features, but it must not determine entitlements independently of the backend.

The backend should provide a consistent entitlement evaluation service used by relevant application modules.

## 9.2 Example evaluation flow

For a request to create an event:

1. Authenticate the user.
2. Establish the requested organization context.
3. Verify that the user has permission to manage events.
4. Verify that the organization belongs to the authenticated user's permitted scope.
5. Resolve the subscription coverage for that organization.
6. Evaluate the event-management entitlement and any applicable limits.
7. Validate the requested operation and data.
8. Execute the operation within the required transaction.
9. Record the appropriate audit event.
10. Return a safe response.

Failure at any required authorization, coverage or entitlement step must prevent the protected operation.

## 9.3 Caching

Entitlement results may be cached only if the implementation guarantees safe invalidation.

Caches must be scoped to the relevant organization and subscription context.

The system must invalidate or refresh relevant cached decisions after:

- Subscription activation.
- Renewal.
- Expiry.
- Restriction.
- Cancellation.
- Plan changes.
- Coverage changes.
- Approved exceptions.
- Organization separation.

If the system cannot reliably establish that a cached entitlement remains valid, it should re-evaluate the entitlement rather than grant access based on stale information.

## 9.4 Background processing

Scheduled jobs may be used to:

- Identify approaching renewals.
- Send billing reminders.
- Transition expired subscriptions.
- Apply grace-period rules.
- Identify subscriptions requiring reconciliation.
- Generate operational reports.

Background processing must be idempotent and safe to retry.

The system must not rely exclusively on a user's next login to enforce expiry or restriction.

Every scheduled transition must validate the current state before applying changes. Duplicate job execution must not create duplicate renewals, notices or subscription-period extensions.

# 10. Billing Notifications

## 10.1 MVP channels

The MVP may use:

- In-app notifications.
- Email.

SMS, WhatsApp and push notifications remain deferred.

## 10.2 Notification events

The system should support configurable notifications for:

- Trial commencement.
- Trial approaching expiry.
- Subscription activation.
- Payment submission received.
- Payment verified.
- Payment rejected.
- Renewal approaching.
- Payment overdue.
- Grace period commencing.
- Grace period approaching expiry.
- Subscription restriction.
- Cancellation confirmation.
- Successful reactivation.
- A reconciliation issue requiring action by an authorized billing user.

## 10.3 Notification controls

Notifications must:

- Be sent only to authorized recipients.
- Avoid exposing unnecessary sensitive information.
- Avoid including full payment evidence or credentials.
- Use safe, generic recovery links where appropriate.
- Be processed asynchronously where practical.
- Support retries without duplicate business effects.
- Record delivery status when the channel provides reliable delivery information.

Billing and security notifications must be distinguished from optional church announcements.

A church's communications permissions must not automatically authorize it to receive another organization's billing notifications.

# 11. Subscription Reports

The MVP should provide operational reporting for authorized users.

## 11.1 Platform billing reports

Potential reports include:

- Active subscriptions.
- Trial subscriptions.
- Subscriptions approaching expiry.
- Subscriptions in grace period.
- Restricted and cancelled subscriptions.
- Payments awaiting verification.
- Rejected payments.
- Verified payments by period.
- Revenue recorded from verified payments.
- Suspected duplicate transactions.
- Reconciliation exceptions.
- Subscriptions by plan and currency.
- Covered organizations and sponsorship arrangements.

The term **revenue** must be used carefully. Verified payment totals are not necessarily equivalent to recognized accounting revenue. Formal revenue recognition, tax treatment and accounting reports require a separately validated financial policy.

## 11.2 Organization-level reports

An authorized organization billing contact may view only the subscription and payment information for the relevant organization or explicitly authorized coverage.

A sponsoring denomination's reports must not expose unrelated church information merely because the denomination pays for the subscription.

## 11.3 Exports

Billing exports must enforce the same authorization and coverage rules as interactive screens.

Exports must:

- Include only authorized records.
- Avoid unnecessary personal information.
- Be generated and stored securely.
- Use controlled download access.
- Be audited where appropriate.
- Expire or be deleted according to an approved retention policy.

# 12. Security and Fraud Controls

## 12.1 Payment security

The MVP must:

- Avoid storing raw card data.
- Restrict access to payment evidence.
- Validate uploaded evidence using the approved file-upload controls.
- Prevent public access to private payment files.
- Apply appropriate upload-size and file-type restrictions.
- Record payment verification and adjustment actions.
- Prevent unauthorized payment-state transitions.
- Avoid exposing internal payment references through unnecessary public endpoints.

## 12.2 Subscription manipulation

The system must defend against:

- Unauthorized plan upgrades.
- Unauthorized subscription activation.
- Repeated renewal requests.
- Reuse of payment evidence across subscriptions.
- Duplicate payment references.
- Unauthorized changes to coverage.
- Forged client-side entitlement values.
- Requests targeting another organization's subscription.
- Stale cached entitlements after restriction.
- Concurrent operations that exceed plan limits.
- Unauthorized grace-period extensions.

Critical controls must be enforced server-side and, where applicable, backed by database constraints.

## 12.3 Webhook security for future integrations

When automated payment integration is introduced, webhook processing must:

1. Validate the provider's signature using the provider's documented mechanism.
2. Verify relevant timestamps or freshness protections where supported.
3. Reject malformed or unauthenticated events.
4. Deduplicate provider event identifiers.
5. Prevent replay from causing duplicate business effects.
6. Validate the transaction against the expected payer, amount, currency and subscription.
7. Process events idempotently.
8. Record the outcome for reconciliation.
9. Avoid granting access solely because an unverified event claims that a payment succeeded.
10. Handle out-of-order events without corrupting subscription state.

Webhook endpoints must be rate-limited and monitored appropriately. Provider credentials and signing secrets must be stored securely and must not appear in logs.

## 12.4 Least privilege and audit

Privileged billing actions must be limited to authorized roles.

Audit records should capture, where appropriate:

- Actor.
- Action.
- Target subscription or payment.
- Previous and resulting state.
- Timestamp.
- Reason for exceptional changes.
- Approval information.
- Correlation or request identifier.

Audit records must not contain payment credentials or unnecessary sensitive information.

# 13. Data Protection and Retention

Subscription and payment records may contain personal information about billing contacts and individuals submitting payment evidence.

The system must apply data minimization and purpose limitation.

The design must define retention rules for:

- Subscription history.
- Payment records.
- Payment evidence.
- Invoices and commercial documents.
- Reconciliation records.
- Billing communications.
- Commercial audit events.

Retention must be based on applicable legal, contractual, operational and dispute-resolution requirements.

A cancelled subscription does not justify retaining every uploaded document indefinitely. Conversely, deleting a payment record immediately upon cancellation may undermine legitimate reconciliation or legal obligations.

Church membership data and billing data must remain logically distinct. A subscription dispute must not automatically authorize a billing administrator to inspect unrelated pastoral or membership information.

For Zambia, the production data-residency design must remain consistent with the applicable requirements of the Data Protection Act No. 3 of 2021 and the legal review specified in the broader project decisions.

# 14. User Interface Requirements

The frontend specifications in CH-07 and the UI/UX design rules in CH-08 govern presentation and interaction.

## 14.1 Subscription overview

Authorized users should see:

- Current subscription status.
- Applicable plan.
- Covered organizations.
- Current coverage period.
- Renewal or expiry date.
- Applicable usage and limits.
- Outstanding payment or verification status.
- Available next actions.

The screen must distinguish payment status from subscription status.

For example, a payment may be verified while an authorized activation operation remains pending.

## 14.2 Plan selection

Plan selection must display:

- Included features.
- Coverage rules.
- Usage limits.
- Price and currency.
- Billing interval.
- Trial terms, where applicable.
- Relevant restrictions or exclusions.

The UI must not imply that an unconfirmed payment has been received or that a subscription is active before activation is confirmed.

## 14.3 Payment submission

The payment-submission screen should provide:

- Applicable amount and currency.
- Payment instructions.
- Required reference information.
- Evidence-upload requirements, if applicable.
- A clear submission confirmation.
- Current verification status.
- A controlled way to correct or resubmit rejected information.

The screen must explain that submission is not equivalent to verification.

## 14.4 Restricted state

The UI must explain:

- Why access is restricted.
- Which capabilities are affected.
- What steps are available to restore service.
- Whether a payment is awaiting verification.
- How an authorized user can contact support or request review.

The application must avoid misleading users into believing their records have been deleted when access is merely restricted.

# 15. Operational Controls

## 15.1 Administrative changes

Changes to plan definitions, prices, usage limits, trial policy and grace-period configuration must be authorized and audited.

High-impact commercial changes should require review or approval according to the final operational policy.

A configuration change must not silently alter existing subscriptions unless the relevant migration policy explicitly permits it.

## 15.2 Monitoring

Operational monitoring should identify:

- Repeated payment-verification failures.
- Unusual activation or extension activity.
- High volumes of duplicate payment submissions.
- Unexpected entitlement-denial rates.
- Failed expiry and renewal jobs.
- Repeated webhook authentication failures.
- Reconciliation backlogs.
- Failed billing notifications.

Alerts must avoid exposing sensitive payment or personal data.

## 15.3 Incident handling

If a payment discrepancy, entitlement defect or unauthorized activation is detected, authorized personnel must be able to:

1. Identify affected subscriptions.
2. Suspend unsafe automated processing where necessary.
3. Preserve relevant audit evidence.
4. Correct the underlying issue through an authorized workflow.
5. Reconcile payment and subscription records.
6. Restore appropriate access.
7. Document the resolution.

An incident response must not silently rewrite the history of a payment or subscription.

# 16. Testing and Acceptance Criteria

The following scenarios are mandatory candidates for the MVP acceptance test suite.

| ID | Scenario | Expected result |
|---|---|---|
| SUB-001 | Activate a subscription after authorized payment verification. | Subscription activates with the correct plan and coverage. |
| SUB-002 | Submit payment evidence without verification. | Subscription does not become active solely because evidence was submitted. |
| SUB-003 | Attempt to activate a subscription without the required permission. | Request is denied and appropriately audited. |
| SUB-004 | A denomination pays for a subordinate church. | Coverage is applied without automatically granting access to church membership data. |
| SUB-005 | A user attempts to access another organization's subscription. | Backend authorization rejects the request. |
| SUB-006 | A subscription expires. | Applicable lifecycle rules run without deleting church data. |
| SUB-007 | A subscription enters grace period. | Only the access allowed by the configured grace policy is available. |
| SUB-008 | A subscription enters restricted mode. | Protected operations are blocked while approved billing and recovery functions remain accessible. |
| SUB-009 | A subscription is cancelled. | Cancellation is recorded and coverage ends according to the approved policy. |
| SUB-010 | A verified payment is submitted twice. | Duplicate processing does not extend the subscription twice. |
| SUB-011 | A payment is rejected. | The rejection reason is recorded and the controlled resubmission workflow is available. |
| SUB-012 | A payment is refunded or reversed. | The adjustment is preserved and the applicable subscription response is evaluated. |
| SUB-013 | A plan price changes. | Historical subscription terms remain correct. |
| SUB-014 | A covered organization is added or removed. | Coverage changes follow the authorized workflow and are audited. |
| SUB-015 | Two concurrent requests attempt to exceed a plan limit. | The applicable limit cannot be bypassed through concurrency. |
| SUB-016 | An entitlement cache remains stale after restriction. | The system prevents unauthorized use of the restricted entitlement. |
| SUB-017 | An expiry job runs twice. | The second execution does not duplicate side effects or corrupt the state. |
| SUB-018 | A forged or replayed future payment webhook is received. | The event is rejected or deduplicated without granting unauthorized access. |
| SUB-019 | A billing report is requested by an unauthorized user. | Access is denied. |
| SUB-020 | A cancelled organization later reactivates. | Access is restored only after the required checks, with correct coverage and permissions. |
| SUB-021 | An organization reaches a plan usage limit. | The configured limit behaviour is enforced without deleting existing records. |
| SUB-022 | A user changes organization context while viewing subscription data. | Data from the previous organization is not improperly exposed through stale state or cache. |

Acceptance testing must also include database integrity checks, authorization tests, tenant-isolation tests, retry/idempotency tests and audit verification.

# 17. MVP Scope Boundaries

## 17.1 Included

The subscription and commercial MVP includes:

- Configurable subscription plans.
- Subscription status and lifecycle management.
- Explicit subscription coverage.
- Basic entitlement evaluation.
- Manual payment recording.
- Manual payment verification.
- Authorized activation and renewal.
- Configurable grace-period and restricted-mode behaviour.
- Basic cancellation and reactivation workflows.
- Payment history and operational reports.
- Audit records for material billing actions.
- Email and in-app billing notifications.
- Secure handling of payment evidence where evidence is required.
- A provider-independent design for future payment automation.

## 17.2 Excluded from MVP

Unless separately approved, the following remain outside the initial release:

- Fully automated payment collection.
- Automated refunds.
- Multiple integrated payment gateways.
- Complex revenue-recognition accounting.
- Tax automation and jurisdiction-specific invoicing.
- Advanced financial forecasting.
- Full church finance and accounting.
- Double-entry bookkeeping.
- Bank reconciliation for church funds.
- Payroll and expense management.

**Important distinction:** Church ERP subscription billing is in scope. Managing a church's own income, offerings, donations, expenditure and accounts is not part of the MVP.

# 18. Open Commercial Decisions

The following decisions must be resolved before commercial launch.

| ID | Decision | Recommended approach |
|---|---|---|
| COM-01 | Initial plan catalogue | Launch with a small, configurable set of plans validated against real church needs. |
| COM-02 | Pricing | Validate willingness to pay and operating costs before setting prices. |
| COM-03 | Billing intervals | Start with the simplest commercially viable interval; add others only when justified. |
| COM-04 | Trial duration | Validate the duration and eligibility rules through pilot use. |
| COM-05 | Usage limits | Set limits from operational and commercial evidence, not arbitrary estimates. |
| COM-06 | Branch pricing | Decide whether branches are included, capped or charged separately. |
| COM-07 | Denomination sponsorship | Define how coverage is purchased, assigned, removed and transferred. |
| COM-08 | Grace period | Select a configurable duration and explicit access policy. |
| COM-09 | Renewal reminders | Set reminder timing, frequency and recipient rules. |
| COM-10 | Cancellation | Define whether cancellation is immediate or effective at the end of the paid period. |
| COM-11 | Refunds | Define eligibility, approval, partial-refund and subscription-adjustment rules. |
| COM-12 | Payment methods | Validate payment methods that are practical and reliable in Zambia. |
| COM-13 | Payment provider | Select a provider only after reviewing fees, availability, security, settlement and integration requirements. |
| COM-14 | Currency | Decide the initial currency and rules for any future multi-currency support. |
| COM-15 | Invoicing and tax | Obtain appropriate accounting and legal advice before finalizing obligations. |
| COM-16 | Support commitments | Define support channels, response targets and escalation rules. |
| COM-17 | Data retention | Approve retention periods for payments, evidence, invoices and audit records. |
| COM-18 | Restricted-mode access | Decide which existing records remain readable and which actions remain available. |
| COM-19 | Manual verification authority | Finalize role separation and permitted low-risk exceptions. |
| COM-20 | Price changes | Define notice, consent and migration rules for existing subscribers. |
| COM-21 | Trial abuse prevention | Establish proportionate controls that do not unnecessarily block legitimate churches. |
| COM-22 | Revenue reporting | Define the distinction between cash collected, verified payments, outstanding amounts and recognized revenue. |

These decisions must be recorded in CH-01 before implementation choices that depend on them are finalized.

# 19. Implementation Dependencies

Before implementation, reconcile this document with:

1. **CH-01:** Record the approved commercial decisions and unresolved items.
2. **CH-02:** Confirm that all paid features align with the approved MVP scope.
3. **CH-03:** Define the subscription module, API boundaries, background processing and integration adapters.
4. **CH-04:** Finalize subscription, coverage, payment and audit relationships.
5. **CH-05:** Approve the executable permission matrix for billing actions.
6. **CH-06:** Confirm how subscription restriction interacts with organizational suspension, transfer and separation.
7. **CH-07:** Implement the subscription routes, entitlement handling, cache invalidation and restricted-mode UI.
8. **CH-08:** Align subscription screens, error states, notifications and accessibility.
9. **CH-10:** Validate payment security, data protection, retention, audit and abuse controls.
10. **CH-11:** Include billing workflows, tenant-isolation tests, recovery tests and release acceptance criteria.
11. **CH-12:** Prioritize implementation according to dependencies and the approved MVP.

# 20. Definition of Done

The subscription and commercial module is ready for MVP acceptance when:

- Subscription coverage is explicit and cannot be inferred solely from organizational hierarchy.
- Plans and entitlements are configurable and consistently enforced by the backend.
- Subscription state is distinct from payment state.
- Manual payments can be recorded, reviewed, verified, rejected and reconciled.
- Unauthorized activation, renewal and adjustment attempts are denied.
- Duplicate processing cannot produce duplicate subscription extensions.
- Expiry, restriction and cancellation preserve church records.
- Authorized billing and recovery functions behave according to the approved policy.
- Subscription coverage does not grant unauthorized access to church records.
- Material commercial actions are auditable.
- Payment evidence is securely stored and access-controlled.
- Operational reports enforce authorization and organizational scope.
- Future payment automation can be introduced through a controlled, provider-independent integration.
- The required acceptance, security, concurrency and tenant-isolation tests pass.
- Open commercial decisions affecting production have been resolved and documented.

---

**End of CH-09 — Subscription and Commercial Specification v1.0**