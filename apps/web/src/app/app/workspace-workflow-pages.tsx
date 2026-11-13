"use client";

import Link from "next/link";
import { MemberRecordScreen } from "./member-record-screen";

type Field = {
  label: string;
  name: string;
  type?: "text" | "email" | "tel" | "date" | "datetime-local" | "number" | "select" | "textarea" | "file";
  required?: boolean;
  options?: string[];
  help?: string;
  wide?: boolean;
};

type FormDefinition = {
  eyebrow: string;
  title: string;
  intro: string;
  warning: string;
  fields: Field[];
  groups: string[];
};

const forms: Record<string, FormDefinition> = {
  members: {
    eyebrow: "PEOPLE · MEMBER DIRECTORY",
    title: "Add a member",
    intro: "A preview of an authorized membership record form.",
    warning: "This form is a design preview. No personal information is transmitted or saved.",
    groups: ["Personal details", "Contact details", "Membership details"],
    fields: [
      { label: "Given name", name: "givenName", required: true },
      { label: "Family name", name: "familyName", required: true },
      { label: "Date of birth", name: "dateOfBirth", type: "date", help: "Include only if required by the approved membership policy." },
      { label: "Email address", name: "email", type: "email" },
      { label: "Phone number", name: "phone", type: "tel", help: "Include the country code when known." },
      { label: "Congregation", name: "congregation", type: "select", options: ["Choose a congregation", "Central congregation", "North congregation", "East congregation"], required: true },
      { label: "Membership number", name: "membershipNumber", help: "Optional church-specific identifier." },
      { label: "Membership status", name: "membershipStatus", type: "select", options: ["Pending review", "Active"] },
    ],
  },
  requests: {
    eyebrow: "PEOPLE · WORKFLOW",
    title: "Start a membership request",
    intro: "A preview of the information captured for an initial request.",
    warning: "The approved request, identity-matching, and verification rules must be connected before use.",
    groups: ["Applicant details", "Request information"],
    fields: [
      { label: "Given name", name: "givenName", required: true },
      { label: "Family name", name: "familyName", required: true },
      { label: "Preferred contact method", name: "contactMethod", type: "select", options: ["Choose a method", "Email", "Phone"], required: true },
      { label: "Email or phone", name: "contact", required: true },
      { label: "Congregation", name: "congregation", type: "select", options: ["Choose a congregation", "Central congregation", "North congregation", "East congregation"] },
      { label: "Additional context", name: "context", type: "textarea", wide: true, help: "Avoid including sensitive information that is not needed to review this request." },
    ],
  },
  transfers: {
    eyebrow: "PEOPLE · WORKFLOW",
    title: "Initiate a transfer",
    intro: "A preview of the information needed to start a transfer review.",
    warning: "Transfers can disclose information across organizations. Authority, consent, eligible states, and approvals must be validated before this workflow is connected.",
    groups: ["Member and destination", "Transfer context"],
    fields: [
      { label: "Member reference", name: "memberReference", required: true, help: "In the live system, choose only from members within your authorized scope." },
      { label: "Receiving organization", name: "receivingOrganization", type: "select", options: ["Choose an authorized destination"], required: true },
      { label: "Transfer reason", name: "reason", type: "select", options: ["Choose a reason", "Relocation", "Member request", "Other"], required: true },
      { label: "Effective date", name: "effectiveDate", type: "date" },
      { label: "Supporting context", name: "context", type: "textarea", wide: true, help: "Share only the minimum information required by the approved process." },
    ],
  },
  attendance: {
    eyebrow: "ACTIVITIES · ATTENDANCE",
    title: "Record attendance",
    intro: "A preview of a gathering-level attendance record.",
    warning: "No attendance is recorded. Confirm what is counted and who may record or correct attendance before integration.",
    groups: ["Gathering details", "Attendance summary"],
    fields: [
      { label: "Gathering", name: "gathering", type: "select", options: ["Choose a gathering", "Sunday gathering", "Midweek fellowship"], required: true },
      { label: "Date and time", name: "date", type: "datetime-local", required: true },
      { label: "Congregation", name: "congregation", type: "select", options: ["Choose a congregation", "Central congregation"] },
      { label: "Attendance total", name: "total", type: "number", required: true },
      { label: "Visitors", name: "visitors", type: "number" },
      { label: "Notes", name: "notes", type: "textarea", wide: true, help: "Do not enter names or personal details in this summary field." },
    ],
  },
  events: {
    eyebrow: "ACTIVITIES · EVENTS",
    title: "Create an event",
    intro: "A preview of an event creation form.",
    warning: "Publishing, audience visibility, invitations, and notifications are not connected in this preview.",
    groups: ["Event details", "Schedule and location", "Visibility"],
    fields: [
      { label: "Event title", name: "title", required: true },
      { label: "Event type", name: "type", type: "select", options: ["Choose an event type", "Worship", "Fellowship", "Outreach", "Other"] },
      { label: "Starts", name: "startsAt", type: "datetime-local", required: true },
      { label: "Ends", name: "endsAt", type: "datetime-local" },
      { label: "Location", name: "location" },
      { label: "Audience", name: "audience", type: "select", options: ["Draft - not visible", "Organization audience"] },
      { label: "Description", name: "description", type: "textarea", wide: true },
    ],
  },
  ministries: {
    eyebrow: "ACTIVITIES · MINISTRIES",
    title: "Add a ministry",
    intro: "A preview of a ministry directory entry.",
    warning: "Leader assignment and participant visibility require an approved role scope.",
    groups: ["Ministry details", "Leadership"],
    fields: [
      { label: "Ministry name", name: "name", required: true },
      { label: "Status", name: "status", type: "select", options: ["Planning", "Active", "Paused"] },
      { label: "Purpose", name: "purpose", type: "textarea", wide: true },
      { label: "Leader", name: "leader", type: "select", options: ["Choose an authorized account"] },
      { label: "Contact information", name: "contact", help: "Only share contact details appropriate to the ministry's scope." },
    ],
  },
  communications: {
    eyebrow: "COMMUNICATION · ANNOUNCEMENTS",
    title: "Create an announcement",
    intro: "A preview of the announcement authoring experience.",
    warning: "Audience resolution, publication, scheduling, and message delivery are disabled.",
    groups: ["Message", "Audience and publication"],
    fields: [
      { label: "Announcement title", name: "title", required: true },
      { label: "Message", name: "message", type: "textarea", wide: true, required: true },
      { label: "Audience", name: "audience", type: "select", options: ["Choose an authorized audience"], required: true },
      { label: "Channel", name: "channel", type: "select", options: ["In-app announcement", "Email - subject to provider setup"] },
      { label: "Publication", name: "publication", type: "select", options: ["Save as draft", "Schedule - not configured"] },
      { label: "Publish date", name: "publishAt", type: "datetime-local" },
    ],
  },
  "organization-setup": {
    eyebrow: "ADMINISTRATION · ORGANIZATION",
    title: "Start organization setup",
    intro: "A preview of organization onboarding and verification information.",
    warning: "Submitting details must not activate an organization or grant administrator privileges. Verification policy remains to be approved.",
    groups: ["Organization details", "Primary contact", "Proposed structure"],
    fields: [
      { label: "Organization name", name: "name", required: true },
      { label: "Organization type", name: "type", type: "select", options: ["Choose a type", "Independent church", "Multi-branch church", "Denomination", "Other approved unit"], required: true },
      { label: "Country", name: "country", type: "select", options: ["Zambia"] },
      { label: "Time zone", name: "timezone", type: "select", options: ["Africa / Lusaka"] },
      { label: "Representative name", name: "representative", required: true },
      { label: "Representative email", name: "email", type: "email", required: true },
      { label: "Proposed relationship", name: "relationship", type: "select", options: ["Independent", "Branch of an existing organization", "Associated with a denomination", "To be determined"] },
      { label: "Additional information", name: "notes", type: "textarea", wide: true },
    ],
  },
  assignments: {
    eyebrow: "ADMINISTRATION · ACCESS",
    title: "Prepare an assignment",
    intro: "A preview of an organization-scoped role assignment form.",
    warning: "Creating or changing assignments is unavailable until the role matrix, delegation, MFA, and audit policies are finalized.",
    groups: ["Account and scope", "Role and access"],
    fields: [
      { label: "Account email", name: "email", type: "email", required: true },
      { label: "Organization", name: "organization", type: "select", options: ["Current organization"] },
      { label: "Role", name: "role", type: "select", options: ["Choose an approved role", "Organization administrator", "Pastor / church leader", "Membership secretary", "Communications officer", "Read-only auditor"], required: true },
      { label: "Assignment begins", name: "startsAt", type: "date" },
      { label: "Assignment ends", name: "endsAt", type: "date", help: "Use only if time-limited assignments are approved." },
      { label: "Reason for access", name: "reason", type: "textarea", wide: true, required: true },
    ],
  },
  subscription: {
    eyebrow: "ORGANIZATION · SUBSCRIPTION",
    title: "Submit payment evidence",
    intro: "A preview of the manual payment submission workflow.",
    warning: "Plans, prices, accepted evidence, and payment-verification policy are not finalized. Files cannot be uploaded from this preview.",
    groups: ["Payment details", "Evidence"],
    fields: [
      { label: "Covered organization", name: "organization", type: "select", options: ["Current organization"] },
      { label: "Plan", name: "plan", type: "select", options: ["Available plans pending decision"] },
      { label: "Amount paid", name: "amount", type: "number", help: "Currency and amounts require commercial approval." },
      { label: "Payment date", name: "paidAt", type: "date" },
      { label: "Payment reference", name: "reference" },
      { label: "Payment method", name: "method", type: "select", options: ["Choose a method"] },
      { label: "Payment evidence", name: "evidence", type: "file", wide: true, help: "File upload and private storage are unavailable in this preview." },
      { label: "Additional note", name: "note", type: "textarea", wide: true },
    ],
  },
  reports: {
    eyebrow: "INSIGHTS · REPORTS",
    title: "Prepare a report",
    intro: "A preview of a scoped report request.",
    warning: "Report metrics, data scope, freshness, and export authorization must be approved before live results can be generated.",
    groups: ["Report definition", "Scope and period"],
    fields: [
      { label: "Report", name: "report", type: "select", options: ["Choose a report", "Membership overview", "Attendance summary", "Event participation"], required: true },
      { label: "Organization scope", name: "scope", type: "select", options: ["Current authorized organization"] },
      { label: "From date", name: "from", type: "date" },
      { label: "To date", name: "to", type: "date" },
      { label: "Output", name: "output", type: "select", options: ["On-screen preview", "Export file - not connected"] },
    ],
  },
  exports: {
    eyebrow: "ADMINISTRATION · DATA EXPORTS",
    title: "Request an export",
    intro: "A preview of a controlled data-export request.",
    warning: "Downloads can contain personal information. Export permissions, audit requirements, storage, and expiry must be implemented first.",
    groups: ["Export definition", "Purpose and handling"],
    fields: [
      { label: "Dataset", name: "dataset", type: "select", options: ["Choose an authorized dataset", "Membership summary", "Attendance summary", "Events"], required: true },
      { label: "Format", name: "format", type: "select", options: ["Choose a format", "CSV", "PDF"] },
      { label: "Purpose", name: "purpose", type: "textarea", wide: true, required: true, help: "Live policy should require a justified purpose and least data necessary." },
      { label: "Date range start", name: "from", type: "date" },
      { label: "Date range end", name: "to", type: "date" },
    ],
  },
};

