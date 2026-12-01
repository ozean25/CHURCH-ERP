import Link from "next/link";
import { Brand, BrandMark } from "@/components/brand";
import { RedirectWhenSignedIn } from "../session-guard";
import { RegistrationRequestForm } from "./registration-request-form";

export default function RegisterPage() {
  return (
    <main className="login-page">
      <RedirectWhenSignedIn />
      <section aria-labelledby="register-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/">
            Back to home
          </Link>
        </div>

        <div className="login-content">
          <p className="section-kicker">CREATE YOUR ACCOUNT</p>
          <h1 id="register-title">Create your account</h1>
          <p className="login-intro">
            Choose a password now, then verify your email before signing in.
            Creating an account does not grant access to a church or its
            records.
          </p>
          <RegistrationRequestForm />
          <p className="login-help">
            Already registered? <Link href="/login">Sign in</Link>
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
