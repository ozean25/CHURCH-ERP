"use client";

import Link from "next/link";
import { BREACHED_PASSWORD_MESSAGE, PasswordHint } from "@/components/password-hint";
import { PasswordInput } from "@/components/password-input";
import { FormEvent, useState } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function RegistrationRequestForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationRequested, setVerificationRequested] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  async function submitRegistrationRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    setMessage("");
    setHasError(false);

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/registration/request`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        },
      );

      if (response.status === 202) {
        setVerificationRequested(true);
        setMessage(
          "If this address can be registered, we sent a verification link. Check your inbox and spam folder, then verify your email before signing in.",
        );
        setPassword("");
        setPasswordConfirmation("");
      } else if (response.status === 400) {
        const body = (await response.json().catch(() => null)) as { code?: string } | null;
        setHasError(true);
        setMessage(
          body?.code === "PASSWORD_BREACHED"
            ? BREACHED_PASSWORD_MESSAGE
            : "Check the email address and use a password of at least 15 characters.",
        );
      } else if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
      } else {
        setHasError(true);
        setMessage(
          "We could not send a verification email right now. Please try again later.",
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
    <>
      {verificationRequested ? (
        <section aria-labelledby="registration-confirmation-title">
          <h2
            className="registration-confirmation-title"
            id="registration-confirmation-title"
          >
            Registration request received
          </h2>
          <p className="login-status" role="status">
            {message}
          </p>
          <ol className="registration-next-steps">
            <li>
              Open the verification email and select its verification link.
            </li>
            <li>
              The link expires after 30 minutes. If it has expired, sign in
              with your email and password and we will send a new one.
            </li>
            <li>After verification, return here and sign in.</li>
          </ol>
          <Link className="button button-primary login-submit" href="/login">
            Continue to sign in after verification
          </Link>
        </section>
      ) : (
        <form
          aria-describedby="registration-status"
          className="login-form"
          onSubmit={submitRegistrationRequest}
        >
          <label htmlFor="registration-email">Email address</label>
          <input
            autoComplete="username"
            disabled={isSubmitting}
            id="registration-email"
            maxLength={254}
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.org"
            required
            type="email"
            value={email}
          />
          <label htmlFor="registration-password">Password</label>
          <PasswordInput
            autoComplete="new-password"
            disabled={isSubmitting}
            aria-describedby="registration-password-hint"
            id="registration-password"
            maxLength={256}
            minLength={15}
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            value={password}
          />
          <PasswordHint id="registration-password-hint" value={password} />
          <label htmlFor="registration-password-confirmation">
            Confirm password
          </label>
          <PasswordInput
            autoComplete="new-password"
            disabled={isSubmitting}
            id="registration-password-confirmation"
            maxLength={256}
            minLength={15}
            onChange={(event) => setPasswordConfirmation(event.target.value)}
            required
            value={passwordConfirmation}
          />
          <button
            className="button button-primary login-submit"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Creating account…" : "Create account"}
          </button>
        </form>
      )}
      {message ? (
        verificationRequested ? null : (
          <p
            className="login-status"
            id="registration-status"
            role={hasError ? "alert" : "status"}
          >
            {message}
          </p>
        )
      ) : null}
    </>
  );
}