const details: Record<string, { title: string; subtitle: string; status: string; entries: [string, string][]; history: [string, string, string][] }> = {
  members: {
    title: "Sample member 01",
    subtitle: "Member reference MEM-1048 · synthetic example",
    status: "Active preview",
    entries: [["Membership ID", "MEM-1048"], ["Congregation", "Central congregation"], ["Membership status", "Active"], ["Joined", "12 October 2026"], ["Contact", "Not connected in preview"]],
    history: [["12 Oct 2026", "Membership recorded", "Sample event - no audit record exists"], ["08 Oct 2026", "Request reviewed", "Illustrative history only"]],
  },
  requests: {
    title: "Sample applicant 01",
    subtitle: "Membership request REQ-2084 · synthetic example",
    status: "Pending review",
    entries: [["Request reference", "REQ-2084"], ["Requested congregation", "Central congregation"], ["Submitted", "08 November 2026"], ["Current stage", "Pending review"], ["Identity verification", "Not connected"]],
    history: [["08 Nov 2026", "Request received", "Illustrative workflow event"], ["Next step", "Authorized review", "Real actions require server approval"]],
  },
  transfers: {
    title: "Sample member 11",
    subtitle: "Transfer TR-0248 · synthetic example",
    status: "Receiving review",
    entries: [["Transfer reference", "TR-0248"], ["From", "Central congregation"], ["To", "West congregation"], ["Current stage", "Receiving review"], ["Supporting information", "Not shown in preview"]],
    history: [["06 Nov 2026", "Transfer initiated", "Illustrative workflow event"], ["Next step", "Receiving organization review", "Role and workflow validation required"]],
  },
  events: {
    title: "Community gathering",
    subtitle: "Event preview · synthetic example",
    status: "Published preview",
    entries: [["Date", "Sunday, 15 November 2026"], ["Time", "09:00"], ["Location", "Main hall"], ["Category", "Worship"], ["Audience", "Sample organization"]],
    history: [["08 Nov 2026", "Event created", "Illustrative event history"], ["08 Nov 2026", "Publication previewed", "No message was sent"]],
  },
  ministries: {
    title: "Worship team",
    subtitle: "Ministry directory · synthetic example",
    status: "Active preview",
    entries: [["Purpose", "Music and service coordination"], ["Sample participants", "18"], ["Leader", "Not connected"], ["Organization", "Sample Church"]],
    history: [["01 Nov 2026", "Directory entry updated", "Illustrative history"]],
  },
  communications: {
    title: "Community gathering this Sunday",
    subtitle: "Announcement AN-019 · synthetic example",
    status: "Draft",
    entries: [["Audience", "Sample audience - not resolved"], ["Channel", "In-app preview"], ["Publication", "Draft"], ["Last updated", "08 November 2026"], ["Delivery", "Not sent"]],
    history: [["08 Nov 2026", "Draft created", "Illustrative announcement history"]],
  },
  duplicates: {
    title: "Potential match review",
    subtitle: "Duplicate candidate DUP-0042 · synthetic example",
    status: "Human review required",
    entries: [["Candidate A", "Sample member 02 · MEM-1047"], ["Candidate B", "Sample member 08 · MEM-1031"], ["Possible matching signal", "Similar name (illustrative)"], ["Automatic merge", "Never performed"]],
    history: [["07 Nov 2026", "Candidate flagged", "Illustrative matching signal"], ["Next step", "Authorized human review", "No merge action is available"]],
  },
  reports: {
    title: "Membership overview",
    subtitle: "Report definition preview · not generated",
    status: "Preview only",
    entries: [["Scope", "Requires authorized organization scope"], ["Calculation", "Definition pending approval"], ["Date range", "Not selected"], ["Export", "Disabled until permission and audit controls are ready"]],
    history: [["Report availability", "Not connected", "No records or files were generated"]],
  },
  attendance: {
    title: "Sunday gathering",
    subtitle: "Attendance record preview · synthetic example",
    status: "Preview only",
    entries: [["Date", "08 November 2026"], ["Gathering", "Sunday gathering"], ["Congregation", "Central congregation"], ["Attendance total", "432 (illustrative)"], ["Corrections", "No correction history connected"]],
    history: [["08 Nov 2026", "Summary entered", "Synthetic preview event"]],
  },
  subscription: {
    title: "Subscription SUB-0881",
    subtitle: "Subscription detail · synthetic example",
    status: "Preview only",
    entries: [["Payer", "Sample organization"], ["Covered organization", "Sample Church"], ["Plan", "Pending commercial decision"], ["Payment status", "Not connected"], ["Entitlements", "Not evaluated"]],
    history: [["Subscription state", "Not connected", "No live billing data is shown"]],
  },
  exports: {
    title: "Export request EXP-0008",
    subtitle: "Download request · synthetic example",
    status: "Preview only",
    entries: [["Requested by", "Sample account"], ["Dataset", "Membership summary"], ["Purpose", "Illustrative request"], ["File status", "No file created"], ["Availability", "No download is available"]],
    history: [["Export request", "Preview only", "No sensitive file was generated"]],
  },
};

