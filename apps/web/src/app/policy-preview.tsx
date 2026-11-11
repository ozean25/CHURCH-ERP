import Link from "next/link";
import { Brand } from "@/components/brand";

type PolicyKind = "privacy" | "terms";

const policies: Record<PolicyKind, { title: string; intro: string; points: string[] }> = {
  privacy: {
    title: "Privacy notice",
    intro: "This preview explains the privacy principles planned for Church ERP. It is not a legal notice and has not been approved for customer use.",
    points: [
      "Church records should be available only to people with an explicit, current authorization.",
      "Organizational relationships and subscription coverage do not automatically grant access to personal or membership records.",
      "Personal information should be limited to what an approved workflow needs, and access should be traceable.",
      "Retention, data-subject requests, hosting, and legal obligations require review before launch.",
    ],
  },
  terms: {
    title: "Terms of service",
    intro: "This preview is a placeholder for product terms. No subscription terms or customer contract are being offered here.",
    points: [
      "Product access, organization setup, and role assignment will follow verified policies and approved workflows.",
      "Subscription coverage and data access are separate concepts.",
      "Service availability, payment, suspension, data retention, and support commitments remain subject to commercial and legal review.",
      "A final agreement must be approved and published before pilot or production use.",
    ],
  },
};

export function PolicyPreview({ kind }: { kind: PolicyKind }) {
  const policy = policies[kind];
  return (
    <main className="policy-preview-page">
      <header className="policy-preview-header">
        <Brand />
        <Link href="/">Back to home</Link>
      </header>
      <article className="policy-preview-content">
        <p className="section-kicker">DOCUMENT PREVIEW · NOT APPROVED</p>
        <h1>{policy.title}</h1>
        <p className="policy-preview-intro">{policy.intro}</p>
        <div className="policy-preview-warning"><strong>Draft placeholder</strong><span>Do not rely on this page as a legal notice, contract, or statement of finalized data-handling practices.</span></div>
        <section>
          <h2>Principles to review</h2>
          <ul>{policy.points.map((point) => <li key={point}>{point}</li>)}</ul>
        </section>
        <p className="policy-preview-footer">Legal, privacy, and commercial review is required before this page can be replaced with approved content.</p>
      </article>
    </main>
  );
}
