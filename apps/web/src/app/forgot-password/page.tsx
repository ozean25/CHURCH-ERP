import Link from "next/link";
import { Brand } from "@/components/brand";
import { RedirectWhenSignedIn } from "../session-guard";
import { PasswordRecoveryRequestForm } from "./password-recovery-request-form";

export default function ForgotPasswordPage() {
  return (
    <main className="login-page">
      <RedirectWhenSignedIn />
      <section aria-labelledby="recovery-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/login">
            Back to sign in
          </Link>
        </div>
        <div className="login-content">
          <p className="section-kicker">ACCOUNT RECOVERY</p>
          <h1 id="recovery-title">Reset your password</h1>
          <p className="login-intro">
            Enter your account email. If an active account uses it, we will send
            a password reset link.
          </p>
          <PasswordRecoveryRequestForm />
        </div>
        <p className="login-footer">A clear foundation for church communities.</p>
      </section>
    </main>
  );
}
