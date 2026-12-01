import Link from "next/link";
import { Brand } from "@/components/brand";

type PolicyKind = "privacy" | "terms";

const policies: Record<PolicyKind, { title: string; intro: string; points: string[] }> = {
  privacy: {
    title: "Privacy notice",
    intro:
      "The full privacy notice is being reviewed and will be published here before Church ERP is offered to churches. Until then, these principles guide how church records are handled:",
    points: [
      "Church records are available only to people with an explicit, current role in that church.",
      "Relationships between organizations and subscription coverage never grant access to personal or membership records by themselves.",
      "Each workflow collects only the personal information it needs, and access to records is traceable.",
      "Retention periods, data-subject requests and hosting arrangements will be set out in the full notice.",
    ],
  },
  terms: {
    title: "Terms of service",
    intro:
      "The terms of service are being prepared and will be published here before Church ERP is offered to churches. No subscription or customer agreement is offered on this page.",
    points: [
      "Organization setup and role assignment follow verified, audited workflows.",
      "Subscription coverage and access to church data are separate.",
      "Service availability, payment, suspension, data retention and support commitments will be set out in the published terms.",
    ],
  },
};

export function PolicyPage({ kind }: { kind: PolicyKind }) {
  const policy = policies[kind];
  return (
    <main className="policy-preview-page">
      <header className="policy-preview-header">
        <Brand />
        <Link href="/">Back to home</Link>
      </header>
      <article className="policy-preview-content">
        <h1>{policy.title}</h1>
        <p className="policy-preview-intro">{policy.intro}</p>
        <ul>{policy.points.map((point) => <li key={point}>{point}</li>)}</ul>
      </article>
    </main>
  );
}
