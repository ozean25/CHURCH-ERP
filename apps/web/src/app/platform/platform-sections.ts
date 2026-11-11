export type PlatformSection = {
  slug: string;
  label: string;
  icon: string;
};

export const platformSections: PlatformSection[] = [
  { slug: "overview", label: "Overview", icon: "⌂" },
  { slug: "organizations", label: "Organizations", icon: "▦" },
  { slug: "subscriptions", label: "Subscriptions", icon: "◈" },
  { slug: "support", label: "Support access", icon: "?" },
  { slug: "audit", label: "Security audit", icon: "⌑" },
  { slug: "operations", label: "Operations", icon: "⌁" },
  { slug: "configuration", label: "Configuration", icon: "⚙" },
];
