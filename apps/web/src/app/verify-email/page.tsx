import { Suspense } from "react";
import { EmailVerificationForm } from "./verification-form";

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <main className="login-page">
          <section aria-live="polite" className="login-panel">
            <div className="login-content">Loading verification…</div>
          </section>
        </main>
      }
    >
      <EmailVerificationForm />
    </Suspense>
  );
}
