"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Brand } from "@/components/brand";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export default function VerifyEmailChangePage() {
  return (
    <Suspense
      fallback={
        <main className="login-page">
          <section aria-live="polite" className="login-panel">
            <div className="login-content">Loading email confirmation…</div>
          </section>
        </main>
      }
    >
      <VerifyEmailChangeContent />
    </Suspense>
  );
}

/** An outcome to show as-is; anything else is a network failure. */
class ConfirmationError extends Error {}

function VerifyEmailChangeContent() {
  const searchParams = useSearchParams();
  // Read once: removing the token from the address bar below updates
  // useSearchParams, so the token must not be re-read from it afterwards.
  const [token] = useState(() => searchParams.get("token") ?? "");
  const isValidToken = TOKEN_PATTERN.test(token);
  const [message, setMessage] = useState("Confirming your email change…");
  const [hasError, setHasError] = useState(false);
  // The link is single-use: send it once, even when development mode runs
  // effects twice.
  const submitted = useRef(false);

  useEffect(() => {
    if (token) window.history.replaceState(null, "", "/verify-email-change");
    if (!isValidToken || submitted.current) return;
    submitted.current = true;

    fetch(`${API_BASE_URL}/api/v1/auth/email-change/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (response.status === 400) {
          throw new ConfirmationError(
            "This link is invalid, has expired or has already been used. Sign in and request the email change again.",
          );
        }
        if (!response.ok) {
          throw new ConfirmationError("We could not confirm this email change. Request a new link and try again.");
        }
        return response.json() as Promise<{ message?: string }>;
      })
      .then((result) => {
        setMessage(result.message ?? "Your email address has been updated.");
      })
      .catch((error: unknown) => {
        setMessage(
          error instanceof ConfirmationError
            ? error.message
            : "We could not reach the account service. Please try again.",
        );
        setHasError(true);
      });
  }, [isValidToken, token]);

  return (
    <main className="login-page">
      <section aria-labelledby="email-change-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/login">
            Sign in
          </Link>
        </div>
        <div className="login-content">
          <p className="section-kicker">EMAIL CHANGE</p>
          <h1 id="email-change-title">Confirm your new email</h1>
          <p
            className="login-status"
            role={hasError || !isValidToken ? "alert" : "status"}
          >
            {isValidToken
              ? message
              : "This email change link is missing or malformed."}
          </p>
          {isValidToken && !hasError ? (
            <p className="login-intro">
              Confirmation signs out active sessions. Sign in again using your
              new email address.
            </p>
          ) : null}
          <Link className="button button-primary login-submit" href="/login">
            Continue to sign in
          </Link>
        </div>
        <p className="login-footer">A clear foundation for church communities.</p>
      </section>
    </main>
  );
}
