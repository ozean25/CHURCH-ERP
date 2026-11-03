# CHURCH ERP
## CH-11 — Testing, Deployment, Pilot and Release Plan

**Document ID:** CH-11  
**Version:** 1.0  
**Status:** Proposed delivery baseline  
**Product:** Church ERP  
**Initial market:** Zambia  
**Application architecture:** Next.js frontend, NestJS API, PostgreSQL, Prisma  
**Deployment strategy:** Controlled development → staging → pilot → production  
**Dependencies:** CH-01 through CH-10

---

# 1. Purpose

This document defines the quality assurance, deployment, pilot and release process for Church ERP.

Its purpose is to ensure that the product is not released merely because its features appear to work. Each release must demonstrate that:

- Required functionality behaves correctly.
- Tenant boundaries are enforced.
- Permissions are enforced by the backend.
- Membership and organizational workflows preserve data integrity.
- Subscription restrictions work as specified.
- Sensitive information is appropriately protected.
- Database migrations are controlled.
- Backups can be restored.
- Production operations can be monitored and supported.
- Known defects and residual risks are understood before release.

The delivery process must support an individual developer or small team without introducing unnecessary enterprise-level complexity.

The process should be rigorous where failure could expose church records, compromise accounts or corrupt data, while remaining proportionate to the project's current scale.

# 2. Delivery Principles

The project will follow these principles.

## 2.1 Incremental delivery

Build the application in small, testable increments.

Each increment should provide a coherent capability, such as authentication, organization setup or membership verification, rather than a collection of unrelated screens.

## 2.2 Test alongside development

Testing is part of implementation, not a separate activity performed only after development is complete.

Every module must include tests for its business rules, authorization requirements and failure cases.

## 2.3 Security gates

Security-critical requirements must be verified before the corresponding feature is considered complete.

A membership module is not complete merely because users can register members; it must also prevent unauthorized cross-tenant access and unauthorized changes to membership status.

## 2.4 Reproducible deployments

The application must be deployable from version-controlled source code, documented configuration and reviewed database migrations.

A production release must not depend on undocumented manual changes made directly to the server.

## 2.5 Controlled exposure

New functionality should be exposed to a limited pilot before broad production release.

The pilot must use representative workflows and explicit acceptance criteria.

## 2.6 Data preservation

Deployment, failure recovery, subscription restriction and application updates must not cause uncontrolled data loss.

## 2.7 Evidence-based release

Release decisions must rely on test results, defect status, security checks, backup verification and pilot evidence—not on a subjective assessment that the application looks ready.

# 3. Release Scope

## 3.1 MVP modules

The initial release will cover the approved MVP:

1. Identity and access management.
2. Organizations, churches and congregations.
3. Membership registration, verification and management.
4. Membership transfers and duplicate review.
5. Attendance.
6. Events.
7. Ministries and departments.
8. Communications and member engagement.
9. Subscription and billing administration.
10. Audit and compliance.
11. Basic reporting and exports.
12. Platform administration and controlled support.

Church financial management remains outside the MVP.

## 3.2 Excluded capabilities

The release plan must not silently expand the MVP to include:

- Full accounting and church finance.
- Payroll.
- Double-entry accounting.
- Bank reconciliation.
- Advanced asset management.
- Advanced AI analytics.
- Direct member-to-member messaging.
- Automated payment collection unless separately approved.
- SMS, WhatsApp and push notifications.
- A dedicated React Native mobile application.

The initial user-facing product is a responsive, installable web application/PWA. The backend must remain suitable for the later React Native + Expo + TypeScript application.

# 4. Development Environments

The application must have clearly separated environments.

## 4.1 Local development

Purpose:

- Implement features.
- Run automated tests.
- Validate migrations.
- Perform debugging.
- Conduct local security checks.

Requirements:

- Use synthetic or appropriately de-identified data.
- Keep local credentials out of source control.
- Run a local or isolated PostgreSQL instance.
- Apply database migrations through the approved process.
- Document setup commands.
- Keep dependency versions controlled through the repository's lockfile.

Local development should be reproducible on a new machine using the documented setup process.

## 4.2 Automated testing environment

Purpose:

- Execute unit, integration, authorization and regression tests.
- Validate migrations and database constraints.
- Run tenant-isolation tests.
- Verify API contracts.

