"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

const memberRows = [
  { id: "MEM-1048", name: "Sample member 01", initials: "01", group: "Central", status: "Active", date: "12 Oct 2026" },
  { id: "MEM-1047", name: "Sample member 02", initials: "02", group: "North congregation", status: "Active", date: "10 Oct 2026" },
  { id: "MEM-1046", name: "Sample member 03", initials: "03", group: "Central", status: "Pending verification", date: "08 Oct 2026" },
  { id: "MEM-1045", name: "Sample member 04", initials: "04", group: "East congregation", status: "Active", date: "06 Oct 2026" },
  { id: "MEM-1044", name: "Sample member 05", initials: "05", group: "Central", status: "Transfer pending", date: "03 Oct 2026" },
];

const eventCards = [
  { date: "15", month: "NOV", day: "Sunday", time: "09:00", title: "Community gathering", place: "Main hall", category: "Worship" },
  { date: "18", month: "NOV", day: "Wednesday", time: "17:30", title: "Midweek fellowship", place: "Community room", category: "Fellowship" },
  { date: "21", month: "NOV", day: "Saturday", time: "10:00", title: "Community outreach", place: "Central district", category: "Outreach" },
];

function PageHeading({
  eyebrow,
  title,
  description,
  action,
  actionHref,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: string;
  actionHref?: string;
}) {
  return (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="workspace-page-description">{description}</p>
      </div>
      {action && actionHref ? (
        <Link className="workspace-primary-button" href={actionHref}>
          <span aria-hidden="true">+</span>
          {action}
        </Link>
      ) : action ? (
        <button
          className="workspace-primary-button"
          disabled
          title="Available after backend integration"
          type="button"
        >
          <span aria-hidden="true">+</span>
          {action}
        </button>
      ) : null}
    </div>
  );
}

function MetricCard({
  label,
  value,
  note,
  tone = "blue",
}: {
  label: string;
  value: string;
  note: string;
  tone?: "blue" | "green" | "amber" | "violet";
}) {
  return (
    <article className={`workspace-metric-card workspace-metric-${tone}`}>
      <div className="workspace-metric-top">
        <span>{label}</span>
        <span aria-hidden="true" className="workspace-metric-dot" />
      </div>
      <strong>{value}</strong>
      <span className="workspace-metric-note">{note}</span>
    </article>
  );
}

function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="workspace-search">
      <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
        <circle cx="8.8" cy="8.8" r="5.8" stroke="currentColor" strokeWidth="1.6" />
        <path d="m13.2 13.2 4 4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
      </svg>
      <span className="visually-hidden">{label}</span>
      <input
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        type="search"
        value={value}
      />
      <kbd>⌘ K</kbd>
    </label>
  );
}

function StatusBadge({ children }: { children: string }) {
  const className = children.toLowerCase().replaceAll(" ", "-");
  return <span className={`workspace-status workspace-status-${className}`}>{children}</span>;
}