const formGroups: Record<string, number[]> = {
  members: [0, 3, 5],
  requests: [0, 4],
  transfers: [0, 2],
  attendance: [0, 2],
  events: [0, 2, 5],
  ministries: [0, 2],
  communications: [0, 2],
  "organization-setup": [0, 4, 6],
  assignments: [0, 2],
  subscription: [0, 2],
  reports: [0, 2],
  exports: [0, 1],
};

function PreviewBadge({ children }: { children: string }) {
  const className = children.toLowerCase().replaceAll(" ", "-");
  return <span className={`workspace-status workspace-status-${className}`}>{children}</span>;
}

function TextField({ field }: { field: Field }) {
  const id = `preview-${field.name}`;
  if (field.type === "select") {
    return (
      <label className={field.wide ? "workflow-field workflow-field-wide" : "workflow-field"} htmlFor={id}>
        <span>{field.label}{field.required ? <b aria-hidden="true"> *</b> : null}</span>
        <select defaultValue="" disabled={field.options?.length === 1} id={id} required={field.required}>
          <option value="" disabled>{field.options?.[0] ?? "Choose an option"}</option>
          {field.options?.slice(1).map((option) => <option key={option}>{option}</option>)}
        </select>
        {field.help ? <small>{field.help}</small> : null}
      </label>
    );
  }

  if (field.type === "textarea") {
    return (
      <label className={field.wide ? "workflow-field workflow-field-wide" : "workflow-field"} htmlFor={id}>
        <span>{field.label}{field.required ? <b aria-hidden="true"> *</b> : null}</span>
        <textarea id={id} maxLength={1000} placeholder="Enter a sample value for the preview" required={field.required} rows={4} />
        {field.help ? <small>{field.help}</small> : null}
      </label>
    );
  }

  if (field.type === "file") {
    return (
      <label className={field.wide ? "workflow-field workflow-field-wide" : "workflow-field"} htmlFor={id}>
        <span>{field.label}</span>
        <input disabled id={id} type="file" />
        {field.help ? <small>{field.help}</small> : null}
      </label>
    );
  }

  return (
    <label className={field.wide ? "workflow-field workflow-field-wide" : "workflow-field"} htmlFor={id}>
      <span>{field.label}{field.required ? <b aria-hidden="true"> *</b> : null}</span>
      <input id={id} maxLength={field.type === "number" ? undefined : 160} min={field.type === "number" ? 0 : undefined} placeholder={field.type === "date" || field.type === "datetime-local" ? undefined : "Enter a sample value"} required={field.required} type={field.type ?? "text"} />
      {field.help ? <small>{field.help}</small> : null}
    </label>
  );
}

