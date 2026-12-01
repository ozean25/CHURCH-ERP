"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  AccountProfileScreen,
} from "./account-session-screens";
import {
  DashboardAccessDeniedError,
  getDashboardSummary,
  type DashboardSummary,
} from "./dashboard-api";
import { AccountSecurityScreen } from "./account-security-screen";
import { AssignmentsScreen } from "./assignments-screen";
import { AttendanceScreen } from "./attendance-screens";
import { MembershipRequestsScreen } from "./membership-request-screens";
import { MembershipTransfersScreen } from "./membership-transfer-screens";
import { EventsScreen } from "./events-screens";
import { MembersScreen } from "./members-screen";
import { AnnouncementsScreen } from "./announcements-screens";
import { DuplicatesScreen } from "./duplicates-screens";
import { MinistriesScreen } from "./ministries-screens";
import { NotificationsScreen } from "./notifications-screens";
import { OrganizationSettingsScreen } from "./organization-screen";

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

const subscribeToNothing = () => () => {};

function greetingForNow() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function DashboardScreen() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryState, setSummaryState] = useState<
    "loading" | "no-organization" | "ready" | "error" | "not-permitted"
  >("loading");
  const [retryCount, setRetryCount] = useState(0);
  // The page is prerendered, so the hour comes from the reader's clock in the
  // browser; the server snapshot is a neutral greeting.
  const greeting = useSyncExternalStore(subscribeToNothing, greetingForNow, () => "Welcome");

  useEffect(() => {
    const controller = new AbortController();

    async function loadDashboardSummary() {
      const activeOrganizationId = window.sessionStorage.getItem(
        "church-erp.activeOrganizationId",
      );

      if (!activeOrganizationId) {
        setSummary(null);
        setSummaryState("no-organization");
        return;
      }

      setSummary(null);
      setSummaryState("loading");
      try {
        const nextSummary = await getDashboardSummary(
          activeOrganizationId,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setSummary(nextSummary);
        setSummaryState("ready");
      } catch (error) {
        if (!controller.signal.aborted) {
          setSummary(null);
          setSummaryState(
            error instanceof DashboardAccessDeniedError
              ? "not-permitted"
              : "error",
          );
        }
      }
    }

    void loadDashboardSummary();
    return () => controller.abort();
  }, [retryCount]);

  const formatCount = (value: number | null) =>
    value === null ? "—" : new Intl.NumberFormat("en-US").format(value);

  const statusLabel = {
    loading: "Loading live summary",
    "no-organization": "No organization selected",
    ready: "Organization live summary",
    error: "Live summary unavailable",
    "not-permitted": "Organization summary not included",
  }[summaryState];
  const statusDescription = {
    loading: "Loading the current organization summary",
    "no-organization": "Choose an organization to load live data",
    ready: "Current organization scope",
    error: "Check access and retry",
    "not-permitted": "Your role does not include this summary",
  }[summaryState];
  const unavailableNote = {
    loading: "Loading",
    "no-organization": "Select an organization",
    error: "Unable to load",
    "not-permitted": "Not included in your role",
  } as const;
  const metricNote = (readyNote: string) =>
    summaryState === "ready" ? readyNote : unavailableNote[summaryState];
  const attentionItems = summary?.attentionItems ?? [];

  return (
    <>
      <PageHeading
        eyebrow="WORKSPACE OVERVIEW"
        title={greeting}
        description="Here is a snapshot of what is happening in your workspace."
      />
      <div className="workspace-section-caption">
        <span>{statusLabel}</span>
        <span>{statusDescription}</span>
      </div>
      {summaryState === "error" ? (
        <div className="workspace-dashboard-error" role="alert">
          <p>
            We could not load the live summary. Check your sign-in and
            organization access, then retry.
          </p>
          <button
            className="workspace-select-button"
            onClick={() => setRetryCount((count) => count + 1)}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : summaryState === "not-permitted" ? (
        <div className="workspace-dashboard-error" role="status">
          <p>
            The organization summary is not part of your role. Use the
            navigation to open the areas your role can access.
          </p>
        </div>
      ) : null}
      <section aria-label="Organization summary" className="workspace-metrics-grid">
        <MetricCard
          label="Total members"
          value={formatCount(summary?.totalMembers ?? null)}
          note={metricNote("Active member records")}
        />
        <MetricCard
          label="Pending requests"
          value={formatCount(summary?.pendingRequests ?? null)}
          note={metricNote("Awaiting review")}
          tone="amber"
        />
        <MetricCard
          label="Authorized access"
          value={formatCount(summary?.activeAssignments ?? null)}
          note={metricNote("Active assignments")}
          tone="green"
        />
      </section>

      <div className="workspace-dashboard-grid">
        <section aria-labelledby="attention-title" className="workspace-panel workspace-attention-panel">
          <div className="workspace-panel-heading">
            <div>
              <h2 id="attention-title">Needs attention</h2>
              <p>
                {summaryState === "ready"
                  ? "Current review queue"
                  : summaryState === "error"
                    ? "Unable to load the review queue"
                    : summaryState === "no-organization"
                      ? "Choose an organization"
                      : "Loading the review queue"}
              </p>
            </div>
            <span className="workspace-panel-count">
              {summary ? summary.attentionItems.length : "—"}
            </span>
          </div>
          <ul className="workspace-attention-list">
            {attentionItems.length ? attentionItems.map((item) => (
              <li key={item.label}>
                <span className={`workspace-attention-icon ${item.tone}`}>{item.tone === "amber" ? "!" : "↗"}</span>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.count} {item.description.toLowerCase()}</small>
                </span>
                <span aria-hidden="true">→</span>
              </li>
            )) : (
              <li className="workspace-attention-empty" role="status">
                {summaryState === "ready"
                  ? "Nothing needs attention."
                  : summaryState === "error"
                    ? "Attention items could not be loaded."
                    : summaryState === "no-organization"
                      ? "Choose an organization to see attention items."
                      : "Loading attention items…"}
              </li>
            )}
          </ul>
          <p className="workspace-preview-footnote">Counts come from this organization&apos;s live records and your role.</p>
        </section>

        <section aria-labelledby="quick-actions-title" className="workspace-panel workspace-quick-panel">
          <div className="workspace-panel-heading"><div><h2 id="quick-actions-title">Quick actions</h2><p>Common tasks; each screen checks your role</p></div></div>
          <div className="workspace-quick-actions">
            {[
              ["＋", "Add a member", "/app/members/new"],
              ["↗", "Record attendance", "/app/attendance/new"],
              ["✓", "Review membership requests", "/app/requests"],
              ["⇄", "Follow transfers", "/app/transfers"],
            ].map(([icon, label, href]) => (
              <Link href={href} key={label}>
                <span aria-hidden="true">{icon}</span>{label}<span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function RequestsScreen() {
  return <MembershipRequestsScreen />;
}

function TransfersScreen() {
  return <MembershipTransfersScreen />;
}

function ProfileScreen() {
  return <AccountProfileScreen />;
}

function SecurityScreen() {
  return <AccountSecurityScreen />;
}

const screenBySlug: Record<string, () => React.JSX.Element> = {
  dashboard: DashboardScreen,
  members: MembersScreen,
  requests: RequestsScreen,
  transfers: TransfersScreen,
  attendance: AttendanceScreen,
  events: EventsScreen,
  announcements: AnnouncementsScreen,
  duplicates: DuplicatesScreen,
  ministries: MinistriesScreen,
  notifications: NotificationsScreen,
  organization: OrganizationSettingsScreen,
  assignments: AssignmentsScreen,
  profile: ProfileScreen,
  security: SecurityScreen,
};

export function WorkspaceScreen({ section }: { section: string }) {
  const Screen = screenBySlug[section];
  if (!Screen) return null;
  return <Screen />;
}