Requirements:

- Automated or controlled environment setup.
- Test-specific database credentials.
- Synthetic fixtures.
- Deterministic setup and cleanup.
- No dependency on production data.
- Reliable reporting of failures.

Security-sensitive tests must use the same relevant authorization and database policies as the application being tested.

## 4.3 Staging environment

Purpose:

- Rehearse production deployments.
- Test frontend and API integration.
- Validate environment configuration.
- Conduct user acceptance testing.
- Test migration and recovery procedures.
- Verify monitoring and notification behaviour.

Staging should resemble production in relevant architectural and security characteristics.

It must not expose real member information unnecessarily. Production secrets must not be reused casually in staging.

## 4.4 Pilot environment

The pilot may use the production environment with a limited set of real churches, provided the environment satisfies the approved production security and data-protection requirements.

A separate pilot environment may be used if it meets the same requirements and supports the required integrations.

The term *pilot* does not justify weaker security, public database exposure or unverified data-residency arrangements.

Pilot participants must be informed of the product's scope, limitations, support process and applicable data-handling arrangements.

## 4.5 Production environment

Production must have:

- HTTPS.
- Restricted administrative access.
- Protected secrets.
- Private database connectivity.
- Tenant isolation.
- Backup and recovery procedures.
- Monitoring and alerting.
- Controlled deployment credentials.
- A documented release and rollback procedure.
- Approved data-residency and legal arrangements.
- A defined incident-response process.

The selected hosting arrangement must be validated against the project's security and legal requirements before real sensitive data is processed.

# 5. Source Control and Branching

## 5.1 Repository structure

The repository will follow the approved monorepo structure, including:

- `apps/web`
- `apps/api`
- Shared packages for contracts, configuration and reusable functionality.
- `prisma/`
- `docs/`
- `scripts/`
- `infrastructure/`

The precise directory structure may evolve, but changes must be documented and consistent with CH-03 and CH-07.

## 5.2 Branching approach

Use a simple branching model appropriate for the team:

- Main branch: releasable code.
- Feature branches: isolated implementation work.
- Release tags: identifiable release versions.

Long-lived branches should be avoided unless they solve a demonstrated coordination problem.

Changes to authentication, tenant isolation, database migrations, payment verification and deployment configuration require particular scrutiny.

## 5.3 Commit and review requirements

Each change should:

- Have a clear purpose.
- Be limited enough to review.
- Include relevant tests.
- Avoid unrelated modifications.
- Exclude secrets and real member data.
- Document material configuration or migration changes.

Where the project is developed by one person, a self-review checklist and automated checks should provide a minimum review discipline. Independent review should be sought for high-risk changes when practical.

# 6. Testing Strategy

Testing must occur at several levels.

## 6.1 Unit testing

Unit tests validate isolated business rules and functions.

Examples:

- Membership status transition validation.
- Subscription lifecycle rules.
- Entitlement evaluation.
- Permission evaluation.
- Input normalization.
- Date and billing-period calculations.
- Usage-limit calculations.
- Duplicate-candidate scoring logic, if implemented.
- Validation of transfer eligibility.

Unit tests should not depend on a production database or external payment provider.

## 6.2 Integration testing

Integration tests validate interactions between application components.

Examples:

- NestJS services and PostgreSQL.
- Prisma queries and tenant-scoped data access.
- Authentication and session persistence.
- Authorization and database constraints.
- Membership registration and verification.
- Subscription activation and entitlement evaluation.
- File authorization and private storage.
- Background jobs and durable state changes.
- Audit recording and business transactions.

The database integration tests must use a real PostgreSQL-compatible environment. SQLite is not an adequate substitute for validating PostgreSQL RLS behaviour.

## 6.3 API testing

API tests must validate:

- Request validation.
- Authentication.
- Permission enforcement.
- Organizational scope.
- Subscription entitlement checks.
- Valid and invalid state transitions.
- Error responses.
- Rate limiting.
- Pagination and filtering.
- Idempotency where required.
- OpenAPI contract consistency.

The test suite must include direct API calls that bypass frontend navigation and disabled controls.

## 6.4 Frontend testing

Frontend tests should cover:

- Login and recovery flows.
- Organization switching.
- Role-aware navigation.
- Form validation.
- Loading and error states.
- Membership workflows.
- Transfer workflows.
- Subscription and restricted-mode screens.
- Accessibility-critical interactions.
- Cache invalidation after context changes.
- Responsive layouts.

Automated browser tests should cover the most important end-to-end workflows.

## 6.5 End-to-end testing

End-to-end tests must validate representative workflows from the user's perspective.

Examples:

**Church setup**
1. An authorized user registers an organization.
2. The organization completes required verification.
3. An administrator configures permitted organizational details.
4. The system records the relevant audit events.

**Membership registration**
1. A person registers an account.
2. A membership request is submitted.
3. An authorized representative verifies the request.
4. The membership becomes active only after the required approval.
5. An unauthorized user cannot approve the request.

**Membership transfer**
1. A transfer is initiated by an authorized party.
2. The receiving organization reviews it.
3. Required approvals are collected.
4. The system completes the transfer safely.
5. History is preserved and notifications are processed.
6. A duplicate or concurrent transfer cannot corrupt membership state.

**Subscription renewal**
1. A payment is recorded.
2. An authorized verifier reviews it.
3. The payment is verified or rejected.
4. The subscription is renewed only through the permitted workflow.
5. Duplicate requests do not extend the subscription twice.

## 6.6 Regression testing

A change to one module must not silently break another.

Regression tests should cover shared components such as:

- Authentication.
- Authorization.
- Organization context.
- Tenant isolation.
- Audit recording.
- Subscription entitlements.
- Notification delivery.
- Database migrations.

Security-sensitive regression tests must run whenever related authorization or data-access code changes.

# 7. Tenant Isolation and Security Test Gates

Tenant isolation is a release-blocking requirement.

## 7.1 Required test setup

Create synthetic test organizations representing at least:

- Independent Church A.
- Independent Church B.
- Denomination C.
- A subordinate church covered by Denomination C's subscription.
- A user with explicitly assigned access to more than one organization.
- A user with no access to the target organization.
- A platform billing administrator.
- A controlled support user.

The test data must reflect different combinations of organizational hierarchy, subscription coverage and authorization.

## 7.2 Required attack tests

The test suite must verify that:

- Changing an organization ID does not grant access.
- Guessing a member ID does not reveal another tenant's record.
- A report cannot return unauthorized records through filtering or pagination.
- Export jobs cannot include another tenant's data.
- Private file URLs do not bypass authorization.
- A stale cache does not disclose the previous organization's data.
- A background job cannot process an arbitrary tenant identifier.
- Missing tenant context causes protected operations to fail.
- Pooled connections do not retain unsafe tenant context.
- RLS blocks unauthorized operations when application-level scoping is accidentally omitted.
- A subscription payer cannot access member data merely because it pays.
- Revoked organizational assignments no longer authorize protected operations.

Both positive and negative tests are required. The system must demonstrate that authorized access works and unauthorized access fails.

## 7.3 Release-blocking security failures

A release must not proceed with an unresolved critical finding involving:

- Cross-tenant data exposure.
- Authentication bypass.
- Privilege escalation.
- Unauthorized access to sensitive files.
- Circumvention of critical entitlement controls.
- Loss of required audit evidence.
- Unrecoverable production data.

High-risk findings must be remediated or explicitly addressed through an accountable risk-acceptance process before release.

# 8. Data Integrity and Concurrency Testing

Church ERP contains workflows in which concurrent requests may conflict.

The system must test:

- Two administrators approving the same membership request.
- Two requests attempting to complete the same transfer.
- Concurrent requests that could violate the active-membership invariant.
- Duplicate payment verification.
- Repeated subscription-renewal requests.
- Concurrent updates to organizational assignments.
- Concurrent changes to plan usage limits.
- Retried background jobs.
- Repeated notification processing.
- Conflicting edits to the same record.

The database must enforce critical invariants where possible.

For operations requiring multiple related changes, use appropriate transactions and concurrency controls.

A transaction must revalidate relevant state before applying a high-impact change.

Retries must be bounded and must not duplicate business effects.

# 9. Database Migration and Release Procedures

## 9.1 Migration policy

All schema changes must be represented by reviewed, version-controlled migrations.

Manual production schema changes are prohibited except under a documented emergency procedure.

Before a migration is released:

1. Review the migration.
2. Apply it to a representative environment.
3. Run migration and application tests.
4. Validate affected data relationships.
5. Assess locking and downtime implications.
6. Define the recovery approach.
7. Confirm backup readiness for high-risk changes.

## 9.2 High-risk migration procedure

For high-risk migrations:

1. Confirm that a suitable backup exists.
2. Verify that the backup is usable or that the required recovery mechanism is available.
3. Identify affected tables and records.
4. Define expected row counts or other validation measures.
5. Apply the migration in staging.
6. Test the application against the migrated schema.
7. Review operational impact.
8. Obtain release approval.
9. Apply the migration during the approved deployment window.
10. Validate the result.
11. Monitor for errors and data-integrity failures.

A successful migration command does not prove that the resulting data is correct.

## 9.3 Expand-and-contract

Where compatibility risks are material, use an expand-and-contract approach:

- Add the new schema in a backward-compatible way.
- Deploy code that can operate during the transition.
- Backfill data if necessary.
- Validate the new representation.
- Switch reads and writes.
- Remove obsolete structures only after the transition is verified.

## 9.4 Rollback limitations

Application rollback and database rollback are different operations.

A previous application version may not work with a changed schema.

For every high-risk release, document whether recovery means:

- Reverting the application.
- Applying a forward corrective migration.
- Restoring from backup.
- Rebuilding an affected environment.
- Using another explicitly tested recovery procedure.

Restoring a full database backup can discard valid transactions created after that backup. It must not be treated as a routine substitute for safe migrations.

# 10. Deployment Pipeline

## 10.1 Minimum pipeline

The initial deployment process should perform, as applicable:

1. Dependency installation from the committed lockfile.
2. Formatting and static analysis.
3. Type checking.
4. Unit tests.
5. Integration tests.
6. API and authorization tests.
7. Tenant-isolation tests.
8. Build verification.
9. Dependency and secret scanning.
10. Migration validation.
11. Staging deployment.
12. Smoke tests.
13. Approval for production release.

Some checks may be introduced incrementally, but security-critical tests must not be omitted from the release gate.

## 10.2 Configuration management

Environment-specific configuration must be externalized.

Production secrets must not be embedded in the frontend build, source code or public environment variables.

Required configuration must be validated at startup.

The application should fail safely when a required secret, database connection or critical configuration value is missing or invalid.

## 10.3 Deployment access

Deployment credentials must be restricted to authorized personnel and systems.

Where supported, prefer short-lived credentials and controlled deployment identities over shared permanent credentials.

Production access must not be granted to every developer by default.

## 10.4 Deployment order

The deployment process must account for compatibility between:

- Database schema.
- API version.
- Frontend version.
- Background-job payloads.
- Scheduled jobs.
- External integrations.

For incompatible changes, use an explicitly planned transition rather than assuming all components will update simultaneously.

# 11. Backup and Disaster Recovery Testing

## 11.1 Backup stages

**Development**

- Automated database backup where appropriate.
- Documented restore procedure.
- Synthetic data only.

**Pilot**

- Encrypted backups stored separately from the primary failure domain where feasible.
- Backup-failure monitoring.
- A successful restoration test before real church data is introduced.

**Early production**

- Approved retention policy.
- Improved monitoring.
- Point-in-time recovery where supported and justified.
- Defined recovery responsibilities.

**Growth**

- Comprehensive disaster-recovery planning.
- Regular recovery exercises.
- Capacity and recovery-time validation.
- Documented contingency arrangements.

## 11.2 Recovery validation

Recovery tests must verify:

- Database restoration.
- Required uploaded files.
- Application configuration.
- Encryption keys and other recovery-critical secrets.
- Migration compatibility.
- Authentication and authorization.
- Tenant isolation after restoration.
- Consistency of critical membership and subscription records.
- Monitoring and notification operation.

## 11.3 Recovery targets

The project has proposed an RPO of 15 minutes and an RTO of 4 hours.

These remain planning targets until validated against the actual infrastructure, backup frequency, recovery process, costs and test results.

Do not publish them as guaranteed service commitments until the team can demonstrate that they are achievable.

# 12. Pilot Programme

## 12.1 Pilot objectives

The pilot must validate both technical correctness and operational suitability.

It should establish whether:

- Churches can complete onboarding without excessive assistance.
- Administrators understand the permission model.
- Membership workflows reflect real church practices.
- Membership transfers are understandable and reliable.
- Attendance and event workflows work in ordinary operating conditions.
- Communications reach the intended recipients.
- Subscription and payment procedures are clear.
- Reports meet basic operational needs.
- Users can operate the system on common mobile devices and variable network connections.
- Support and recovery processes are workable.

The pilot must also identify usability problems that automated testing cannot detect.

## 12.2 Pilot participants

Select a small, manageable group of churches representing relevant organizational patterns.

A useful pilot may include:

- An independent church.
- A multi-branch church.
- A church participating in a denomination or governing structure, where available and appropriate.

The pilot size should be determined by the team's capacity to support users, review feedback and resolve defects. A precise number should not be invented before those constraints are known.

## 12.3 Pilot readiness requirements

Before onboarding real churches, confirm:

- Applicable legal and data-residency requirements have been reviewed.
- Customer-facing privacy and data-handling arrangements are approved.
- Tenant isolation and critical authorization tests pass.
- Privileged accounts use required MFA.
- Backup restoration has been tested.
- Support contacts and escalation procedures exist.
- The subscription and payment workflow is operational.
- Known limitations are documented.
- The incident-response procedure is available.
- Pilot participants understand the product's current scope and support arrangements.

## 12.4 Pilot onboarding

For each participating organization:

1. Confirm an authorized organizational representative.
2. Establish the organization and its approved hierarchy.
3. Assign administrative roles explicitly.
4. Explain the permission model.
5. Configure subscription coverage.
6. Verify the organization's access.
7. Test representative workflows.
8. Confirm that users can reach support.
9. Record onboarding issues.
10. Obtain feedback through the agreed process.

Bulk-imported membership data must be validated and imported through a controlled workflow. The team must not assume that an uploaded spreadsheet is accurate or that every row should automatically become an active membership record.

## 12.5 Pilot data migration

If importing existing church data:

- Agree the import scope.
- Document source fields and destination mappings.
- Minimize the information imported.
- Validate required fields and data types.
- Detect potential duplicates.
- Obtain appropriate authorization for the import.
- Test with a representative sample.
- Preserve source records until the import is validated, subject to the approved retention policy.
- Reconcile record counts and relationships.
- Record the import outcome.
- Define a correction or recovery procedure.

Sensitive data must not be moved into the pilot until the hosting and data-protection requirements have been satisfied.

## 12.6 Pilot feedback

Collect feedback on:

- Functional defects.
- Confusing workflows.
- Permission problems.
- Performance.
- Mobile usability.
- Network reliability.
- Missing essential capabilities.
- Reporting limitations.
- Support quality.
- Data accuracy.

Feedback must be categorized rather than treated as an undifferentiated feature-request list.

The team should distinguish defects from usability improvements, optional features and requests outside the MVP.

# 13. Defect Management

## 13.1 Severity levels

| Severity | Definition | Release treatment |
|---|---|---|
| Critical | Confirmed severe security compromise, cross-tenant exposure, unrecoverable data loss or equivalent failure. | Release blocked; immediate containment and remediation. |
| High | Major workflow failure, serious data-integrity risk or significant security weakness. | Normally release-blocking; requires remediation or explicit accountable risk acceptance. |
| Medium | Material but bounded functional or usability defect with a viable workaround. | Assess impact and agree resolution before release. |
| Low | Minor usability, visual or non-critical functional issue. | May be deferred with a recorded backlog item. |

Severity should reflect actual impact, exposure and exploitability, not simply the number of users who reported the issue.

## 13.2 Defect records

Each defect should include:

- Identifier.
- Summary.
- Affected module.
- Reproduction steps.
- Expected result.
- Actual result.
- Severity and priority.
- Environment.
- Relevant logs or evidence, sanitized of sensitive information.
- Assigned owner.
- Resolution.
- Regression test, where appropriate.

Security defects must be handled with appropriate confidentiality and restricted access to supporting evidence.

# 14. Performance, Accessibility and Compatibility

## 14.1 Performance

The application should be tested under realistic workloads.

Existing frontend design targets are:

- Largest Contentful Paint (LCP): no more than 2.5 seconds.
- Interaction to Next Paint (INP): no more than 200 milliseconds.
- Cumulative Layout Shift (CLS): no more than 0.1.

These are proposed user-experience targets and must be measured in representative conditions.

They do not replace backend response-time, throughput or database-performance targets, which must be established through workload analysis.

## 14.2 Accessibility

The product targets WCAG 2.2 Level AA where applicable.

Testing should include:

- Keyboard navigation.
- Focus visibility and order.
- Accessible labels.
- Form-error announcements.
- Contrast.
- Screen-reader interaction for critical workflows.
- Responsive layouts and zoom.
- Authentication usability.

Automated accessibility tools are useful but cannot establish complete accessibility compliance by themselves.

## 14.3 Device and browser compatibility

Validate the supported browser and device matrix before pilot.

Testing should prioritize commonly used mobile and desktop browsers relevant to the target users.

The PWA must remain usable on smaller screens and under constrained network conditions.

Offline functionality must follow the approved conservative model: app-shell access and low-risk read-only behaviour only, unless further offline functionality has been separately designed and security-tested.

Sensitive membership changes must not be queued for uncontrolled later submission.

# 15. Monitoring and Operational Readiness

## 15.1 Application monitoring

Monitor:

- Application availability.
- API error rates.
- Database connectivity.
- Background-job failures.
- Email delivery failures where observable.
- Authentication abuse.
- Tenant-isolation errors.
- Subscription-processing failures.
- Storage capacity.
- Backup failures.
- Unexpected resource consumption.

Monitoring must not collect unnecessary personal information.

## 15.2 Health checks

Health checks should distinguish between:

- Application process health.
- Readiness to serve requests.
- Critical dependency availability.

Health endpoints must not disclose credentials, connection strings or sensitive internal state.

## 15.3 Operational runbooks

Before production, document procedures for:

- Deployment.
- Failed deployment recovery.
- Database migration failure.
- Backup restoration.
- Credential rotation.
- Privileged account recovery.
- Security incident response.
- Subscription-processing failure.
- Background-job recovery.
- Email delivery problems.
- Tenant-isolation incident handling.

Runbooks should be tested where practical, not merely written.

# 16. Production Release Checklist

A release may proceed only when the applicable checklist is satisfied.

### Functional readiness

- [ ] MVP scope matches CH-02.
- [ ] Critical user workflows pass acceptance testing.
- [ ] Known defects are classified and reviewed.
- [ ] Membership and transfer invariants are enforced.
- [ ] Subscription and restricted-mode workflows are verified.

### Security readiness

- [ ] Backend authorization tests pass.
- [ ] Tenant-isolation tests pass.
- [ ] RLS behaviour is verified in the actual database architecture.
- [ ] Privileged MFA is operational.
- [ ] File and export authorization is verified.
- [ ] Secrets and dependency checks have been reviewed.
- [ ] No unresolved critical security defect remains.
- [ ] Audit logging and session revocation work as intended.

### Data and infrastructure readiness

- [ ] Database migrations have been tested.
- [ ] Backup restoration has been verified.
- [ ] Required configuration and secrets are available securely.
- [ ] Database access is appropriately restricted.
- [ ] Monitoring and alerting are active.
- [ ] Data-residency and applicable legal requirements have been reviewed.
- [ ] Retention and incident-response procedures are documented.

### Operational readiness

- [ ] Support responsibilities are assigned.
- [ ] Deployment and recovery runbooks are available.
- [ ] Pilot or acceptance findings have been reviewed.
- [ ] Known limitations are documented.
- [ ] Rollback or recovery strategy is defined.
- [ ] Release approval is recorded.

A checked box must represent verified evidence, not an assumption.

# 17. Release Strategy

## 17.1 Initial release

The initial release should follow this sequence:

1. Complete core architecture and security foundations.
2. Implement and test MVP modules incrementally.
3. Deploy to staging.
4. Complete integration and acceptance testing.
5. Verify recovery and security controls.
6. Resolve release-blocking defects.
7. Onboard a limited pilot group.
8. Monitor usage and collect feedback.
9. Correct material defects.
10. Review production-readiness evidence.
11. Approve broader production use.

## 17.2 Feature flags

Feature flags may be used to control the release of higher-risk or incomplete functionality.

They must not become a substitute for authorization.

