import Link from "next/link";
import { Brand, BrandMark } from "@/components/brand";

export default function LoginPage() {
  return (
    <main className="login-page">
      <section aria-labelledby="login-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/">
            Back to home
          </Link>
        </div>

        <div className="login-content">
          <p className="section-kicker">WELCOME BACK</p>
          <h1 id="login-title">Sign in to your workspace</h1>
          <p className="login-intro">
            Your church workspace will be here when sign-in is ready.
          </p>

          <form aria-describedby="login-status" className="login-form">
            <label htmlFor="email">Email address</label>
            <input
              autoComplete="email"
              disabled
              id="email"
              name="email"
              placeholder="you@example.org"
              type="email"
            />

            <label htmlFor="password">Password</label>
            <input
              autoComplete="current-password"
              disabled
              id="password"
              name="password"
              placeholder="Enter your password"
              type="password"
            />

            <button className="button button-primary login-submit" disabled>
              Sign in
            </button>
          </form>

          <p className="login-status" id="login-status" role="status">
            This is a visual preview. Authentication is not connected, and no
            credentials are accepted or stored.
          </p>
          <p className="login-help">
            Need help? Account support will be available when sign-in is
            connected.
          </p>
        </div>

        <p className="login-footer">A clear foundation for church communities.</p>
      </section>

      <aside aria-hidden="true" className="login-aside">
        <div className="login-aside-pattern">
          <div className="login-aside-orbit login-aside-orbit-outer" />
          <div className="login-aside-orbit login-aside-orbit-inner" />
          <div className="login-aside-center">
            <span className="login-aside-mark">
              <BrandMark />
            </span>
            <span>Church ERP</span>
          </div>
        </div>
        <div className="login-aside-copy">
          <p className="section-kicker">PEOPLE AT THE HEART</p>
          <h2>One considered place for the work that brings a community together.</h2>
          <p>
            Designed for clarity, trust, and the different ways churches are
            organized.
          </p>
        </div>
      </aside>
    </main>
  );
}
