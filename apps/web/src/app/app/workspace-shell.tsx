"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { workspaceSections } from "./workspace-sections";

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
    events:
      "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m4-6v4",
    ministries:
      "m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 5 9 5 9-5",
    communications:
      "M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z",
    reports:
      "M4 19V5m0 14h17M8 15v-4m5 4V7m5 8v-6",
    subscription:
      "M3 6h18v13H3zM3 10h18m-14 5h4",
    settings:
      "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8 4a8 8 0 0 0-.1-1.3l1.5-1.2-1.5-2.6-1.8.6a8 8 0 0 0-2.2-1.3L15.6 4h-3.1l-.3 2.2A8 8 0 0 0 10 7.5l-1.8-.6-1.5 2.6 1.5 1.2a8 8 0 0 0 0 2.6l-1.5 1.2 1.5 2.6 1.8-.6a8 8 0 0 0 2.2 1.3l.3 2.2h3.1l.3-2.2a8 8 0 0 0 2.2-1.3l1.8.6 1.5-2.6-1.5-1.2A8 8 0 0 0 20 12z",
    profile:
      "M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
    notifications:
      "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
    security:
      "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zm-3-11 2 2 4-4",
    organization:
      "M3 21h18M5 21V7l7-4 7 4v14M9 10h1m4 0h1m-6 4h1m4 0h1m-5 7v-4h2v4",
    assignments:
      "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm9-3v6m-3-3h6",
    duplicates:
      "M8 8h12v13H8zM4 16V3h12m-5 10h6m-6 4h6",
    audit:
      "M4 4h16v16H4zM8 9h8m-8 4h8m-8 4h4",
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
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const currentSection =
    workspaceSections.find(
      ({ slug }) =>
        pathname === `/app/${slug}` ||
        (slug === "dashboard" && pathname === "/app"),
    ) ?? workspaceSections[0];
  const navigationGroups = [
    {
      label: "WORKSPACE",
      sections: workspaceSections.filter((section) => !section.group),
    },
    {
      label: "ADMINISTRATION",
      sections: workspaceSections.filter(
        (section) => section.group === "administration",
      ),
    },
    {
      label: "ACCOUNT",
      sections: workspaceSections.filter((section) => section.group === "account"),
    },
  ];

  return (
    <div className="workspace-frame">
      <a className="skip-link" href="#workspace-main">
        Skip to workspace
      </a>
      <aside
        aria-label="Workspace navigation"
        className={`workspace-sidebar${isMenuOpen ? " workspace-sidebar-open" : ""}`}
        id="workspace-sidebar"
      >
        <div className="workspace-brand">
          <Brand />
          <button
            aria-label="Close navigation"
            className="workspace-mobile-close"
            onClick={() => setIsMenuOpen(false)}
            type="button"
          >
            ×
          </button>
        </div>
        <Link className="workspace-org-switcher" href="/organizations">
          <span aria-hidden="true" className="workspace-org-avatar">
            SC
          </span>
          <span className="workspace-org-copy">
            <span className="workspace-org-label">DEMO ORGANIZATION</span>
            <span className="workspace-org-name">Sample Church</span>
          </span>
          <span aria-hidden="true" className="workspace-org-chevron">
            ▾
          </span>
        </Link>
        <nav aria-label="Main workspace" className="workspace-navigation">
          {navigationGroups.map(({ label: groupLabel, sections }) => (
            <div className="workspace-navigation-group" key={groupLabel}>
              <p className="workspace-nav-label">{groupLabel}</p>
              {sections.map(({ slug, label, icon }) => {
                const href = slug === "dashboard" ? "/app" : `/app/${slug}`;
                const isActive = currentSection.slug === slug;

                return (
                  <Link
                    aria-current={isActive ? "page" : undefined}
                    className={`workspace-nav-link${isActive ? " workspace-nav-link-active" : ""}`}
                    href={href}
                    key={slug}
                    onClick={() => setIsMenuOpen(false)}
                  >
                    <NavigationIcon name={icon} />
                    <span>{label}</span>
                    {slug === "requests" ? (
                      <span className="workspace-nav-count">4</span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="workspace-sidebar-footer">
          <div aria-hidden="true" className="workspace-avatar">
            SA
          </div>
          <div className="workspace-user-copy">
            <span>Sample account</span>
            <span>Preview only</span>
          </div>
          <Link
            aria-label="Open account security"
            className="workspace-account-link"
            href="/login"
            title="Account and sign-in"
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
            type="button"
          >
            <span />
            <span />
            <span />
          </button>
          <div className="workspace-breadcrumb">
            <span>Sample Church</span>
            <span aria-hidden="true">/</span>
            <strong>{currentSection.label}</strong>
          </div>
          <div className="workspace-topbar-actions">
            <span className="workspace-preview-pill">
              <span aria-hidden="true" />
              UI preview
            </span>
            <Link className="workspace-topbar-account" href="/login">
              Account
            </Link>
          </div>
        </header>

        <main className="workspace-content" id="workspace-main">
          <div className="workspace-preview-notice" role="note">
            <span aria-hidden="true" className="workspace-notice-icon">
              i
            </span>
            <p>
              <strong>Presentation preview.</strong> Sample content is
              illustrative only. Changes are not saved and this screen does
              not grant account or organization access.
            </p>
            <Link href="/organizations">Go to verified organization access</Link>
          </div>
          {children}
        </main>
      </div>
      {isMenuOpen ? (
        <button
          aria-label="Close navigation menu"
          className="workspace-menu-backdrop"
          onClick={() => setIsMenuOpen(false)}
          type="button"
        />
      ) : null}
    </div>
  );
}