A disabled frontend feature must still be protected by backend checks if its API remains reachable.

Feature-flag configuration must be access-controlled and audited where appropriate.

## 17.3 Rollback and recovery

For each release, identify:

- The current version.
- The proposed version.
- Schema changes.
- Configuration changes.
- Background-job compatibility.
- Known risks.
- Recovery options.
- Validation checks after deployment.

If a release introduces a critical security or data-integrity defect, stop further rollout and follow the documented containment and recovery procedure.

Do not automatically restore an old database snapshot without assessing the loss of legitimate transactions created after the snapshot.

# 18. Release Metrics

Track a small set of meaningful measures.

Potential measures include:

- Critical and high-severity defects outstanding.
- Automated test pass rate.
- Failed deployment rate.
- Deployment recovery time.
- Backup success and restoration-test outcomes.
- API error rate.
- Background-job failure rate.
- Tenant-isolation test results.
- Pilot onboarding completion.
- Pilot workflow completion.
- Support issues per organization.
- User-reported workflow problems.

Metrics should support decisions rather than create misleading targets.

For example, a high test pass rate is not meaningful if critical authorization scenarios are missing from the test suite.

# 19. Pilot Exit Criteria

The pilot should conclude only after the team has sufficient evidence to decide whether to proceed, extend the pilot or revise the product.

Minimum exit criteria:

1. Critical church workflows complete successfully.
2. No unresolved critical security defect remains.
3. No known cross-tenant data exposure remains.
4. Membership and transfer data integrity is demonstrated.
5. Subscription processing behaves according to the approved policy.
6. Backup restoration has been verified.
7. Support and incident-response procedures have been exercised or reviewed.
8. Material pilot defects have been resolved or accepted through a documented decision.
9. Participating organizations can complete agreed core tasks.
10. Performance and reliability are acceptable for the measured workload.
11. Applicable data-protection and hosting requirements are satisfied.
12. Remaining limitations and risks are documented.

A pilot should not be declared successful merely because participants have logged in or expressed general satisfaction.

# 20. Open Delivery Decisions

| ID | Decision | Required resolution |
|---|---|---|
| REL-01 | Initial pilot participants | Identify suitable organizations and authorized representatives. |
| REL-02 | Pilot duration | Determine a period sufficient to exercise the principal workflows. |
| REL-03 | Release owner | Assign responsibility for release approval. |
| REL-04 | Supported browser/device matrix | Validate against target users and operational constraints. |
| REL-05 | Test tooling | Select tools compatible with the chosen stack and team capacity. |
| REL-06 | CI/CD platform | Select a maintainable pipeline and hosting-compatible deployment method. |
| REL-07 | Monitoring stack | Select appropriate error tracking, health monitoring and alerting. |
| REL-08 | Backup frequency | Validate against recovery objectives and cost. |
| REL-09 | RPO/RTO | Confirm achievable values through testing. |
| REL-10 | Security assessment | Define pre-production review and penetration-testing scope. |
| REL-11 | Support process | Define support channels, ownership and escalation. |
| REL-12 | Pilot data migration | Define supported formats, validation and correction procedures. |
| REL-13 | Release frequency | Adopt a sustainable cadence after initial pilot experience. |
| REL-14 | Service commitments | Avoid contractual uptime or recovery promises until operational capability is demonstrated. |
| REL-15 | Production hosting | Confirm provider, location, security, recovery and legal suitability. |

# 21. Definition of Done

The testing, deployment, pilot and release process is ready for MVP acceptance when:

- Development and deployment environments are documented.
- Core automated tests are integrated into the development workflow.
- Critical workflows have acceptance tests.
- Tenant isolation and authorization have explicit release gates.
- Database migrations are version-controlled and tested.
- Backup restoration and recovery procedures are verified.
- Production configuration and secrets are managed securely.
- Monitoring and incident-response procedures are operational.
- Pilot onboarding and feedback processes are documented.
- Defect severity and release-blocking rules are agreed.
- Production-readiness criteria are evidence-based.
- Legal, hosting and data-residency requirements have been reviewed.
- Release and recovery responsibilities are assigned.
- The team can deploy, validate and recover the application using documented procedures.

---

**End of CH-11 — Testing, Deployment, Pilot and Release Plan v1.0**