export function WorkspaceFormScreen({ section }: { section: string }) {
  const definition = forms[section];
  if (!definition) return null;

  const groupStarts = formGroups[section] ?? [0];
  const groupedFields = groupStarts.map((start, index) => ({
    title: definition.groups[index],
    fields: definition.fields.slice(start, groupStarts[index + 1] ?? definition.fields.length),
  }));

  return (
    <>
      <div className="workflow-backlink"><Link href={`/app/${section}`}>← Back to {definition.eyebrow.split(" · ").at(-1)?.toLowerCase()}</Link><span>Form preview · not saved</span></div>
      <div className="workspace-page-heading">
        <div><p className="workspace-eyebrow">{definition.eyebrow}</p><h1>{definition.title}</h1><p className="workspace-page-description">{definition.intro}</p></div>
        <span className="workflow-preview-badge">Presentation preview</span>
      </div>
      <div className="workflow-warning"><strong>Not connected</strong><span>{definition.warning}</span></div>
      <form className="workspace-panel workflow-form" onSubmit={(event) => event.preventDefault()}>
        {groupedFields.map(({ title, fields }) => (
          <fieldset className="workflow-fieldset" key={title}>
            <legend>{title}</legend>
            <div className="workflow-fields-grid">{fields.map((field) => <TextField field={field} key={field.name} />)}</div>
          </fieldset>
        ))}
        <div className="workflow-form-footer"><Link className="workflow-cancel-link" href={`/app/${section}`}>Cancel</Link><button className="workspace-primary-button" disabled title="Connect an approved backend workflow before saving" type="submit">Save unavailable in preview</button></div>
      </form>
      <p className="workflow-footnote">Entered values stay in this browser view only. Nothing is sent to a service or stored.</p>
    </>
  );
}

