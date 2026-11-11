import Link from "next/link";
import { Brand, BrandMark } from "@/components/brand";

const capabilities = [
  {
    number: "01",
    category: "PEOPLE",
    title: "Membership with care",
    description:
      "A clear foundation for membership records, requests, and the people behind them.",
  },
  {
    number: "02",
    category: "GATHERINGS",
    title: "Every gathering in view",
    description:
      "Bring attendance, events, and ministry activities into a more considered workflow.",
  },
  {
    number: "03",
    category: "COMMUNICATION",
    title: "Keep everyone connected",
    description:
      "Prepare announcements and updates for the right people and the right organization.",
  },
];

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="site-header">
        <div className="container header-content">
          <Brand />
          <nav aria-label="Main navigation" className="main-navigation">
            <a href="#capabilities">What it brings together</a>
            <a href="#principles">Our approach</a>
          </nav>
          <Link className="header-sign-in" href="/app">
            Explore preview
          </Link>
          <Link className="header-sign-in" href="/login">
            Sign in
            <span aria-hidden="true">→</span>
          </Link>
          <Link className="header-sign-in" href="/register">
            Create account
          </Link>
        </div>
      </header>

      <main id="main-content">
        <section aria-labelledby="hero-title" className="hero-section">
          <div className="container hero-layout">
            <div className="hero-copy">
              <p className="eyebrow">
                <span aria-hidden="true" className="status-dot" />
                A church administration platform in progress
              </p>
              <h1 id="hero-title">
                More time for people.
                <span>Less time chasing details.</span>
              </h1>
              <p className="hero-description">
                A thoughtful workspace for membership, gatherings, ministries,
                and communication—designed for churches with different ways of
                working.
              </p>
              <div className="hero-actions">
                <a className="button button-primary" href="#capabilities">
                  Explore the vision
                  <span aria-hidden="true">→</span>
                </a>
                <Link className="button button-secondary" href="/login">
                  Sign in
                </Link>
                <Link className="button button-secondary" href="/register">
                  Create account
                </Link>
              </div>
              <p className="hero-footnote">
                Built for independent churches and growing organizations.
              </p>
            </div>

            <div aria-hidden="true" className="hero-art">
              <div className="hero-art-orbit hero-art-orbit-outer" />
              <div className="hero-art-orbit hero-art-orbit-inner" />
              <div className="hero-art-node hero-art-node-people">
                <span className="node-mark node-mark-people" />
                <span>People</span>
              </div>
              <div className="hero-art-node hero-art-node-gatherings">
                <span className="node-mark node-mark-gatherings" />
                <span>Gatherings</span>
              </div>
              <div className="hero-art-node hero-art-node-communication">
                <span className="node-mark node-mark-communication" />
                <span>Communication</span>
              </div>
              <div className="hero-art-center">
                <span className="hero-art-center-mark">
                  <BrandMark />
                </span>
                <span className="hero-art-center-title">Church ERP</span>
                <span className="hero-art-center-caption">
                  People at the heart
                </span>
              </div>
              <div className="hero-art-spark hero-art-spark-one" />
              <div className="hero-art-spark hero-art-spark-two" />
            </div>
          </div>
        </section>

        <section
          aria-labelledby="capabilities-title"
          className="capabilities-section"
          id="capabilities"
        >
          <div className="container">
            <div className="section-heading">
              <p className="section-kicker">ONE CONNECTED WORKSPACE</p>
              <h2 id="capabilities-title">
                The essentials, brought closer together.
              </h2>
              <p>
                Church administration should feel clear and consistent, not
                scattered across disconnected tasks.
              </p>
            </div>

            <div className="capability-grid">
              {capabilities.map((capability) => (
                <article className="capability-card" key={capability.number}>
                  <div className="capability-card-top">
                    <span className="capability-number">
                      {capability.number}
                    </span>
                    <span className="capability-category">
                      {capability.category}
                    </span>
                  </div>
                  <h3>{capability.title}</h3>
                  <p>{capability.description}</p>
                  <span aria-hidden="true" className="capability-rule" />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          aria-labelledby="principles-title"
          className="principles-section"
          id="principles"
        >
          <div className="container principles-layout">
            <div className="principles-intro">
              <p className="section-kicker">MADE FOR THE WAY CHURCHES WORK</p>
              <h2 id="principles-title">
                Clear by design.
                <span>Considerate by default.</span>
              </h2>
            </div>
            <div className="principles-list">
              <article>
                <span aria-hidden="true" className="principle-marker">
                  01
                </span>
                <div>
                  <h3>Your organization, clearly in view</h3>
                  <p>
                    A person should always know which church or organization
                    they are working with.
                  </p>
                </div>
              </article>
              <article>
                <span aria-hidden="true" className="principle-marker">
                  02
                </span>
                <div>
                  <h3>Access with intention</h3>
                  <p>
                    Roles and responsibilities shape the experience, not
                    assumptions about church hierarchy.
                  </p>
                </div>
              </article>
              <article>
                <span aria-hidden="true" className="principle-marker">
                  03
                </span>
                <div>
                  <h3>Room to grow at your pace</h3>
                  <p>
                    Start with essential administration and build on a
                    considered foundation.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-content">
          <Brand />
          <p>Thoughtful tools for the work of church communities.</p>
          <nav aria-label="Legal and preview links" className="footer-links">
            <Link href="/privacy">Privacy preview</Link>
            <Link href="/terms">Terms preview</Link>
            <Link href="/platform">Platform UI preview</Link>
          </nav>
          <span className="footer-status">Product in development</span>
        </div>
      </footer>
    </>
  );
}
