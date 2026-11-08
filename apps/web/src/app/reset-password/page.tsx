import { Suspense } from "react";
import { PasswordRecoveryForm } from "./password-recovery-form";

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main className="login-page">
          <section aria-live="polite" className="login-panel">
            <div className="login-content">Loading password reset…</div>
          </section>
        </main>
      }
    >
      <PasswordRecoveryForm />
    </Suspense>
  );
}
