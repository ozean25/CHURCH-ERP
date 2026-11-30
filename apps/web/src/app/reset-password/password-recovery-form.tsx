"use client";

import Link from "next/link";
import { BREACHED_PASSWORD_MESSAGE, PasswordHint } from "@/components/password-hint";
import { PasswordInput } from "@/components/password-input";
import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Brand } from "@/components/brand";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function PasswordRecoveryForm() {
  const searchParams = useSearchParams();
  // Read once: removing the token from the address bar below updates
  // useSearchParams, so the token must not be re-read from it afterwards.
  const [token] = useState(() => searchParams.get("token") ?? "");
  const [outcome, setOutcome] = useState<"updated" | "unusable" | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (token) window.history.replaceState(null, "", "/reset-password");
  }, [token]);

  async function submitReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setHasError(false);
    const passwordLength = Array.from(password).length;
    if (passwordLength < 15 || passwordLength > 256) {
      setHasError(true);
      setMessage("Use a password between 15 and 256 characters.");
      return;
    }
    if (password !== confirmation) {
      setHasError(true);
      setMessage("The passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/password-recovery/complete`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, password }),
        },
      );
      if (response.ok) {
        setOutcome("updated");
        setMessage(
          "Your password has been updated and every active session has been signed out. Sign in with your new password.",
        );
        setPassword("");
        setConfirmation("");
      } else if (
        response.status === 400 &&
        ((await response.clone().json().catch(() => null)) as { code?: string } | null)?.code ===
          "PASSWORD_BREACHED"
      ) {
        // The link is still valid: let them choose another password.
        setHasError(true);
        setMessage(BREACHED_PASSWORD_MESSAGE);
        setPassword("");
        setConfirmation("");
      } else if (response.status === 400) {
        setOutcome("unusable");
        setHasError(true);
        setMessage("This link is invalid, has expired or has already been used. Request a new one.");
        setPassword("");
        setConfirmation("");
      } else if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
      } else {
        setHasError(true);
        setMessage("Password recovery is temporarily unavailable.");
      }
    } catch {
      setHasError(true);
      setMessage("We could not reach the recovery service. Please try again later.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section aria-labelledby="reset-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/login">
            Back to sign in
          </Link>
        </div>
        <div className="login-content">
          <p className="section-kicker">ACCOUNT RECOVERY</p>
          <h1 id="reset-title">Choose a new password</h1>
          {outcome ? (
            <>
              <p
                className="login-status"
                id="password-recovery-status"
                role={outcome === "updated" ? "status" : "alert"}
              >
                {message}
              </p>
              <Link
                className="button button-primary login-submit"
                href={outcome === "updated" ? "/login" : "/forgot-password"}
              >
                {outcome === "updated" ? "Go to sign in" : "Request a new link"}
              </Link>
            </>
          ) : TOKEN_PATTERN.test(token) ? (
            <>
              <p className="login-intro">
                Use a new password between 15 and 256 characters. This will
                sign out all active sessions.
              </p>
              <form
                aria-describedby="password-recovery-status"
                className="login-form"
                onSubmit={submitReset}
              >
                <label htmlFor="recovery-password">New password</label>
                <PasswordInput
                  autoComplete="new-password"
                  aria-describedby="recovery-password-hint"
                  id="recovery-password"
                  maxLength={256}
                  minLength={15}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  value={password}
                />
                <PasswordHint id="recovery-password-hint" value={password} />
                <label htmlFor="recovery-password-confirmation">
                  Confirm new password
                </label>
                <PasswordInput
                  autoComplete="new-password"
                  id="recovery-password-confirmation"
                  maxLength={256}
                  minLength={15}
                  onChange={(event) => setConfirmation(event.target.value)}
                  required
                  value={confirmation}
                />
                <button
                  className="button button-primary login-submit"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Updating…" : "Update password"}
                </button>
              </form>
              {message ? (
                <p
                  className="login-status"
                  id="password-recovery-status"
                  role={hasError ? "alert" : "status"}
                >
                  {message}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p className="login-intro">
                This recovery link is missing or malformed. Request a new one
                to continue.
              </p>
              <Link
                className="button button-primary login-submit"
                href="/forgot-password"
              >
                Request a new link
              </Link>
            </>
          )}
        </div>
        <p className="login-footer">A clear foundation for church communities.</p>
      </section>
    </main>
  );
}