function RequestReviewPanel() {
  return (
    <section className="workspace-panel workflow-specific-panel">
      <div className="workspace-panel-heading"><div><h2>Review checklist</h2><p>Identity verification is distinct from membership approval.</p></div><PreviewBadge>Preview</PreviewBadge></div>
      <div className="workflow-checklist"><div><span>1</span><strong>Confirm the request is within your assigned scope</strong><small>Server authorization is not connected.</small></div><div><span>2</span><strong>Review only the information needed for this decision</strong><small>Field-level access has not been evaluated.</small></div><div><span>3</span><strong>Check identity verification and possible matches</strong><small><Link href="/app/duplicates/DUP-0042">Open duplicate review preview →</Link></small></div></div>
      <div className="workflow-disabled-actions"><button disabled type="button">Request information</button><button disabled type="button">Reject request</button><button className="workspace-primary-button" disabled type="button">Approve request</button></div>
    </section>
  );
}

function TransferReviewPanel() {
  const stages: [string, boolean][] = [["Initiated", true], ["Source review", true], ["Receiving review", false], ["Complete", false]];
  return (
    <section className="workspace-panel workflow-specific-panel">
      <div className="workspace-panel-heading"><div><h2>Transfer progress</h2><p>Illustrative state only · no cross-tenant information is connected.</p></div><PreviewBadge>Receiving review</PreviewBadge></div>
      <ol className="workflow-stage-list">{stages.map(([label, complete], index) => <li className={complete ? "workflow-stage-complete" : ""} key={String(label)}><span>{complete ? "✓" : index + 1}</span><strong>{label}</strong></li>)}</ol>
      <div className="workflow-disclosure-note"><strong>Minimum disclosure</strong><span>Only details needed by the receiving reviewer should be shared. A parent relationship or shared subscription does not provide general access.</span></div>
      <div className="workflow-disabled-actions"><button disabled type="button">Request clarification</button><button disabled type="button">Reject transfer</button><button className="workspace-primary-button" disabled type="button">Accept transfer</button></div>
    </section>
  );
}

