"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { platformSections } from "./platform-sections";

export function PlatformShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeSection =
    platformSections.find(
      ({ slug }) => pathname === `/platform/${slug}` || (slug === "overview" && pathname === "/platform"),
    ) ?? platformSections[0];

  return (
    <div className="platform-frame">
      <a className="skip-link" href="#platform-main">Skip to platform workspace</a>
      <aside className={`platform-sidebar${menuOpen ? " platform-sidebar-open" : ""}`} id="platform-sidebar">
        <div className="platform-brand-row"><Brand /><button aria-label="Close platform navigation" className="platform-mobile-close" onClick={() => setMenuOpen(false)} type="button">×</button></div>
        <div className="platform-context"><span className="platform-context-mark">P</span><span><small>CONTROL PLANE</small><strong>Platform operations</strong></span></div>
        <nav aria-label="Platform administration">
          <p>PLATFORM</p>
          {platformSections.map(({ slug, label, icon }) => {
            const active = activeSection.slug === slug;
            const href = slug === "overview" ? "/platform" : `/platform/${slug}`;
            return <Link aria-current={active ? "page" : undefined} className={active ? "platform-nav-link platform-nav-active" : "platform-nav-link"} href={href} key={slug} onClick={() => setMenuOpen(false)}><span aria-hidden="true">{icon}</span>{label}</Link>;
          })}
        </nav>
        <div className="platform-sidebar-foot"><span>Preview mode</span><Link href="/app">Church workspace →</Link></div>
      </aside>
      <div className="platform-column">
        <header className="platform-topbar">
          <button aria-controls="platform-sidebar" aria-expanded={menuOpen} aria-label="Toggle platform navigation" className="platform-menu-toggle" onClick={() => setMenuOpen((open) => !open)} type="button"><span /><span /><span /></button>
          <div className="platform-crumb"><span>Platform</span><span aria-hidden="true">/</span><strong>{activeSection.label}</strong></div>
          <span className="platform-mode-pill"><i /> UI preview · no privileged session</span>
        </header>
        <main className="platform-main" id="platform-main">
          <div className="platform-warning" role="note"><strong>Platform UI prototype</strong><span>All organizations, incidents, subscriptions, and operational values are synthetic. This screen does not grant platform access or perform administrative actions.</span></div>
          {children}
        </main>
      </div>
      {menuOpen ? <button aria-label="Close platform menu" className="platform-backdrop" onClick={() => setMenuOpen(false)} type="button" /> : null}
    </div>
  );
}
