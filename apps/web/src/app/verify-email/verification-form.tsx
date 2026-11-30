"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Brand, BrandMark } from "@/components/brand";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function EmailVerificationForm() {
  const searchParams = useSearchParams();
  // Read once: removing the token from the address bar below updates
  // useSearchParams, so the token must not be re-read from it afterwards.
  const [token] = useState(() => searchParams.get("token") ?? "");
  const [linkUnusable, setLinkUnusable] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationFinished, setVerificationFinished] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (token) {
      window.history.replaceState(null, "", "/verify-email");
    }
  }, [token]);

  async function verifyEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/registration/complete`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        },
      );

      if (response.ok) {
        setVerificationFinished(true);
        setMessage("Your email is verified. You can sign in now.");
      } else if (response.status === 400) {
        setLinkUnusable(true);
        setHasError(true);
        setMessage(
          "This link is invalid, has expired or has already been used. Sign in with your email and password and we will send you a new verification link.",
        );
      } else if (response.status === 429) {
        setHasError(true);
        setMessage("Too many verification attempts. Please wait before trying again.");
      } else {
        setHasError(true);
        setMessage(
          "We could not verify your email right now. Request a new verification link and try again.",
        );
      }
    } catch {
      setHasError(true);
      setMessage(
        "We could not reach the verification service. Please try again later.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section aria-labelledby="verification-title" className="login-panel">
        <div className="login-brand-row">
          <Brand />
          <Link className="login-home-link" href="/">
            Back to home
          </Link>
        </div>
        <div className="login-content">
          <p className="section-kicker">EMAIL VERIFICATION</p>
          <h1 id="verification-title">Verify your email address</h1>
          {TOKEN_PATTERN.test(token) ? (
            <>
              <p className="login-intro">
                Confirm this email address to activate sign-in. Your password
                is already set; verification does not grant church access.
              </p>
              {verificationFinished ? (
                <>
                  <p className="login-status" role="status">
                    {message}
                  </p>
                  <Link
                    className="button button-primary login-submit"
                    href="/login"
                  >
                    Go to sign in
                  </Link>
                </>
              ) : linkUnusable ? (
                <>
                  <p className="login-status" id="verification-status" role="alert">
                    {message}
                  </p>
                  <Link className="button button-primary login-submit" href="/login">
                    Go to sign in
                  </Link>
                </>
              ) : (
                <>
                  <form
                    aria-describedby="verification-status"
                    className="login-form"
                    onSubmit={verifyEmail}
                  >
                    <button
                      className="button button-primary login-submit"
                      disabled={isSubmitting}
                      type="submit"
                    >
                      {isSubmitting ? "Verifying…" : "Verify email"}
                    </button>
                  </form>
                  {message ? (
                    <p
                      className="login-status"
                      id="verification-status"
                      role={hasError ? "alert" : "status"}
                    >
                      {message}
                    </p>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <>
              <p className="login-intro">
                This verification link is missing or malformed. Request a new
                link to continue.
              </p>
              <Link className="button button-primary login-submit" href="/register">
                Return to registration
              </Link>
            </>
          )}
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
