"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { MfaEnrollment } from "./mfa-enrollment";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type AuthenticatedAccount = {
  id: string;
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
};

type SessionResponse = {
  account: AuthenticatedAccount;
  csrfToken: string;
  absoluteExpiresAt: string;
};

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [loginChallenge, setLoginChallenge] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [account, setAccount] = useState<AuthenticatedAccount | null>(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/v1/auth/session`, {
      credentials: "include",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as SessionResponse;
      })
      .then((session) => {
        if (active && session) {
          setAccount(session.account);
          setCsrfToken(session.csrfToken);
        }
      })
      .catch(() => {
        if (active) {
          setMessage(
            "We could not check your sign-in status. You can still try signing in.",
          );
          setHasError(true);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);

    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (response.status === 401) {
        setHasError(true);
        setMessage("The email address or password is not correct.");
        return;
      }
      if (response.status === 403) {
        // DEC-095: only returned when the password was correct.
        const body = (await response.json().catch(() => null)) as {
          code?: string;
          verificationEmailSent?: boolean;
        } | null;
        if (body?.code === "EMAIL_NOT_VERIFIED") {
          setHasError(true);
          setPassword("");
          setMessage(
            body.verificationEmailSent
              ? "Your email address is not verified yet. We sent you a new verification link; open it, then sign in. Check your spam folder if it does not arrive."
              : "Your email address is not verified yet. Open the verification link we sent you, then sign in. If you cannot find it, wait a few minutes and sign in again to get a new one.",
          );
          return;
        }
        setHasError(true);
        setMessage("Sign-in is temporarily unavailable. Please try again later.");
        return;
      }
      if (response.status === 429) {
        setHasError(true);
        setMessage("Too many sign-in attempts. Please wait before trying again.");
        return;
      }
      if (!response.ok) {
        setHasError(true);
        setMessage("Sign-in is temporarily unavailable. Please try again later.");
        return;
      }

      const result = (await response.json()) as {
        csrfToken?: string;
        mfaRequired?: boolean;
        challengeToken?: string;
      };
      if (result.mfaRequired && result.challengeToken) {
        setLoginChallenge(result.challengeToken);
        setPassword("");
        setMfaCode("");
        setMessage("Enter an authenticator code or a one-time recovery code.");
        return;
      }
      if (!result.csrfToken) {
        setHasError(true);
        setMessage("Sign-in could not be confirmed. Please try again.");
        return;
      }
      await finishSignIn(result.csrfToken);
    } catch {
      setHasError(true);
      setMessage("We could not reach the sign-in service. Please try again later.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitMfaLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loginChallenge) return;
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/login/mfa`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeToken: loginChallenge,
          code: mfaCode,
        }),
      });
      if (response.status === 401) {
        setHasError(true);
        setMessage("That authenticator or recovery code is not valid.");
        return;
      }
      if (response.status === 429) {
        setHasError(true);
        setMessage("Too many verification attempts. Please wait before trying again.");
        return;
      }
      if (!response.ok) {
        setHasError(true);
        setMessage("MFA verification is temporarily unavailable.");
        return;
      }
      const result = (await response.json()) as { csrfToken?: string };
      if (!result.csrfToken) {
        setHasError(true);
        setMessage("Sign-in could not be confirmed. Please try again.");
        return;
      }
      await finishSignIn(result.csrfToken);
    } catch {
      setHasError(true);
      setMessage("We could not reach the sign-in service. Please try again later.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function finishSignIn(token: string) {
    setCsrfToken(token);
    const sessionResponse = await fetch(
      `${API_BASE_URL}/api/v1/auth/session`,
      { credentials: "include" },
    );
    if (!sessionResponse.ok) {
      setHasError(true);
      setMessage("Sign-in could not be confirmed. Please try again.");
      return;
    }
    const session = (await sessionResponse.json()) as SessionResponse;
    setAccount(session.account);
    setEmail(session.account.email);
    setPassword("");
    setMfaCode("");
    setLoginChallenge("");
    setMessage("You are signed in. Choose an authorized organization to continue.");
  }

  async function submitLogout() {
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (!response.ok) {
        setHasError(true);
        setMessage("We could not sign you out. Please try again.");
        return;
      }
      setAccount(null);
      setCsrfToken("");
      setPassword("");
      window.sessionStorage.removeItem("church-erp.activeOrganizationId");
      setMessage("You have been signed out.");
    } catch {
      setHasError(true);
      setMessage("We could not reach the sign-in service. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/email-change/request`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({ newEmail, currentPassword: password }),
        },
      );
      if (response.status === 401) {
        setHasError(true);
        setMessage("The current password is not correct.");
      } else if (response.status === 429) {
        setHasError(true);
        setMessage("Too many requests. Please wait before trying again.");
      } else if (!response.ok) {
        setHasError(true);
        setMessage("We could not request an email change. Please try again later.");
      } else {
        const result = (await response.json()) as { message: string };
        setMessage(result.message);
        setPassword("");
      }
    } catch {
      setHasError(true);
      setMessage("We could not reach the account service. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (account) {
    return (
      <>
        <p className="login-intro">
          Signed in as <strong>{account.email}</strong>.
        </p>
        <Link className="button button-primary login-submit" href="/organizations">
          Open organization workspace
        </Link>
        <form
          aria-describedby="email-change-status"
          className="login-form"
          onSubmit={submitEmailChange}
        >
          <label htmlFor="new-email">New email address</label>
          <input
            autoComplete="email"
            disabled={isSubmitting}
            id="new-email"
            maxLength={254}
            onChange={(event) => setNewEmail(event.target.value)}
            required
            type="email"
            value={newEmail}
          />
          <label htmlFor="current-password">Current password</label>
          <input
            autoComplete="current-password"
            disabled={isSubmitting}
            id="current-password"
            maxLength={256}
            minLength={15}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
          <button
            className="button button-primary login-submit"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Sending…" : "Verify new email"}
          </button>
        </form>
        <MfaEnrollment csrfToken={csrfToken} enabled={account.mfaEnabled} />
        {message ? (
          <p
            className="login-status"
            id="email-change-status"
            role={hasError ? "alert" : "status"}
          >
            {message}
          </p>
        ) : null}
        <button
          className="button button-primary login-submit"
          disabled={isSubmitting}
          onClick={submitLogout}
          type="button"
        >
          {isSubmitting ? "Signing out…" : "Sign out"}
        </button>
      </>
    );
  }

  return (
    <>
      <form
        aria-describedby="login-status"
        className="login-form"
        onSubmit={loginChallenge ? submitMfaLogin : submitLogin}
      >
        {loginChallenge ? (
          <>
            <label htmlFor="mfa-login-code">Authenticator or recovery code</label>
            <input
              autoComplete="one-time-code"
              disabled={isLoading || isSubmitting}
              id="mfa-login-code"
              maxLength={40}
              onChange={(event) => setMfaCode(event.target.value)}
              required
              type="text"
              value={mfaCode}
            />
            <button
              className="button button-primary login-submit"
              disabled={isLoading || isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Verifying…" : "Verify and sign in"}
            </button>
            <button
              className="button login-submit"
              disabled={isSubmitting}
              onClick={() => {
                setLoginChallenge("");
                setMfaCode("");
                setMessage("");
              }}
              type="button"
            >
              Return to password sign-in
            </button>
          </>
        ) : (
          <>
            <label htmlFor="email">Email address</label>
            <input
              autoComplete="email"
              disabled={isLoading || isSubmitting}
              id="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.org"
              required
              type="email"
              value={email}
            />
            <label htmlFor="password">Password</label>
            <input
              autoComplete="current-password"
              disabled={isLoading || isSubmitting}
              id="password"
              maxLength={256}
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              required
              type="password"
              value={password}
            />
            <button
              className="button button-primary login-submit"
              disabled={isLoading || isSubmitting}
              type="submit"
            >
              {isLoading
                ? "Checking session…"
                : isSubmitting
                  ? "Signing in…"
                  : "Sign in"}
            </button>
          </>
        )}
      </form>
      {message ? (
        <p
          className="login-status"
          id="login-status"
          role={hasError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </>
  );
}
