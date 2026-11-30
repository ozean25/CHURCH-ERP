import Link from "next/link";
import { Suspense } from "react";
import { Brand, BrandMark } from "@/components/brand";
import { LoginForm } from "./login-form";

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
            Sign in to view organizations assigned to your account.
          </p>

          <Suspense fallback={<p className="login-status" role="status">Loading sign-in…</p>}>
            <LoginForm />
          </Suspense>
          <p className="login-help">
            Forgot your password? <Link href="/forgot-password">Reset it</Link>.
          </p>
          <p className="login-help">
            New to Church ERP? <Link href="/register">Create an account</Link>.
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
