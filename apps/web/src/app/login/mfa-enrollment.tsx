"use client";

import { FormEvent, useState } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type EnrollmentSetup = {
  secret: string;
  provisioningUri: string;
};

type MfaEnrollmentProps = {
  csrfToken: string;
  enabled: boolean;
};

export function MfaEnrollment({ csrfToken, enabled }: MfaEnrollmentProps) {
  const [isEnabled, setIsEnabled] = useState(enabled);
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<EnrollmentSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  async function startEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/mfa/enrollment/start`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({ currentPassword }),
        },
      );
      if (response.status === 401) {
        setHasError(true);
        setMessage("The current password is not correct.");
        return;
      }
      if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
        return;
      }
      if (!response.ok) {
        setHasError(true);
        setMessage("We could not start MFA setup. Please try again later.");
        return;
      }
      setSetup((await response.json()) as EnrollmentSetup);
      setCurrentPassword("");
      setMessage(
        "Add this secret to your authenticator app, then enter its current six-digit code.",
      );
    } catch {
      setHasError(true);
      setMessage("We could not reach the account service. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function completeEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/mfa/enrollment/complete`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({ code }),
        },
      );
      if (response.status === 401) {
        setHasError(true);
        setMessage("That authenticator code is not valid. Try the current code.");
        return;
      }
      if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
        return;
      }
      if (!response.ok) {
        setHasError(true);
        setMessage("We could not complete MFA setup. Please try again later.");
        return;
      }
      const result = (await response.json()) as {
        recoveryCodes: string[];
      };
      setRecoveryCodes(result.recoveryCodes);
      setIsEnabled(true);
      setSetup(null);
      setCode("");
      setMessage(
        "MFA is enabled and all sessions were signed out. Save these recovery codes now; they will not be shown again.",
      );
    } catch {
      setHasError(true);
      setMessage("We could not reach the account service. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="mfa-title" className="mfa-enrollment">
      <h2 id="mfa-title">Authenticator sign-in</h2>
      {isEnabled ? (
        <p className="login-status" role="status">
          Authenticator MFA is enabled for this account.
        </p>
      ) : setup ? (
        <>
          <p className="login-status">
            Scan the setup link with an authenticator app, or enter this secret
            manually:
          </p>
          <a className="mfa-setup-link" href={setup.provisioningUri}>
            Open in authenticator app
          </a>
          <p className="mfa-secret">
            <code>{setup.secret}</code>
          </p>
          <form
            aria-describedby="mfa-enrollment-status"
            className="login-form"
            onSubmit={completeEnrollment}
          >
            <label htmlFor="mfa-enrollment-code">Authenticator code</label>
            <input
              autoComplete="one-time-code"
              disabled={isSubmitting}
              id="mfa-enrollment-code"
              maxLength={6}
              minLength={6}
              onChange={(event) => setCode(event.target.value)}
              pattern="[0-9]{6}"
              required
              type="text"
              value={code}
            />
            <button
              className="button button-primary login-submit"
              disabled={isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Verifying…" : "Enable MFA"}
            </button>
          </form>
        </>
      ) : (
        <form
          aria-describedby="mfa-enrollment-status"
          className="login-form"
          onSubmit={startEnrollment}
        >
          <p className="login-status">
            Protect sign-in with a time-based authenticator and one-time
            recovery codes.
          </p>
          <label htmlFor="mfa-current-password">Current password</label>
          <input
            autoComplete="current-password"
            disabled={isSubmitting}
            id="mfa-current-password"
            maxLength={256}
            minLength={15}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            type="password"
            value={currentPassword}
          />
          <button
            className="button button-primary login-submit"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Preparing…" : "Set up authenticator MFA"}
          </button>
        </form>
      )}
      {recoveryCodes.length > 0 ? (
        <>
          <div aria-label="One-time recovery codes" className="mfa-recovery-codes">
            <p>Store these codes somewhere safe and private.</p>
            <ul>
              {recoveryCodes.map((recoveryCode) => (
                <li key={recoveryCode}>
                  <code>{recoveryCode}</code>
                </li>
              ))}
            </ul>
          </div>
          <button
            className="button button-primary login-submit"
            onClick={() => window.location.reload()}
            type="button"
          >
            I saved my codes—continue to sign in
          </button>
        </>
      ) : null}
      {message ? (
        <p
          className="login-status"
          id="mfa-enrollment-status"
          role={hasError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
