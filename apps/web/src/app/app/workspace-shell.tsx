"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Brand } from "@/components/brand";
import { signInPath } from "../auth-navigation";
import { useSignedOutElsewhere } from "../session-guard";
import { SignOutButton } from "./sign-out-button";
import { ACTIVE_ORGANIZATION_KEY, API_BASE_URL } from "./workspace-context";
import {
  isSectionVisible,
  workspaceSections,
  type WorkspaceSection,
} from "./workspace-sections";

type NavigationSubgroup = {
  id: string;
  label: string;
  icon: string;
  sections: WorkspaceSection[];
};

type NavigationGroup = {
  id: string;
  label: string;
  icon: string;
  sections?: WorkspaceSection[];
  subgroups?: NavigationSubgroup[];
};

const sidebarPreferenceKey = "church-erp:workspace-sidebar-compact";
const sidebarPreferenceEvent = "church-erp:workspace-sidebar-preference";
let compactPreference: boolean | undefined;

function subscribeToSidebarPreference(onChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== sidebarPreferenceKey && event.key !== null) return;
    compactPreference = event.newValue === "true";
    onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(sidebarPreferenceEvent, onChange);

  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(sidebarPreferenceEvent, onChange);
  };
}

function getSidebarPreference() {
  if (compactPreference !== undefined) return compactPreference;
  try {
    compactPreference =
      window.localStorage.getItem(sidebarPreferenceKey) === "true";
  } catch (error) {
    console.error("Unable to read the workspace sidebar preference.", error);
    compactPreference = false;
  }
  return compactPreference;
}

function setSidebarPreference(isCompact: boolean) {
  compactPreference = isCompact;
  try {
    window.localStorage.setItem(sidebarPreferenceKey, String(isCompact));
  } catch (error) {
    console.error("Unable to save the workspace sidebar preference.", error);
  }
  window.dispatchEvent(new Event(sidebarPreferenceEvent));
}

const allNavigationGroups: NavigationGroup[] = [
  {
    id: "workspace",
    label: "WORKSPACE",
    icon: "dashboard",
    sections: workspaceSections.filter((section) => !section.group),
  },
  {
    id: "administration",
    label: "ADMINISTRATION",
    icon: "organization",
    subgroups: [
      {
        id: "church-administration",
        label: "Church Administration",
        icon: "organization",
        sections: workspaceSections.filter(
          (section) => section.group === "administration",
        ),
      },
    ],
  },
  {
    id: "account",
    label: "ACCOUNT",
    icon: "settings",
    subgroups: [
      {
        id: "settings",
        label: "Your account",
        icon: "settings",
        sections: workspaceSections.filter((section) => section.group === "account"),
      },
    ],
  },
];

/**
 * Navigation for the caller's verified permissions: hides live sections the
 * role cannot use and drops groups left empty. A usability aid only; the API
 * enforces every permission.
 */
export function navigationGroupsFor(
  permissions: readonly string[] | null,
): NavigationGroup[] {
  const visible = (sections: WorkspaceSection[]) =>
    sections.filter((section) => isSectionVisible(section, permissions));
  return allNavigationGroups
    .map((group) => ({
      ...group,
      sections: group.sections ? visible(group.sections) : undefined,
      subgroups: group.subgroups
        ?.map((subgroup) => ({ ...subgroup, sections: visible(subgroup.sections) }))
        .filter((subgroup) => subgroup.sections.length > 0),
    }))
    .filter(
      (group) => (group.sections?.length ?? 0) > 0 || (group.subgroups?.length ?? 0) > 0,
    );
}

function NavigationIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
    members:
      "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm7-7.5a4 4 0 0 1 0 7.7M20 21v-2a4 4 0 0 0-3-3.9",
    requests:
      "M4 5h16v14H4zM8 9h8M8 13h5m5 7 3-3",
    transfers: "M7 7h13m0 0-4-4m4 4-4 4M17 17H4m0 0 4 4m-4-4 4-4",
    attendance:
      "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-11 4h2m3 0h2m-7 4h2",
    settings:
      "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8 4a8 8 0 0 0-.1-1.3l1.5-1.2-1.5-2.6-1.8.6a8 8 0 0 0-2.2-1.3L15.6 4h-3.1l-.3 2.2A8 8 0 0 0 10 7.5l-1.8-.6-1.5 2.6 1.5 1.2a8 8 0 0 0 0 2.6l-1.5 1.2 1.5 2.6 1.8-.6a8 8 0 0 0 2.2 1.3l.3 2.2h3.1l.3-2.2a8 8 0 0 0 2.2-1.3l1.8.6 1.5-2.6-1.5-1.2A8 8 0 0 0 20 12z",
    profile:
      "M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
    security:
      "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zm-3-11 2 2 4-4",
    organization:
      "M3 21h18M5 21V7l7-4 7 4v14M9 10h1m4 0h1m-6 4h1m4 0h1m-5 7v-4h2v4",
    assignments:
      "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm9-3v6m-3-3h6",
  };

  return (
    <svg
      aria-hidden="true"
      className="workspace-nav-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d={paths[name] ?? paths.dashboard}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  // Verified permissions of the selected organization; null while unknown.
  const [organizationPermissions, setOrganizationPermissions] = useState<
    string[] | null
  >(null);
  const [workspaceDataUnavailable, setWorkspaceDataUnavailable] = useState(false);
  const isCompact = useSyncExternalStore(
    subscribeToSidebarPreference,
    getSidebarPreference,
    () => false,
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    workspace: true,
    administration: true,
    account: true,
  });
  const [expandedSubgroups, setExpandedSubgroups] = useState<
    Record<string, boolean>
  >({
    "church-administration": true,
    settings: true,
  });
  const [openCompactSubgroup, setOpenCompactSubgroup] = useState<string | null>(
    null,
  );
  const sidebarRef = useRef<HTMLElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useSignedOutElsewhere();

  useEffect(() => {
    const controller = new AbortController();

    async function loadWorkspaceState() {
      try {
        const sessionResponse = await fetch(`${API_BASE_URL}/api/v1/auth/session`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        if (sessionResponse.status === 401) {
          // Not signed in (or the session ended): sign in, then come back.
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          router.replace(
            signInPath(`${window.location.pathname}${window.location.search}`),
          );
          return;
        }

        if (!sessionResponse.ok) {
          throw new Error("Unable to read the signed-in account.");
        }

        const sessionPayload: unknown = await sessionResponse.json();
        const sessionAccount =
          typeof sessionPayload === "object" && sessionPayload !== null
            ? (sessionPayload as Record<string, unknown>).account
            : null;

        if (
          typeof sessionAccount === "object" &&
          sessionAccount !== null &&
          typeof (sessionAccount as Record<string, unknown>).email === "string"
        ) {
          setAccountEmail((sessionAccount as Record<string, unknown>).email as string);
        } else {
          throw new Error("The signed-in account response was invalid.");
        }

        const activeOrganizationId = window.sessionStorage.getItem(ACTIVE_ORGANIZATION_KEY);
        if (!activeOrganizationId) {
          setOrganizationName(null);
          setOrganizationPermissions(null);
          setWorkspaceDataUnavailable(false);
          return;
        }

        const organizationsResponse = await fetch(
          `${API_BASE_URL}/api/v1/tenants/available-organizations`,
          {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        if (organizationsResponse.status === 401) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          router.replace(
            signInPath(`${window.location.pathname}${window.location.search}`),
          );
          return;
        }

        if (!organizationsResponse.ok) {
          throw new Error("Unable to read your organization access.");
        }

        const organizationsPayload: unknown = await organizationsResponse.json();
        if (!Array.isArray(organizationsPayload)) {
          throw new Error("The organization response was invalid.");
        }

        const currentOrganization = organizationsPayload.find(
          (organization) =>
            typeof organization === "object" &&
            organization !== null &&
            (organization as Record<string, unknown>).id === activeOrganizationId,
        );

        if (
          currentOrganization &&
          typeof currentOrganization === "object" &&
          currentOrganization !== null &&
          typeof (currentOrganization as Record<string, unknown>).name === "string"
        ) {
          setOrganizationName((currentOrganization as Record<string, unknown>).name as string);
          const permissions = (currentOrganization as Record<string, unknown>).permissions;
          setOrganizationPermissions(
            Array.isArray(permissions) &&
              permissions.every((permission) => typeof permission === "string")
              ? (permissions as string[])
              : null,
          );
        } else {
          setOrganizationName(null);
          setOrganizationPermissions(null);
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
        }
        setWorkspaceDataUnavailable(false);
      } catch {
        if (!controller.signal.aborted) {
          setWorkspaceDataUnavailable(true);
          setOrganizationName(null);
          setOrganizationPermissions(null);
        }
      }
    }

    void loadWorkspaceState();
    return () => controller.abort();
  }, [router]);

  const navigationGroups = navigationGroupsFor(organizationPermissions);
  const currentSection =
    workspaceSections.find(
      ({ slug }) =>
        pathname === `/app/${slug}` ||
        pathname.startsWith(`/app/${slug}/`) ||
        (slug === "dashboard" && pathname === "/app"),
    ) ?? workspaceSections[0];
  const isAccountReadSection = currentSection.group === "account";
  const resolvedOrgAvatar = organizationName
    ? organizationName
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join("")
    : isAccountReadSection
      ? "A"
      : "O";
  const closeMobileMenu = () => {
    setIsMenuOpen(false);
    if (window.matchMedia("(max-width: 800px)").matches) {
      menuToggleRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!isMenuOpen) return;

    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        menuToggleRef.current?.focus();
        return;
      }

      if (event.key === "Tab") {
        const focusableItems = Array.from(
          sidebarRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ).filter((item) => item.getClientRects().length > 0);
        const firstItem = focusableItems[0];
        const lastItem = focusableItems[focusableItems.length - 1];

        if (!firstItem || !lastItem) {
          event.preventDefault();
        } else if (event.shiftKey && document.activeElement === firstItem) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && document.activeElement === lastItem) {
          event.preventDefault();
          firstItem.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isMenuOpen]);

  const renderNavigationLink = (section: WorkspaceSection, nested = false) => {
    const href = section.slug === "dashboard" ? "/app" : `/app/${section.slug}`;
    const isActive = currentSection.slug === section.slug;

    return (
      <Link
        aria-current={isActive ? "page" : undefined}
        aria-label={section.label}
        className={`workspace-nav-link${nested ? " workspace-nav-link-nested" : ""}${isActive ? " workspace-nav-link-active" : ""}`}
        href={href}
        key={section.slug}
        onClick={closeMobileMenu}
        title={isCompact ? section.label : undefined}
      >
        <NavigationIcon name={section.icon} />
        <span>{section.label}</span>
      </Link>
    );
  };

  return (
    <div
      className={`workspace-frame${isCompact ? " workspace-sidebar-compact" : ""}`}
    >
      <a className="skip-link" href="#workspace-main">
        Skip to workspace
      </a>
      <aside
        aria-label="Workspace navigation"
        aria-modal={isMenuOpen ? true : undefined}
        className={`workspace-sidebar${isMenuOpen ? " workspace-sidebar-open" : ""}`}
        id="workspace-sidebar"
        role={isMenuOpen ? "dialog" : undefined}
        ref={sidebarRef}
      >
        <div className="workspace-brand">
          <Brand />
          <button
            aria-controls="workspace-sidebar"
            aria-expanded={!isCompact}
            aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            className="workspace-sidebar-toggle"
            onClick={() => {
              setOpenCompactSubgroup(null);
              setSidebarPreference(!isCompact);
            }}
            title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            type="button"
          >
            <span aria-hidden="true">{isCompact ? "›" : "‹"}</span>
          </button>
          <button
            aria-label="Close navigation"
            className="workspace-mobile-close"
            onClick={closeMobileMenu}
            ref={closeButtonRef}
            type="button"
          >
            ×
          </button>
        </div>
        <Link
          aria-label={
            isAccountReadSection
              ? "Manage account and security"
              : `Switch organization: ${organizationName ?? "none selected"}`
          }
          className="workspace-org-switcher"
          href={isAccountReadSection ? "/app/security" : "/organizations"}
          title={isCompact ? "Choose organization" : undefined}
        >
          <span aria-hidden="true" className="workspace-org-avatar">
            {resolvedOrgAvatar}
          </span>
          <span className="workspace-org-copy">
            <span className="workspace-org-label">
              {isAccountReadSection ? "ACCOUNT" : "ACTIVE ORGANIZATION"}
            </span>
            <span className="workspace-org-name">
              {isAccountReadSection
                ? accountEmail || "Manage account"
                : organizationName || "Choose organization"}
            </span>
          </span>
          <span aria-hidden="true" className="workspace-org-chevron">
            ▾
          </span>
        </Link>
        <nav aria-label="Main workspace" className="workspace-navigation">
          {navigationGroups.map(({ id, label, icon, sections, subgroups }) => {
            const groupContentId = `workspace-navigation-${id}`;
            const isExpanded = expandedGroups[id] ?? false;

            return (
              <div className="workspace-navigation-group" key={id}>
                <button
                  aria-controls={groupContentId}
                  aria-expanded={isExpanded}
                  aria-label={`${label} navigation`}
                  className="workspace-nav-group-toggle"
                  onClick={() =>
                    setExpandedGroups((groups) => ({
                      ...groups,
                      [id]: !isExpanded,
                    }))
                  }
                  title={isCompact ? label : undefined}
                  type="button"
                >
                  <NavigationIcon name={icon} />
                  <span>{label}</span>
                  <span aria-hidden="true" className="workspace-nav-chevron">
                    ⌄
                  </span>
                </button>
                <div
                  className="workspace-navigation-items"
                  hidden={!isExpanded}
                  id={groupContentId}
                >
                  {sections?.map((section) => renderNavigationLink(section))}
                  {subgroups?.map((subgroup) => {
                    const subgroupContentId = `workspace-navigation-${subgroup.id}`;
                    const isSubgroupExpanded = expandedSubgroups[subgroup.id];
                    const isCompactSubgroupOpen =
                      openCompactSubgroup === subgroup.id;
                    const isSubgroupActive = subgroup.sections.some(
                      (section) => section.slug === currentSection.slug,
                    );

                    return (
                      <div
                        className={`workspace-navigation-subgroup${isCompactSubgroupOpen ? " workspace-compact-subgroup-open" : ""}`}
                        key={subgroup.id}
                      >
                        <button
                          aria-controls={subgroupContentId}
                          aria-expanded={
                            isCompact ? isCompactSubgroupOpen : isSubgroupExpanded
                          }
                          aria-label={`${subgroup.label} navigation`}
                          className={`workspace-nav-subgroup-toggle${isSubgroupActive ? " workspace-nav-subgroup-active" : ""}`}
                          onClick={() => {
                            if (isCompact) {
                              setExpandedSubgroups((groups) => ({
                                ...groups,
                                [subgroup.id]: true,
                              }));
                              setOpenCompactSubgroup((open) =>
                                open === subgroup.id ? null : subgroup.id,
                              );
                            } else {
                              setExpandedSubgroups((groups) => ({
                                ...groups,
                                [subgroup.id]: !isSubgroupExpanded,
                              }));
                            }
                          }}
                          title={isCompact ? subgroup.label : undefined}
                          type="button"
                        >
                          <NavigationIcon name={subgroup.icon} />
                          <span>{subgroup.label}</span>
                          <span
                            aria-hidden="true"
                            className="workspace-nav-chevron"
                          >
                            ⌄
                          </span>
                        </button>
                        <div
                          className="workspace-subnavigation"
                          hidden={
                            isCompact
                              ? !isCompactSubgroupOpen
                              : !isSubgroupExpanded
                          }
                          id={subgroupContentId}
                        >
                          {subgroup.sections.map((section) =>
                            renderNavigationLink(section, true),
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="workspace-sidebar-footer">
          <div aria-hidden="true" className="workspace-avatar">
            {accountEmail ? accountEmail.charAt(0).toUpperCase() : "?"}
          </div>
          <div className="workspace-user-copy">
            <span>Signed in as</span>
            <span>{accountEmail ?? "Loading your account…"}</span>
          </div>
          <Link
            aria-label="Open account security"
            className="workspace-account-link"
            href="/app/security"
            title="Account security"
          >
            ↗
          </Link>
        </div>
      </aside>

      <div className="workspace-main-column">
        <header className="workspace-topbar">
          <button
            aria-expanded={isMenuOpen}
            aria-controls="workspace-sidebar"
            aria-label={isMenuOpen ? "Close navigation" : "Open navigation"}
            className="workspace-menu-toggle"
            onClick={() => setIsMenuOpen((open) => !open)}
            ref={menuToggleRef}
            type="button"
          >
            <span />
            <span />
            <span />
          </button>
          <div className="workspace-breadcrumb">
            <span>
              {isAccountReadSection
                ? accountEmail || "Account"
                : organizationName || "Organization"}
            </span>
            <span aria-hidden="true">/</span>
            <strong>{currentSection.label}</strong>
          </div>
          <div className="workspace-topbar-actions">
            <span className="workspace-preview-pill">
              <span aria-hidden="true" />
              {isAccountReadSection ? "Account status" : "Live data"}
            </span>
            <Link className="workspace-topbar-account" href="/app/security">
              Account
            </Link>
            {accountEmail ? (
              <SignOutButton className="workspace-topbar-account workspace-sign-out" />
            ) : null}
          </div>
        </header>

        <main className="workspace-content" id="workspace-main">
          {workspaceDataUnavailable ? (
            <p className="workspace-connection-warning" role="status">
              Your account or organization details could not be loaded. Check
              your connection and reload the page.
            </p>
          ) : null}
          <div className="workspace-preview-notice" role="note">
            <span aria-hidden="true" className="workspace-notice-icon">
              i
            </span>
            <p>
              {isAccountReadSection ? (
                <>
                  <strong>Protected account status.</strong> These details come
                  from your authenticated session. Account changes use the
                  verified account workflows.
                </>
              ) : (
                <>
                  <strong>Protected organization data.</strong> Records are
                  shown and changed only after the API verifies your sign-in,
                  organization role and the permission for each action.
                </>
              )}
            </p>
            <Link href={isAccountReadSection ? "/app/security" : "/organizations"}>
              {isAccountReadSection ? "Open account settings" : "Switch organization"}
            </Link>
          </div>
          {children}
        </main>
      </div>
      {isMenuOpen ? (
        <button
          aria-label="Close navigation menu"
          className="workspace-menu-backdrop"
          onClick={closeMobileMenu}
          type="button"
        />
      ) : null}
    </div>
  );
}
