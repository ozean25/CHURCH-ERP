export type WorkspaceSection = {
  slug: string;
  label: string;
  icon: string;
  description: string;
  group?: "administration" | "account";
  /**
   * Live sections backed by permission-checked API routes. The section is
   * shown when the verified organization context grants any one of these.
   * This is a usability aid only: the API enforces every permission, and each
   * screen shows its own not-permitted state if reached directly. Preview-only
   * sections have no permissions yet and are not filtered.
   */
  requiresAnyPermission?: readonly string[];
};

export const workspaceSections: WorkspaceSection[] = [
  {
    slug: "dashboard",
    label: "Overview",
    icon: "dashboard",
    description: "A quick view of your church workspace.",
  },
  {
    slug: "members",
    label: "Members",
    icon: "members",
    description: "Find and review membership records.",
    requiresAnyPermission: ["member.read", "member.read.own"],
  },
  {
    slug: "requests",
    label: "Membership requests",
    icon: "requests",
    description: "Review requests and their current workflow status.",
  },
  {
    slug: "transfers",
    label: "Transfers",
    icon: "transfers",
    description: "Follow membership transfer requests.",
    requiresAnyPermission: ["transfer.read", "transfer.read.own"],
  },
  {
    slug: "attendance",
    label: "Attendance",
    icon: "attendance",
    description: "Review attendance activity and gathering records.",
    requiresAnyPermission: ["attendance.summary.read"],
  },
  {
    slug: "events",
    label: "Events",
    icon: "events",
    description: "Plan gatherings and keep event details in view.",
  },
  {
    slug: "ministries",
    label: "Ministries",
    icon: "ministries",
    description: "Organize ministry teams and their activities.",
  },
  {
    slug: "communications",
    label: "Communications",
    icon: "communications",
    description: "Prepare announcements for an intended audience.",
  },
  {
    slug: "reports",
    label: "Reports",
    icon: "reports",
    description: "Explore reporting layouts and available summaries.",
  },
  {
    slug: "subscription",
    label: "Subscription",
    icon: "subscription",
    description: "Review subscription coverage and service status.",
  },
  {
    slug: "settings",
    label: "Settings",
    icon: "settings",
    description: "Organization profile and workspace preferences.",
  },
  {
    slug: "organization-setup",
    label: "Organization setup",
    icon: "organization",
    description: "Organization onboarding, profile, and structure.",
    group: "administration",
  },
  {
    slug: "structure",
    label: "Organization structure",
    icon: "organization",
    description: "Preview explicitly defined organization relationships.",
    group: "administration",
  },
  {
    slug: "assignments",
    label: "Assignments and roles",
    icon: "assignments",
    description: "Give people a role in this organization or remove it.",
    requiresAnyPermission: ["organization.assignment.read"],
    group: "administration",
  },
  {
    slug: "duplicates",
    label: "Duplicate review",
    icon: "duplicates",
    description: "Human review of possible duplicate membership records.",
    group: "administration",
  },
  {
    slug: "audit",
    label: "Activity history",
    icon: "audit",
    description: "Traceable organization activity and sensitive changes.",
    group: "administration",
  },
  {
    slug: "exports",
    label: "Exports",
    icon: "reports",
    description: "Controlled report and data-export requests.",
    group: "administration",
  },
  {
    slug: "profile",
    label: "My profile",
    icon: "profile",
    description: "Personal account profile details.",
    group: "account",
  },
  {
    slug: "notifications",
    label: "Notifications",
    icon: "notifications",
    description: "Personal notification preferences.",
    group: "account",
  },
  {
    slug: "security",
    label: "Account security",
    icon: "security",
    description: "Authentication and session security.",
    group: "account",
  },
];

/**
 * Whether to list a section in the navigation. `permissions` is null when the
 * organization context is unknown (signed out, none selected, or not yet
 * loaded); then every section is listed and each screen explains its state.
 */
export function isSectionVisible(
  section: WorkspaceSection,
  permissions: readonly string[] | null,
): boolean {
  if (!section.requiresAnyPermission || permissions === null) return true;
  return section.requiresAnyPermission.some((permission) =>
    permissions.includes(permission),
  );
}