function DashboardScreen() {
  return (
    <>
      <PageHeading
        eyebrow="WEDNESDAY, NOVEMBER 11, 2026"
        title="Good morning"
        description="Here is a snapshot of what is happening in your workspace."
      />
      <div className="workspace-section-caption">
        <span>Illustrative overview</span>
        <span>Sample values · not live records</span>
      </div>
      <section aria-label="Illustrative church summary" className="workspace-metrics-grid">
        <MetricCard label="Total members" value="1,284" note="Illustrative count" />
        <MetricCard label="Pending requests" value="12" note="Illustrative queue" tone="amber" />
        <MetricCard label="This week's attendance" value="846" note="Illustrative total" tone="green" />
        <MetricCard label="Upcoming events" value="6" note="Illustrative schedule" tone="violet" />
      </section>

      <div className="workspace-dashboard-grid">
        <section aria-labelledby="attendance-trend-title" className="workspace-panel workspace-chart-panel">
          <div className="workspace-panel-heading">
            <div>
              <h2 id="attendance-trend-title">Attendance overview</h2>
              <p>Illustrative weekly totals</p>
            </div>
            <button className="workspace-select-button" type="button" disabled>
              Last 8 weeks <span aria-hidden="true">⌄</span>
            </button>
          </div>
          <div aria-label="Illustrative attendance chart" className="workspace-chart">
            <div className="workspace-chart-y-labels">
              <span>1,000</span><span>750</span><span>500</span><span>250</span><span>0</span>
            </div>
            <div className="workspace-chart-plot">
              <div className="workspace-chart-gridlines"><i /><i /><i /><i /><i /></div>
              <div className="workspace-chart-bars">
                {[54, 68, 61, 76, 64, 86, 73, 92].map((height, index) => (
                  <div className="workspace-chart-column" key={index}>
                    <span style={{ height: `${height}%` }} />
                    <small>{["Sep 20", "Sep 27", "Oct 04", "Oct 11", "Oct 18", "Oct 25", "Nov 01", "Nov 08"][index]}</small>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="attention-title" className="workspace-panel workspace-attention-panel">
          <div className="workspace-panel-heading">
            <div>
              <h2 id="attention-title">Needs attention</h2>
              <p>Illustrative follow-ups</p>
            </div>
            <span className="workspace-panel-count">3</span>
          </div>
          <ul className="workspace-attention-list">
            <li><span className="workspace-attention-icon amber">!</span><span><strong>Membership requests</strong><small>4 awaiting review</small></span><span aria-hidden="true">→</span></li>
            <li><span className="workspace-attention-icon blue">↗</span><span><strong>Transfer requests</strong><small>2 require a decision</small></span><span aria-hidden="true">→</span></li>
            <li><span className="workspace-attention-icon violet">◇</span><span><strong>Draft announcement</strong><small>1 draft not yet published</small></span><span aria-hidden="true">→</span></li>
          </ul>
          <p className="workspace-preview-footnote">These examples do not represent real tasks.</p>
        </section>

        <section aria-labelledby="upcoming-title" className="workspace-panel workspace-upcoming-panel">
          <div className="workspace-panel-heading">
            <div><h2 id="upcoming-title">Coming up</h2><p>Illustrative calendar</p></div>
            <Link href="/app/events">View calendar <span aria-hidden="true">→</span></Link>
          </div>
          <div className="workspace-upcoming-event">
            <span className="workspace-event-date"><strong>15</strong><small>NOV</small></span>
            <span><strong>Community gathering</strong><small>Sunday · 09:00 · Main hall</small></span>
            <span className="workspace-event-tag">Worship</span>
          </div>
          <div className="workspace-upcoming-event">
            <span className="workspace-event-date"><strong>18</strong><small>NOV</small></span>
            <span><strong>Midweek fellowship</strong><small>Wednesday · 17:30 · Community room</small></span>
            <span className="workspace-event-tag">Community</span>
          </div>
        </section>

        <section aria-labelledby="quick-actions-title" className="workspace-panel workspace-quick-panel">
          <div className="workspace-panel-heading"><div><h2 id="quick-actions-title">Quick actions</h2><p>Preview of common tasks</p></div></div>
          <div className="workspace-quick-actions">
            {[
              ["＋", "Add a member", "members"],
              ["▦", "Create an event", "events"],
              ["↗", "Record attendance", "attendance"],
              ["✉", "Write an announcement", "communications"],
            ].map(([icon, label, slug]) => (
              <Link href={`/app/${slug}`} key={label}>
                <span aria-hidden="true">{icon}</span>{label}<span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function MembersScreen() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All members");
  const filteredMembers = useMemo(
    () =>
      memberRows.filter((member) => {
        const matchesQuery = `${member.name} ${member.id} ${member.group}`
          .toLowerCase()
          .includes(query.toLowerCase());
        const matchesStatus = filter === "All members" || member.status === filter;
        return matchesQuery && matchesStatus;
      }),
    [filter, query],
  );

  return (
    <>
      <PageHeading eyebrow="PEOPLE" title="Members" description="Search and review membership records within this organization." action="Add member" actionHref="/app/members/new" />
      <div className="workspace-section-caption"><span>Illustrative records</span><span>Synthetic preview content · no member data is connected</span></div>
      <section aria-label="Member records preview" className="workspace-panel workspace-list-panel">
        <div className="workspace-list-toolbar">
          <SearchBox label="Search sample members" onChange={setQuery} value={query} />
          <div aria-label="Filter members" className="workspace-filter-group">
            {["All members", "Active", "Pending verification", "Transfer pending"].map((item) => (
              <button aria-pressed={filter === item} key={item} onClick={() => setFilter(item)} type="button">{item}</button>
            ))}
          </div>
        </div>
        <div className="workspace-table-scroll">
          <table className="workspace-table">
            <thead><tr><th>Member</th><th>Membership ID</th><th>Congregation</th><th>Status</th><th>Added</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {filteredMembers.map((member) => (
                <tr key={member.id}>
                  <td><Link className="workspace-person-cell workspace-record-link" href={`/app/members/${member.id}`}><span className="workspace-person-avatar">{member.initials}</span><strong>{member.name}</strong></Link></td>
                  <td className="workspace-muted-cell">{member.id}</td>
                  <td>{member.group}</td>
                  <td><StatusBadge>{member.status}</StatusBadge></td>
                  <td className="workspace-muted-cell">{member.date}</td>
                  <td><button aria-label={`More options for ${member.name}`} className="workspace-row-more" disabled type="button">···</button></td>
                </tr>
              ))}
              {filteredMembers.length === 0 ? <tr><td className="workspace-no-results" colSpan={6}>No sample records match this search.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <div className="workspace-table-footer"><span>Showing {filteredMembers.length} of {memberRows.length} illustrative records</span><div><button disabled type="button">← Previous</button><button disabled type="button">Next →</button></div></div>
      </section>
    </>
  );
}

function RequestsScreen() {
  const requests = [
    ["REQ-2084", "Sample applicant 01", "Central", "08 Nov 2026", "Pending review"],
    ["REQ-2083", "Sample applicant 02", "North congregation", "07 Nov 2026", "Pending review"],
    ["REQ-2082", "Sample applicant 03", "Central", "06 Nov 2026", "Information needed"],
    ["REQ-2081", "Sample applicant 04", "East congregation", "04 Nov 2026", "Pending review"],
  ];
  return (
    <>
      <PageHeading eyebrow="PEOPLE · WORKFLOW" title="Membership requests" description="A clear queue for membership requests and their next steps." action="Start request" actionHref="/app/requests/new" />
      <div className="workspace-section-caption"><span>Illustrative workflow</span><span>Actions require approved roles and backend workflow validation</span></div>
      <div className="workspace-workflow-summary"><MetricCard label="Awaiting review" value="4" note="Illustrative queue" tone="amber" /><MetricCard label="Information needed" value="2" note="Illustrative status" /><MetricCard label="Reviewed this month" value="18" note="Illustrative total" tone="green" /></div>
      <section aria-label="Membership request examples" className="workspace-panel workspace-list-panel">
        <div className="workspace-list-toolbar"><div><h2>Recent requests</h2><p>Sample records for interface preview</p></div><button className="workspace-select-button" disabled type="button">All statuses <span aria-hidden="true">⌄</span></button></div>
        <div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Request</th><th>Applicant</th><th>Congregation</th><th>Submitted</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead><tbody>
          {requests.map(([id, name, group, date, status]) => <tr key={id}><td className="workspace-muted-cell"><Link className="workspace-record-link" href={`/app/requests/${id}`}>{id}</Link></td><td><Link className="workspace-record-link" href={`/app/requests/${id}`}><strong>{name}</strong></Link></td><td>{group}</td><td className="workspace-muted-cell">{date}</td><td><StatusBadge>{status}</StatusBadge></td><td><button aria-label={`Actions for ${id}`} className="workspace-row-more" disabled type="button">···</button></td></tr>)}
        </tbody></table></div>
      </section>
    </>
  );
}

function TransfersScreen() {
  const transfers = [
    ["TR-0248", "Sample member 11", "Central", "West congregation", "Receiving review"],
    ["TR-0247", "Sample member 12", "North congregation", "Central", "Source review"],
    ["TR-0246", "Sample member 13", "East congregation", "Central", "Completed"],
  ];
  return (
    <>
      <PageHeading eyebrow="PEOPLE · WORKFLOW" title="Membership transfers" description="Track transfer progress while keeping each decision and organization boundary clear." action="Initiate transfer" actionHref="/app/transfers/new" />
      <div className="workspace-section-caption"><span>Illustrative transfer queue</span><span>Cross-organization actions require explicit authorization</span></div>
      <div className="workspace-workflow-summary"><MetricCard label="All transfers" value="8" note="Illustrative total" /><MetricCard label="Awaiting your review" value="3" note="Illustrative queue" tone="amber" /><MetricCard label="Completed this month" value="5" note="Illustrative total" tone="green" /></div>
      <section className="workspace-panel workspace-list-panel"><div className="workspace-list-toolbar"><div><h2>Recent transfers</h2><p>Fictional examples · no workflow decisions are saved</p></div><button className="workspace-select-button" disabled type="button">All transfers <span aria-hidden="true">⌄</span></button></div>
        <div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Reference</th><th>Member</th><th>From</th><th>To</th><th>Stage</th></tr></thead><tbody>        {transfers.map(([id, name, from, to, stage]) => <tr key={id}><td className="workspace-muted-cell"><Link className="workspace-record-link" href={`/app/transfers/${id}`}>{id}</Link></td><td><Link className="workspace-record-link" href={`/app/transfers/${id}`}><strong>{name}</strong></Link></td><td>{from}</td><td>{to}</td><td><StatusBadge>{stage}</StatusBadge></td></tr>)}</tbody></table></div>
      </section>
      <div className="workspace-inline-notice"><strong>Workflow note</strong><span>Transfer requirements, approvals, and cross-tenant access rules must be confirmed before these controls are connected.</span></div>
    </>
  );
}

function AttendanceScreen() {
  return (
    <>
      <PageHeading eyebrow="ACTIVITIES" title="Attendance" description="Explore attendance summaries and gathering-level records." action="Record attendance" actionHref="/app/attendance/new" />
      <div className="workspace-section-caption"><span>Illustrative attendance data</span><span>Sample figures only · no attendance records are connected</span></div>
      <section className="workspace-metrics-grid workspace-metrics-three"><MetricCard label="This month" value="3,462" note="Illustrative attendance total" /><MetricCard label="Average gathering" value="432" note="Illustrative average" tone="green" /><MetricCard label="Gatherings recorded" value="8" note="Illustrative count" tone="violet" /></section>
      <section className="workspace-panel workspace-chart-panel workspace-attendance-chart"><div className="workspace-panel-heading"><div><h2>Gathering attendance</h2><p>Illustrative totals across sample dates</p></div><button className="workspace-select-button" disabled type="button">This month <span aria-hidden="true">⌄</span></button></div>
        <div className="workspace-attendance-bars">{[["Nov 01", 71], ["Nov 08", 92], ["Nov 15", 63], ["Nov 22", 79], ["Nov 29", 55]].map(([label, height]) => <div className="workspace-attendance-bar" key={label}><span>{height}%</span><i style={{ height: `${height}%` }} /><small>{label}</small></div>)}</div>
      </section>
      <div className="workspace-inline-notice"><strong>Before implementation</strong><span>Confirm attendance scope, correction history, and who may record or update attendance.</span></div>
    </>
  );
}

function EventsScreen() {
  const [view, setView] = useState<"list" | "calendar">("list");
  const eventDays: Record<number, string> = {
    15: "Community gathering",
    18: "Midweek fellowship",
    21: "Community outreach",
  };
  return (
    <>
      <PageHeading eyebrow="ACTIVITIES" title="Events" description="Plan gatherings with clear dates, locations, and publication states." action="Create event" actionHref="/app/events/new" />
      <div className="workspace-section-caption"><span>Illustrative event schedule</span><span>All displayed events are sample content</span></div>
      <div className="workspace-event-toolbar"><div className="workspace-month-control"><button aria-label="Previous month" disabled type="button">←</button><strong>November 2026</strong><button aria-label="Next month" disabled type="button">→</button></div><div aria-label="Event view" className="workspace-filter-group"><button aria-pressed={view === "list"} onClick={() => setView("list")} type="button">List</button><button aria-pressed={view === "calendar"} onClick={() => setView("calendar")} type="button">Calendar</button></div></div>
      {view === "list" ? (
        <section aria-label="Sample upcoming events" className="workspace-event-list">{eventCards.map((event) => <article className="workspace-panel workspace-event-card" key={event.title}><div className="workspace-event-date workspace-event-date-large"><strong>{event.date}</strong><small>{event.month}</small></div><div className="workspace-event-main"><span className="workspace-event-category">{event.category}</span><h2><Link className="workspace-record-link" href={`/app/events/${event.title.toLowerCase().replaceAll(" ", "-")}`}>{event.title}</Link></h2><p>{event.day} · {event.time} · {event.place}</p></div><StatusBadge>Published</StatusBadge><button aria-label={`Options for ${event.title}`} className="workspace-row-more" disabled type="button">···</button></article>)}</section>
      ) : (
        <section aria-label="November 2026 sample event calendar" className="workspace-panel workspace-calendar">
          <div className="workspace-calendar-weekdays">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div>
          <div className="workspace-calendar-days">{Array.from({ length: 35 }, (_, index) => {
            const day = index < 30 ? index + 1 : null;
            const eventTitle = day ? eventDays[day] : undefined;
            return <div aria-label={day ? `${day} November${eventTitle ? `: ${eventTitle}` : ""}` : "Outside month"} className={`workspace-calendar-day${day ? "" : " workspace-calendar-day-outside"}${eventTitle ? " workspace-calendar-day-has-event" : ""}`} key={index}><span>{day ?? ""}</span>{eventTitle ? <Link href={`/app/events/${eventTitle.toLowerCase().replaceAll(" ", "-")}`}>{eventTitle}</Link> : null}</div>;
          })}</div>
          <p className="workspace-calendar-note">Calendar interaction is local to this preview; event data, time zones, and access scope are not connected.</p>
        </section>
      )}
    </>
  );
}

function MinistriesScreen() {
  const ministries = [
    ["Worship team", "18", "Music and service coordination", "Active"],
    ["Community care", "12", "Care visits and practical support", "Active"],
    ["Youth fellowship", "24", "Youth gatherings and activities", "Planning"],
    ["Welcome team", "9", "Hospitality at weekly gatherings", "Active"],
  ];
  return (
    <>
      <PageHeading eyebrow="ACTIVITIES" title="Ministries" description="A directory layout for teams, leaders, and ministry activities." action="Add ministry" actionHref="/app/ministries/new" />
      <div className="workspace-section-caption"><span>Illustrative ministry directory</span><span>Membership and leader details are synthetic</span></div>
      <div className="workspace-ministry-grid">{ministries.map(([title, count, description, status], index) => <article className="workspace-panel workspace-ministry-card" key={title}><div className={`workspace-ministry-symbol workspace-ministry-symbol-${index + 1}`} aria-hidden="true">{["W", "C", "Y", "H"][index]}</div><div className="workspace-ministry-card-top"><StatusBadge>{status}</StatusBadge><button aria-label={`Options for ${title}`} className="workspace-row-more" disabled type="button">···</button></div><h2><Link className="workspace-record-link" href={`/app/ministries/${title.toLowerCase().replaceAll(" ", "-")}`}>{title}</Link></h2><p>{description}</p><div className="workspace-ministry-card-footer"><span><strong>{count}</strong> sample participants</span><Link href={`/app/ministries/${title.toLowerCase().replaceAll(" ", "-")}`}>View team →</Link></div></article>)}</div>
      <div className="workspace-inline-notice"><strong>Scope reminder</strong><span>Ministry assignments and participant access should follow the approved role and data-scope rules.</span></div>
    </>
  );
}

function CommunicationsScreen() {
  const announcements = [
    ["AN-019", "Community gathering this Sunday", "All members · sample audience", "Draft", "Updated 08 Nov"],
    ["AN-018", "Midweek fellowship reminder", "Central congregation · sample", "Scheduled", "Updated 06 Nov"],
    ["AN-017", "Community care sign-up", "Care ministry · sample", "Published", "Updated 03 Nov"],
  ];
  return (
    <>
      <PageHeading eyebrow="COMMUNICATION" title="Announcements" description="Prepare clear messages and review their intended audience before publication." action="Create announcement" actionHref="/app/communications/new" />
      <div className="workspace-section-caption"><span>Illustrative communication drafts</span><span>No messages will be sent from this preview</span></div>
      <div className="workspace-communications-summary"><MetricCard label="Drafts" value="3" note="Illustrative" /><MetricCard label="Scheduled" value="2" note="Illustrative" tone="violet" /><MetricCard label="Published this month" value="6" note="Illustrative" tone="green" /></div>
      <section className="workspace-panel workspace-list-panel"><div className="workspace-list-toolbar"><div><h2>Recent announcements</h2><p>Audience labels are examples only</p></div><button className="workspace-select-button" disabled type="button">All statuses <span aria-hidden="true">⌄</span></button></div><div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Announcement</th><th>Audience</th><th>Status</th><th>Last updated</th><th><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{announcements.map(([id, title, audience, status, date]) => <tr key={id}><td><span className="workspace-announcement-title"><Link className="workspace-record-link" href={`/app/communications/${id}`}><strong>{title}</strong></Link><small>{id}</small></span></td><td>{audience}</td><td><StatusBadge>{status}</StatusBadge></td><td className="workspace-muted-cell">{date}</td><td><button aria-label={`Options for ${id}`} className="workspace-row-more" disabled type="button">···</button></td></tr>)}</tbody></table></div></section>
      <div className="workspace-inline-notice"><strong>Delivery is not connected</strong><span>Audience resolution, publication, email delivery, and notification status require backend and provider integration.</span></div>
    </>
  );
}

function ReportsScreen() {
  const reports = [
    ["Membership overview", "Membership counts and lifecycle summaries", "People"],
    ["Attendance summary", "Gathering totals over a selected period", "Activities"],
    ["Event participation", "Attendance associated with selected events", "Activities"],
    ["Ministry directory", "Ministry structure and authorized summaries", "Organization"],
  ];
  return (
    <>
      <PageHeading eyebrow="INSIGHTS" title="Reports" description="A starting point for clear, scoped operational reporting." action="Prepare report" actionHref="/app/reports/new" />
      <div className="workspace-inline-notice workspace-report-notice"><strong>Report previews only</strong><span>Numbers, exports, and downloadable files are not generated in this UI prototype.</span></div>
      <div className="workspace-report-grid">{reports.map(([title, description, category]) => <article className="workspace-panel workspace-report-card" key={title}><span className="workspace-report-icon" aria-hidden="true">▤</span><span className="workspace-event-category">{category}</span><h2>{title}</h2><p>{description}</p><button disabled type="button">View report <span aria-hidden="true">→</span></button></article>)}</div>
      <div className="workspace-inline-notice"><strong>Authorization gate</strong><span>Report scopes, calculation definitions, export permissions, and audit requirements need approval and backend enforcement.</span></div>
    </>
  );
}

function ExportsScreen() {
  const rows = [
    ["EXP-0008", "Membership summary", "Sample request", "Preview only", "No file"],
    ["EXP-0007", "Attendance summary", "Sample request", "Preview only", "No file"],
  ];
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION · DATA ACCESS" title="Exports" description="A controlled workspace for authorized report and data exports." action="Request export" actionHref="/app/exports/new" />
      <div className="workspace-section-caption"><span>Export history preview</span><span>No downloadable data or file is created</span></div>
      <div className="workspace-inline-notice workspace-report-notice"><strong>Downloads need controls</strong><span>Export-specific permissions, audit evidence, secure storage, expiry, and file authorization are required before downloads can be enabled.</span></div>
      <section className="workspace-panel workspace-list-panel"><div className="workspace-list-toolbar"><div><h2>Recent requests</h2><p>Fictional export entries</p></div><button className="workspace-select-button" disabled type="button">All requests <span aria-hidden="true">⌄</span></button></div><div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Reference</th><th>Dataset</th><th>Requested by</th><th>Status</th><th>Download</th></tr></thead><tbody>{rows.map(([id, dataset, actor, status, download]) => <tr key={id}><td className="workspace-muted-cell"><Link className="workspace-record-link" href={`/app/exports/${id}`}>{id}</Link></td><td><strong>{dataset}</strong></td><td>{actor}</td><td><StatusBadge>{status}</StatusBadge></td><td>{download}</td></tr>)}</tbody></table></div></section>
    </>
  );
}

function SubscriptionScreen() {
  return (
    <>
      <PageHeading eyebrow="ORGANIZATION" title="Subscription" description="A workspace for coverage, service status, and subscription administration." action="Submit payment evidence" actionHref="/app/subscription/new" />
      <div className="workspace-inline-notice workspace-report-notice"><strong>Commercial details are not configured</strong><span>Plans, prices, limits, payment verification, and grace-period rules are still subject to validation.</span></div>
      <section className="workspace-panel workspace-subscription-card"><div className="workspace-panel-heading"><div><span className="workspace-event-category">SAMPLE ORGANIZATION</span><h2>Subscription overview</h2><p>No live subscription information is connected to this preview.</p></div><span className="workspace-status workspace-status-preview">Preview only</span></div><div className="workspace-subscription-grid"><div><span>Subscription status</span><strong>Not connected</strong></div><div><span>Plan and limits</span><strong>Pending commercial decision</strong></div><div><span>Coverage</span><strong>To be configured</strong></div><div><span>Renewal / expiry</span><strong>Not available</strong></div><div><span>Payment status</span><strong>Not connected</strong></div><div><span>Entitlements</span><strong>Not evaluated</strong></div></div><button className="workspace-primary-button" disabled title="Available after backend and commercial validation" type="button">Manage subscription</button></section>
      <section aria-labelledby="subscription-lifecycle-title" className="workspace-panel workspace-subscription-lifecycle"><div className="workspace-panel-heading"><div><h2 id="subscription-lifecycle-title">Lifecycle states</h2><p>Illustrative labels; real transitions and restrictions are not configured.</p></div></div><div className="workspace-lifecycle-states">{["Pending", "Active", "Grace period", "Restricted", "Cancelled"].map((state) => <span key={state}>{state}</span>)}</div><div className="workspace-inline-notice"><strong>Restricted does not mean deleted</strong><span>If a restriction policy is approved, explain affected capabilities and recovery steps without implying that organization records have been removed.</span></div></section>
      <div className="workspace-inline-notice"><strong>Access remains separate</strong><span>Paying for a subscription does not grant access to organization or member records.</span></div>
    </>
  );
}

function SettingsScreen() {
  return (
    <>
      <PageHeading eyebrow="ORGANIZATION" title="Settings" description="Organization profile and workspace configuration layouts." />
      <div className="workspace-section-caption"><span>Settings preview</span><span>Values shown are illustrative and are not saved</span></div>
      <div className="workspace-settings-layout"><nav aria-label="Settings sections" className="workspace-panel workspace-settings-nav"><Link aria-current="page" href="/app/settings">Organization profile</Link><Link href="/app/structure">Structure</Link><Link href="/app/assignments">Assignments and roles</Link><Link href="/app/notifications">Preferences</Link></nav><section className="workspace-panel workspace-settings-panel" id="profile"><div className="workspace-panel-heading"><div><h2>Organization profile</h2><p>Basic organization information and locale.</p></div><button className="workspace-select-button" disabled type="button">Edit profile</button></div><dl className="workspace-settings-list"><div><dt>Organization name</dt><dd>Sample Church</dd></div><div><dt>Organization type</dt><dd>Independent church</dd></div><div><dt>Time zone</dt><dd>Africa / Lusaka</dd></div><div><dt>Preferred language</dt><dd>English</dd></div><div><dt>Organization status</dt><dd><StatusBadge>Preview</StatusBadge></dd></div></dl><div className="workspace-inline-notice"><strong>Changes are disabled</strong><span>Organization creation, updates, hierarchy, and assignment management require approved policies and backend workflows.</span></div></section></div>
    </>
  );
}

function OrganizationSetupScreen() {
  const steps = [
    ["01", "Organization details", "Name, type, country, and primary contact", "Draft"],
    ["02", "Authority verification", "Confirm the representative may act for the organization", "Not started"],
    ["03", "Tenant boundary", "Determine ownership and data-governance scope", "Not started"],
    ["04", "Initial assignment", "Establish access through an approved process", "Blocked"],
  ];
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION" title="Organization setup" description="A guided setup layout that separates identity, verification, and access." action="Start setup" actionHref="/app/organization-setup/new" />
      <div className="workspace-section-caption"><span>Onboarding preview</span><span>No organization will be created or activated</span></div>
      <div className="workspace-admin-card-grid">
        <article className="workspace-panel workspace-admin-card"><span className="workspace-admin-card-icon">＋</span><div><h2>Start with organization details</h2><p>Capture the proposed organization and representative without granting access.</p></div><Link href="/app/organization-setup/new">Open form →</Link></article>
        <article className="workspace-panel workspace-admin-card"><span className="workspace-admin-card-icon">⌑</span><div><h2>Review requirements first</h2><p>Organization type, tenant ownership, and verification rules need final approval.</p></div><Link href="/app/settings">View settings →</Link></article>
      </div>
      <section aria-label="Organization setup stages" className="workspace-panel workspace-list-panel workspace-admin-table">
        <div className="workspace-list-toolbar"><div><h2>Setup stages</h2><p>Illustrative sequence · state is not persisted</p></div></div>
        <div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Step</th><th>Stage</th><th>Purpose</th><th>Status</th></tr></thead><tbody>{steps.map(([number, title, purpose, status]) => <tr key={number}><td className="workspace-muted-cell">{number}</td><td><strong>{title}</strong></td><td>{purpose}</td><td><StatusBadge>{status}</StatusBadge></td></tr>)}</tbody></table></div>
      </section>
      <div className="workspace-inline-notice"><strong>No activation implied</strong><span>Completing a form must not create an active organization, collapse tenant boundaries, or grant an initial administrator role without approved checks.</span></div>
    </>
  );
}

function StructureScreen() {
  const relationships = [
    ["Sample Regional Fellowship", "Governing relationship", "Relationship preview only"],
    ["Sample Church", "Parent organization", "Tenant boundary remains separate"],
    ["Sample North Congregation", "Branch of Sample Church", "No inherited record access"],
    ["Sample East Congregation", "Branch of Sample Church", "No inherited record access"],
  ];
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION" title="Organization structure" description="A relationship view that keeps governance structure separate from data access." action="Propose relationship" actionHref="/app/organization-setup/new" />
      <div className="workspace-section-caption"><span>Structure preview</span><span>Relationships are illustrative, not authoritative</span></div>
      <section aria-label="Sample organization relationships" className="workspace-panel workspace-structure-preview">
        <div className="workspace-structure-tree">{relationships.map(([name, relationship, note], index) => <div className={`workspace-structure-node${index > 0 ? " workspace-structure-node-child" : ""}`} key={name}><span aria-hidden="true">{index === 0 ? "D" : index === 1 ? "C" : "B"}</span><span><strong>{name}</strong>{relationship} · {note}</span><StatusBadge>Preview</StatusBadge></div>)}</div>
      </section>
      <div className="workspace-inline-notice"><strong>Structure is not authority</strong><span>Hierarchy links do not automatically grant access to subordinate organization data, member records, or subscription administration.</span></div>
    </>
  );
}

function AssignmentsScreen() {
  const assignments = [
    ["Sample account 01", "sample.one@example.test", "Organization administrator", "Active preview"],
    ["Sample account 02", "sample.two@example.test", "Membership secretary", "Active preview"],
    ["Sample account 03", "sample.three@example.test", "Read-only auditor", "Active preview"],
  ];
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION" title="Assignments and roles" description="Preview organization-scoped access assignments and their lifecycle." action="Prepare assignment" actionHref="/app/assignments/new" />
      <div className="workspace-section-caption"><span>Assignment list preview</span><span>Fictional accounts and role labels · no effective permissions</span></div>
      <div className="workspace-admin-card-grid">
        <article className="workspace-panel workspace-admin-card"><span className="workspace-admin-card-icon">＋</span><div><h2>Invite or assign an account</h2><p>Assignments require an approved role, scope, and delegation authority.</p></div><Link href="/app/assignments/new">Prepare form →</Link></article>
        <article className="workspace-panel workspace-admin-card"><span className="workspace-admin-card-icon">✓</span><div><h2>Least-privilege reminder</h2><p>Hierarchy, subscription coverage, and church membership do not grant roles.</p></div><Link href="/app/audit">Review activity →</Link></article>
      </div>
      <section className="workspace-panel workspace-list-panel workspace-admin-table"><div className="workspace-list-toolbar"><div><h2>Organization assignments</h2><p>Sample listing only; backend authorization is not represented</p></div><button className="workspace-select-button" disabled type="button">All statuses <span aria-hidden="true">⌄</span></button></div><div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Account</th><th>Organization</th><th>Role</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{assignments.map(([name, email, role, status]) => <tr key={email}><td><span className="workspace-assignment-person"><strong>{name}</strong><small>{email}</small></span></td><td>Sample Church</td><td>{role}</td><td><StatusBadge>{status}</StatusBadge></td><td><button aria-label={`Assignment options for ${name}`} className="workspace-row-more" disabled type="button">···</button></td></tr>)}</tbody></table></div></section>
      <div className="workspace-inline-notice"><strong>Authorization gate</strong><span>The complete permission catalogue, delegation constraints, privileged MFA requirement, revocation behavior, and cache invalidation remain to be implemented and tested.</span></div>
    </>
  );
}

function DuplicatesScreen() {
  return (
    <>
      <PageHeading eyebrow="PEOPLE · DATA QUALITY" title="Duplicate review" description="Review possible matches without merging records automatically." />
      <div className="workspace-section-caption"><span>Human review queue preview</span><span>Candidate signals are illustrative only</span></div>
      <section className="workspace-panel workspace-list-panel"><div className="workspace-list-toolbar"><div><h2>Potential matches</h2><p>Sample candidates · no real person data is included</p></div><button className="workspace-select-button" disabled type="button">Needs review <span aria-hidden="true">⌄</span></button></div><div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Review</th><th>Candidate A</th><th>Candidate B</th><th>Signal</th><th>Status</th></tr></thead><tbody><tr><td className="workspace-muted-cell"><Link className="workspace-record-link" href="/app/duplicates/DUP-0042">DUP-0042</Link></td><td><strong>Sample member 02</strong></td><td><strong>Sample member 08</strong></td><td>Similar name</td><td><StatusBadge>Review</StatusBadge></td></tr><tr><td className="workspace-muted-cell"><Link className="workspace-record-link" href="/app/duplicates/DUP-0043">DUP-0043</Link></td><td><strong>Sample member 05</strong></td><td><strong>Sample member 09</strong></td><td>Similar contact (sample)</td><td><StatusBadge>Review</StatusBadge></td></tr></tbody></table></div></section>
      <div className="workspace-inline-notice"><strong>No automatic merge</strong><span>Potential matches must be resolved by an authorized human. A merge, if ever approved, needs a reversible, audited workflow and concurrency safeguards.</span></div>
    </>
  );
}

function AuditScreen() {
  const rows = [
    ["08 Nov 2026 · 10:14", "Assignment reviewed", "Sample account 01", "Illustrative event"],
    ["07 Nov 2026 · 16:42", "Organization profile viewed", "Sample account 02", "Illustrative event"],
    ["06 Nov 2026 · 09:20", "Membership request reviewed", "Sample account 02", "Illustrative event"],
    ["04 Nov 2026 · 14:08", "Sign-in security changed", "Sample account 03", "Illustrative event"],
  ];
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION" title="Activity history" description="A traceability view for important organization actions." />
      <div className="workspace-section-caption"><span>Audit screen preview</span><span>Examples are not audit evidence and are not persisted</span></div>
      <div className="workspace-audit-summary"><span aria-hidden="true">⌑</span><p><strong>Audit records are protected data.</strong> The live system must source this history from append-only, server-generated events and must never imply that UI preview entries are authoritative.</p></div>
      <section className="workspace-panel workspace-list-panel"><div className="workspace-list-toolbar"><div><h2>Recent activity</h2><p>Sample event names only · no sensitive details shown</p></div><button className="workspace-select-button" disabled type="button">Last 30 days <span aria-hidden="true">⌄</span></button></div><div className="workspace-table-scroll"><table className="workspace-table"><thead><tr><th>Time</th><th>Activity</th><th>Actor</th><th>Source</th></tr></thead><tbody>{rows.map(([time, activity, actor, source]) => <tr key={time}><td className="workspace-muted-cell">{time}</td><td><strong>{activity}</strong></td><td>{actor}</td><td><StatusBadge>{source}</StatusBadge></td></tr>)}</tbody></table></div></section>
      <div className="workspace-inline-notice"><strong>Privacy and integrity</strong><span>Define event retention, field redaction, actor visibility, privileged audit access, and tamper-resistance before connecting this view.</span></div>
    </>
  );
}

function ProfileScreen() {
  return (
    <>
      <PageHeading eyebrow="ACCOUNT" title="My profile" description="Personal account details and contact preferences." />
      <div className="workspace-section-caption"><span>Account profile preview</span><span>Sample details only · changes are not saved</span></div>
      <section className="workspace-panel workspace-account-card">
        <div className="workspace-account-profile-heading"><span className="workspace-account-profile-avatar">SA</span><div><h2>Sample account</h2><p>Personal account · preview</p></div><button className="workspace-select-button" disabled type="button">Edit profile</button></div>
        <dl className="workspace-settings-list"><div><dt>Email address</dt><dd>sample.account@example.test <StatusBadge>Verified preview</StatusBadge></dd></div><div><dt>Phone number</dt><dd>Not provided</dd></div><div><dt>Preferred language</dt><dd>English</dd></div><div><dt>Time zone</dt><dd>Africa / Lusaka</dd></div></dl>
      </section>
      <div className="workspace-inline-notice"><strong>Profile changes are disabled</strong><span>Profile updates and email changes must use the authenticated, verified account workflows.</span></div>
    </>
  );
}

function NotificationsScreen() {
  const preferences = [
    ["Account security", "Sign-in, recovery, and security changes", "Always on"],
    ["Membership activity", "Updates for requests and transfers you are authorized to review", "Preview only"],
    ["Events and gatherings", "Event updates relevant to your organization", "Preview only"],
    ["Announcements", "Organization communications and publication updates", "Preview only"],
  ];
  return (
    <>
      <PageHeading eyebrow="ACCOUNT" title="Notifications" description="Choose how you receive eligible updates and reminders." />
      <div className="workspace-section-caption"><span>Notification preference preview</span><span>Controls are illustrative and cannot be changed</span></div>
      <section aria-labelledby="notification-inbox-title" className="workspace-panel workspace-notification-inbox">
        <div className="workspace-panel-heading"><div><h2 id="notification-inbox-title">Recent notifications</h2><p>Sample inbox items · no real event or recipient data</p></div><span className="workspace-status workspace-status-preview">Preview</span></div>
        {[["Membership request reviewed", "A sample request status changed.", "Today · 09:20"], ["Community gathering reminder", "An illustrative event is coming up.", "Yesterday · 16:40"], ["Account security", "Security notices are handled separately from optional updates.", "08 Nov · 11:10"]].map(([title, detail, time], index) => <div className="workspace-notification-row" key={title}><span className={`workspace-notification-symbol workspace-notification-symbol-${index + 1}`} aria-hidden="true">{["✓", "▦", "⌑"][index]}</span><span className="workspace-notification-copy"><strong>{title}</strong><small>{detail}</small></span><span className="workspace-notification-state">{time}</span><button aria-label={`Open ${title}`} className="workspace-row-more" disabled type="button">→</button></div>)}
      </section>
      <section className="workspace-panel workspace-notification-panel"><div className="workspace-panel-heading"><div><h2>Notification preferences</h2><p>Security-critical account notices remain separate from optional messages.</p></div></div>{preferences.map(([title, description, status], index) => <div className="workspace-notification-row" key={title}><span className={`workspace-notification-symbol workspace-notification-symbol-${index + 1}`} aria-hidden="true">{["✓", "↗", "▦", "✉"][index]}</span><span className="workspace-notification-copy"><strong>{title}</strong><small>{description}</small></span><span className="workspace-notification-state">{status}</span><button aria-checked={index === 0} aria-label={`${title} notifications`} className="workspace-toggle-preview" disabled role="switch" type="button"><span /></button></div>)}</section>
      <div className="workspace-inline-notice"><strong>Preferences are not saved</strong><span>Delivery channels, organization-specific subscriptions, and preference storage will be wired after notification policy is finalized.</span></div>
    </>
  );
}

function SecurityScreen() {
  return (
    <>
      <PageHeading eyebrow="ACCOUNT" title="Account security" description="Review the account protections and session controls planned for this workspace." />
      <div className="workspace-section-caption"><span>Security UI preview</span><span>Session and factor status are not connected here</span></div>
      <section className="workspace-panel workspace-security-panel"><div className="workspace-security-heading"><span className="workspace-security-symbol" aria-hidden="true">⌑</span><div><h2>Sign-in protection</h2><p>Security controls for an authenticated account.</p></div><StatusBadge>Preview only</StatusBadge></div><div className="workspace-security-row"><div><strong>Password</strong><p>Password management uses the account recovery flow.</p></div><Link href="/forgot-password">Open recovery <span aria-hidden="true">→</span></Link></div><div className="workspace-security-row"><div><strong>Authenticator MFA</strong><p>Enrollment and recovery codes are available through existing account security flows.</p></div><button className="workspace-select-button" disabled type="button">Manage MFA</button></div><div className="workspace-security-row"><div><strong>Active sessions</strong><p>Session list and remote revocation are not connected to this preview.</p></div><button className="workspace-select-button" disabled type="button">View sessions</button></div></section>
      <div className="workspace-inline-notice"><strong>No security status is implied</strong><span>Only the authenticated account service can confirm password, MFA, and session state. This preview does not grant or change access.</span></div>
    </>
  );
}

const screenBySlug: Record<string, () => React.JSX.Element> = {
  dashboard: DashboardScreen,
  members: MembersScreen,
  requests: RequestsScreen,
  transfers: TransfersScreen,
  attendance: AttendanceScreen,
  events: EventsScreen,
  ministries: MinistriesScreen,
  communications: CommunicationsScreen,
  reports: ReportsScreen,
  subscription: SubscriptionScreen,
  settings: SettingsScreen,
  "organization-setup": OrganizationSetupScreen,
  structure: StructureScreen,
  assignments: AssignmentsScreen,
  duplicates: DuplicatesScreen,
  audit: AuditScreen,
  exports: ExportsScreen,
  profile: ProfileScreen,
  notifications: NotificationsScreen,
  security: SecurityScreen,
};

export function WorkspaceScreen({ section }: { section: string }) {
  const Screen = screenBySlug[section];
  if (!Screen) return null;
  return <Screen />;
}