function DuplicateReviewPanel() {
  return (
    <section className="workspace-panel workflow-specific-panel">
      <div className="workspace-panel-heading"><div><h2>Candidate comparison</h2><p>Similarities are signals for review, not proof of identity.</p></div><PreviewBadge>Human review</PreviewBadge></div>
      <div className="workflow-candidate-grid"><article><small>CANDIDATE A</small><strong>Sample member 02</strong><span>Reference MEM-1047</span><span>Central congregation</span></article><article><small>CANDIDATE B</small><strong>Sample member 08</strong><span>Reference MEM-1031</span><span>North congregation</span></article></div>
      <div className="workflow-disclosure-note"><strong>No automatic merge</strong><span>Compare only authorized fields. Any future resolution must preserve history and provide audited, concurrency-safe outcomes.</span></div>
      <div className="workflow-disabled-actions"><button disabled type="button">Not a duplicate</button><button className="workspace-primary-button" disabled type="button">Resolve review</button></div>
    </section>
  );
}

function AnnouncementPreviewPanel() {
  return (
    <section className="workspace-panel workflow-specific-panel">
      <div className="workspace-panel-heading"><div><h2>Publication preview</h2><p>Content and recipient status are synthetic.</p></div><PreviewBadge>Draft</PreviewBadge></div>
      <div className="workflow-announcement-preview"><span>ANNOUNCEMENT · SAMPLE AUDIENCE</span><strong>Community gathering this Sunday</strong><p>Join us for the community gathering this Sunday. This preview message will not be delivered.</p><small>Audience: Not resolved · Delivery: Not sent</small></div>
      <div className="workflow-disclosure-note"><strong>Before publishing</strong><span>Confirm authorized audience, channel, content, and schedule. Publication must not be presented as proof of delivery or reading.</span></div>
      <button className="workspace-primary-button" disabled type="button">Publish unavailable</button>
    </section>
  );
}

