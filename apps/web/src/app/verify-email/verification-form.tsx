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
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (token) {
      window.history.replaceState(null, "", "/verify-email");
    }
  }, [token]);

  async function completeRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setHasError(false);

    const passwordLength = Array.from(password).length;
    if (passwordLength < 15 || passwordLength > 256) {
      setHasError(true);
      setMessage("Use a password between 15 and 256 characters.");
      return;
    }
    if (password !== passwordConfirmation) {
      setHasError(true);
      setMessage("The passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/registration/complete`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, password }),
        },
      );

      if (response.ok) {
        setMessage(
          "If the verification link is valid, registration has been completed. You can sign in when authentication is available.",
        );
        setPassword("");
        setPasswordConfirmation("");
      } else if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
      } else {
        setHasError(true);
        setMessage(
          "We could not complete registration right now. Please try again later.",
        );
      }
    } catch {
      setHasError(true);
      setMessage(
        "We could not reach the registration service. Please try again later.",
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
          <h1 id="verification-title">Finish creating your account</h1>
          {TOKEN_PATTERN.test(token) ? (
            <>
              <p className="login-intro">
                Choose a password to complete email verification. Your account
                will not have church or organization access yet.
              </p>
              <form
                aria-describedby="verification-status"
                className="login-form"
                onSubmit={completeRegistration}
              >
                <label htmlFor="registration-password">Password</label>
                <input
                  autoComplete="new-password"
                  id="registration-password"
                  maxLength={256}
                  minLength={15}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
                <label htmlFor="registration-password-confirmation">
                  Confirm password
                </label>
                <input
                  autoComplete="new-password"
                  id="registration-password-confirmation"
                  maxLength={256}
                  minLength={15}
                  onChange={(event) =>
                    setPasswordConfirmation(event.target.value)
                  }
                  required
                  type="password"
                  value={passwordConfirmation}
                />
                <button
                  className="button button-primary login-submit"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Completing…" : "Verify and create account"}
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
          ) : (
            <>
              <p className="login-intro">
                This verification link is missing or malformed. Request a new
                link to continue.
              </p>
              <Link className="button button-primary login-submit" href="/register">
                Request another link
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
