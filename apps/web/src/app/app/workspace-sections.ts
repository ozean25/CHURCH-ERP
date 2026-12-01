export type WorkspaceSection = {
  slug: string;
  label: string;
  icon: string;
  description: string;
  group?: "administration" | "account";
  /**
   * The section is shown when the verified organization context grants any
   * one of these permissions. This is a usability aid only: the API enforces
   * every permission, and each screen shows its own not-permitted state if
   * reached directly. Sections without the list are shown to everyone.
   */
  requiresAnyPermission?: readonly string[];
};

/**
 * Only modules backed by live, permission-checked API routes are listed
 * (DEC-106). A new module is added here when it is implemented.
 */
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
    slug: "duplicates",
    label: "Possible duplicates",
    icon: "duplicates",
    description: "Records that may belong to the same person.",
    requiresAnyPermission: ["duplicate.read"],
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
    description: "Church and ministry events.",
    requiresAnyPermission: ["event.read", "event.read.own"],
  },
  {
    slug: "announcements",
    label: "Announcements",
    icon: "announcements",
    description: "Church, ministry and staff news.",
    requiresAnyPermission: ["announcement.read", "announcement.read.own"],
  },
  {
    slug: "ministries",
    label: "Ministries",
    icon: "ministries",
    description: "Ministry teams, their leaders and who takes part.",
    requiresAnyPermission: ["ministry.read", "ministry.read.own"],
  },
  {
    slug: "organization",
    label: "Organization settings",
    icon: "organization",
    description: "Profile, time zone, branches and congregations.",
    requiresAnyPermission: ["organization.profile.read"],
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
    slug: "notifications",
    label: "Notifications",
    icon: "notifications",
    description: "Updates from every church you belong to.",
    group: "account",
  },
  {
    slug: "profile",
    label: "My profile",
    icon: "profile",
    description: "Personal account profile details.",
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

/** Sections with a live "new" form; the route returns 404 for any other. */
export const formSections: readonly string[] = ["members", "requests", "transfers", "attendance", "ministries", "events", "announcements"];

/** Sections with a live record page; the route returns 404 for any other. */
export const recordSections: readonly string[] = ["members", "requests", "transfers", "attendance", "ministries", "events", "announcements", "duplicates"];