function ExportDetailPanel() {
  return (
    <section className="workspace-panel workflow-specific-panel">
      <div className="workspace-panel-heading"><div><h2>Secure download</h2><p>Export availability and file state</p></div><PreviewBadge>Unavailable</PreviewBadge></div>
      <div className="workflow-export-state"><span aria-hidden="true">▤</span><div><strong>No file was generated</strong><p>This is a sample export request. There is no file to download.</p></div></div>
      <div className="workflow-disclosure-note"><strong>Required controls</strong><span>Authorize every export, audit its purpose, protect the file, and expire access after the approved period.</span></div>
      <button className="workspace-primary-button" disabled type="button">Download unavailable</button>
    </section>
  );
}

function WorkflowSpecificPanel({ section }: { section: string }) {
  if (section === "requests") return <RequestReviewPanel />;
  if (section === "transfers") return <TransferReviewPanel />;
  if (section === "duplicates") return <DuplicateReviewPanel />;
  if (section === "communications") return <AnnouncementPreviewPanel />;
  if (section === "exports") return <ExportDetailPanel />;
  return null;
}

export function WorkspaceRecordScreen({
  section,
  recordId,
}: {
  section: string;
  recordId: string;
}) {
  if (section === "members") {
    return <MemberRecordScreen memberId={recordId} />;
  }

  const detail = details[section];
  if (!detail) return null;

  return (
    <>
      <div className="workflow-backlink"><Link href={`/app/${section}`}>← Back to {section.replaceAll("-", " ")}</Link><span>Record preview · synthetic</span></div>
      <div className="workspace-page-heading">
        <div><p className="workspace-eyebrow">{section.replaceAll("-", " ").toUpperCase()} · DETAIL</p><h1>{detail.title}</h1><p className="workspace-page-description">{detail.subtitle} · Ref: {recordId}</p></div>
        <span className="workspace-status workspace-status-preview">{detail.status}</span>
      </div>
      <div className="workflow-warning"><strong>Sample record</strong><span>This detail view uses synthetic content and is not connected to a live record or authorization check.</span></div>
      <WorkflowSpecificPanel section={section} />
      <div className="workflow-detail-grid">
        <section className="workspace-panel workflow-detail-panel">
          <div className="workspace-panel-heading"><div><h2>Overview</h2><p>Illustrative fields only</p></div><button className="workspace-select-button" disabled type="button">Edit unavailable</button></div>
          <dl className="workspace-settings-list">{detail.entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
        <section aria-labelledby="workflow-history-title" className="workspace-panel workflow-history-panel">
          <div className="workspace-panel-heading"><div><h2 id="workflow-history-title">History</h2><p>Sample timeline · not an audit log</p></div></div>
          <ol className="workflow-timeline">{detail.history.map(([date, title, description], index) => <li key={`${date}-${title}`}><span aria-hidden="true" className="workflow-timeline-marker">{index + 1}</span><div><small>{date}</small><strong>{title}</strong><p>{description}</p></div></li>)}</ol>
        </section>
      </div>
      <div className="workflow-action-preview"><div><strong>Available actions</strong><span>Actual actions depend on server authorization and workflow state.</span></div><div><button className="workspace-select-button" disabled type="button">Request change</button><button className="workspace-primary-button" disabled type="button">Action unavailable</button></div></div>
    </>
  );
}
