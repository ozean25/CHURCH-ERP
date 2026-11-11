import Link from "next/link";
import { platformSections } from "./platform-sections";

function Heading({ title, description, eyebrow = "PLATFORM OPERATIONS" }: { title: string; description: string; eyebrow?: string }) {
  return <div className="platform-heading"><div><p>{eyebrow}</p><h1>{title}</h1><span>{description}</span></div></div>;
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return <article className="platform-metric"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function PlatformOverview() {
  const alerts = [
    ["Subscription review", "Sample payment evidence requires a separate approver", "Preview"],
    ["Support request", "A sample access request is awaiting policy review", "Preview"],
    ["Service health", "Live health checks are not connected to this screen", "Not connected"],
  ];
  return <>
    <Heading title="Platform overview" description="A high-level view of organizations, service operations, and review queues." />
    <div className="platform-section-caption"><span>Illustrative platform indicators</span><span>All numbers are synthetic</span></div>
    <div className="platform-metrics"><Metric label="Organizations" value="248" note="Sample count" /><Metric label="Active subscriptions" value="192" note="Sample count" /><Metric label="Items to review" value="07" note="Illustrative queue" /><Metric label="Service status" value="Preview" note="No live monitoring" /></div>
    <div className="platform-overview-grid">
      <section className="platform-panel"><div className="platform-panel-heading"><div><h2>Review queue</h2><p>Sample administrative attention items</p></div><Link href="/platform/support">Open queue →</Link></div><div className="platform-alert-list">{alerts.map(([title, detail, status]) => <div className="platform-alert" key={title}><span className="platform-alert-dot" /><span><strong>{title}</strong><small>{detail}</small></span><em>{status}</em></div>)}</div></section>
      <section className="platform-panel"><div className="platform-panel-heading"><div><h2>Platform boundaries</h2><p>Privileged operations are separate from church workspaces.</p></div></div><div className="platform-boundary-list"><div><strong>Scoped support</strong><span>Justification, approval, expiry, and audit are required.</span></div><div><strong>Billing separation</strong><span>Payment authority does not grant access to church records.</span></div><div><strong>Tenant isolation</strong><span>Platform views require explicit purpose and controls.</span></div></div></section>
    </div>
  </>;
}

function Organizations() {
  const rows = [
    ["ORG-0248", "Sample Church North", "Church", "Active", "Sample subscription"],
    ["ORG-0247", "Sample Community Church", "Church", "Pending verification", "No coverage"],
    ["ORG-0246", "Sample Regional Fellowship", "Denomination", "Active", "Sponsor preview"],
    ["ORG-0245", "Sample East Congregation", "Congregation", "Suspended preview", "Coverage unknown"],
  ];
  return <>
    <Heading title="Organizations" description="A platform-level directory preview with explicit lifecycle and coverage labels." />
    <div className="platform-section-caption"><span>Directory preview</span><span>Not an operational registry</span></div>
    <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>Organization directory</h2><p>Sample data · tenant access is not exposed here</p></div><button disabled title="Organization onboarding policy is pending" type="button">Review onboarding</button></div><div className="platform-table-scroll"><table><thead><tr><th>Reference</th><th>Organization</th><th>Type</th><th>Lifecycle</th><th>Subscription coverage</th></tr></thead><tbody>{rows.map(([id, name, type, status, coverage]) => <tr key={id}><td>{id}</td><td><strong>{name}</strong></td><td>{type}</td><td><span className="platform-status">{status}</span></td><td>{coverage}</td></tr>)}</tbody></table></div></section>
    <div className="platform-note"><strong>Governance warning</strong><span>Hierarchy is not authorization. A parent organization or subscription sponsor does not automatically access subordinate church records.</span></div>
  </>;
}

function Subscriptions() {
  const rows = [
    ["SUB-0881", "Sample Church North", "Plan pending", "Renewal review", "Payment verification"],
    ["SUB-0879", "Sample Community Church", "Plan pending", "Grace preview", "No payment record"],
    ["SUB-0872", "Sample East Congregation", "Plan pending", "Active preview", "Verified preview"],
  ];
  return <>
    <Heading title="Subscriptions" description="Preview of subscription coverage, manual payment review, and entitlement administration." />
    <div className="platform-note"><strong>Commercial decisions remain open</strong><span>Plan catalog, prices, limits, grace periods, and restrictions are placeholders. Do not use this preview to activate or restrict a service.</span></div>
    <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>Subscription register</h2><p>Fictional subscription references and organizations</p></div><button disabled type="button">Create plan</button></div><div className="platform-table-scroll"><table><thead><tr><th>Reference</th><th>Covered organization</th><th>Plan</th><th>State</th><th>Payment</th><th><span className="visually-hidden">Review</span></th></tr></thead><tbody>{rows.map(([id, name, plan, state, payment]) => <tr key={id}><td>{id}</td><td><strong>{name}</strong></td><td>{plan}</td><td><span className="platform-status">{state}</span></td><td>{payment}</td><td><button disabled aria-label={`Review ${id}`} type="button">Review</button></td></tr>)}</tbody></table></div></section>
    <div className="platform-boundary-cards"><article><strong>Coverage</strong><span>Payer, subscription, covered organizations, and entitlements stay distinct.</span></article><article><strong>Payment review</strong><span>Separate payment recording from approval where required.</span></article><article><strong>Restriction</strong><span>Expiry must not delete records or silently change data access.</span></article></div>
  </>;
}

function Support() {
  const requests = [
    ["SUP-0082", "Sample organization access question", "Requested", "Awaiting policy"],
    ["SUP-0081", "Sample billing clarification", "No data access", "Open"],
    ["SUP-0079", "Sample account recovery inquiry", "Identity check", "Open"],
  ];
  return <>
    <Heading title="Support access" description="A controlled support-request and approval interface, separate from organization administration." />
    <div className="platform-note"><strong>Privileged access is not available</strong><span>Support access needs defined authorization, purpose, scope, time limits, notification, and auditable approval before implementation.</span></div>
    <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>Support requests</h2><p>Sample requests only · no access can be granted here</p></div><button disabled type="button">Create request</button></div><div className="platform-table-scroll"><table><thead><tr><th>Reference</th><th>Request</th><th>Data scope</th><th>Status</th><th>Action</th></tr></thead><tbody>{requests.map(([id, title, scope, status]) => <tr key={id}><td>{id}</td><td><strong>{title}</strong></td><td>{scope}</td><td><span className="platform-status">{status}</span></td><td><button disabled type="button">Review</button></td></tr>)}</tbody></table></div></section>
    <div className="platform-boundary-cards"><article><strong>Justification</strong><span>Every request has a recorded business purpose.</span></article><article><strong>Least privilege</strong><span>Support access is narrow and time bounded.</span></article><article><strong>Audit and notice</strong><span>Actions are traceable and follow the approved notification policy.</span></article></div>
  </>;
}

function Audit() {
  const rows = [
    ["11 Nov 2026 · 14:02", "Support access request reviewed", "Sample operator", "Preview"],
    ["11 Nov 2026 · 12:45", "Payment status changed", "Sample billing reviewer", "Preview"],
    ["10 Nov 2026 · 09:16", "Organization setup reviewed", "Sample operator", "Preview"],
  ];
  return <>
    <Heading title="Security audit" description="A platform audit interface preview for privileged and security-sensitive actions." />
    <div className="platform-note"><strong>Not an audit source</strong><span>These rows are synthetic. Real audit events must be server-generated, append-only, access-controlled, retained, and independently testable.</span></div>
    <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>Privileged activity</h2><p>Examples only; no real actors or security events</p></div><button disabled type="button">Export log</button></div><div className="platform-table-scroll"><table><thead><tr><th>Timestamp</th><th>Event</th><th>Actor</th><th>Evidence</th></tr></thead><tbody>{rows.map(([date, event, actor, evidence]) => <tr key={date}><td>{date}</td><td><strong>{event}</strong></td><td>{actor}</td><td><span className="platform-status">{evidence}</span></td></tr>)}</tbody></table></div></section>
  </>;
}

function Operations() {
  const services = [
    ["Web application", "No live probe", "Not connected"],
    ["REST API", "No live probe", "Not connected"],
    ["PostgreSQL", "No live probe", "Not connected"],
    ["Email delivery", "Provider not verified", "Pending"],
    ["Background processing", "No job monitor", "Not connected"],
  ];
  return <>
    <Heading title="Operations" description="A layout for service health, background work, and operational readiness." />
    <div className="platform-section-caption"><span>Operational UI preview</span><span>No health probes are running from this screen</span></div>
    <section className="platform-panel platform-table-panel"><div className="platform-panel-heading"><div><h2>Service dependencies</h2><p>Live status must come from verified operational signals</p></div><button disabled type="button">Refresh status</button></div><div className="platform-table-scroll"><table><thead><tr><th>Service</th><th>Signal</th><th>State</th><th>Last checked</th></tr></thead><tbody>{services.map(([service, signal, state]) => <tr key={service}><td><strong>{service}</strong></td><td>{signal}</td><td><span className="platform-status">{state}</span></td><td>Not available</td></tr>)}</tbody></table></div></section>
    <div className="platform-boundary-cards"><article><strong>Backups</strong><span>Backup and restore evidence needs an operations runbook and rehearsal.</span></article><article><strong>Incidents</strong><span>Response ownership, escalation, and notification policies are to be defined.</span></article><article><strong>Delivery</strong><span>SMTP transport configuration and delivery monitoring remain pending.</span></article></div>
  </>;
}

function Configuration() {
  const items = [
    ["Email transport", "SMTP", "Configuration pending"],
    ["Default locale", "English", "Preview setting"],
    ["Default time zone", "Africa / Lusaka", "Preview setting"],
    ["Session policy", "Server-managed sessions", "Existing backend behavior"],
    ["Feature entitlements", "Not configured", "Commercial decision pending"],
  ];
  return <>
    <Heading title="Platform configuration" description="A controlled settings inventory for service-wide operational defaults." />
    <div className="platform-note"><strong>Configuration actions are disabled</strong><span>Runtime changes require validation, change control, access policy, secret handling, and auditability.</span></div>
    <section className="platform-panel platform-config-list">{items.map(([name, value, status]) => <div key={name}><span><strong>{name}</strong><small>{status}</small></span><span className="platform-config-value">{value}</span><button disabled type="button">Edit</button></div>)}</section>
  </>;
}

const screens: Record<string, () => React.JSX.Element> = {
  overview: PlatformOverview,
  organizations: Organizations,
  subscriptions: Subscriptions,
  support: Support,
  audit: Audit,
  operations: Operations,
  configuration: Configuration,
};

export function PlatformScreen({ section }: { section: string }) {
  const Screen = screens[section];
  if (!Screen || !platformSections.some((item) => item.slug === section)) return null;
  return <Screen />;
}
