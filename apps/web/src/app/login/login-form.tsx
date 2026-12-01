"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { PasswordInput } from "@/components/password-input";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "../auth-navigation";
import { announceAuthChange } from "../session-guard";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Read once: these come from the link that brought the person here.
  const [destination] = useState(
    () => safeNextPath(searchParams.get("next")) ?? DEFAULT_SIGNED_IN_PATH,
  );
  const [arrivalNotice] = useState(() =>
    searchParams.get("reason") === "signed-out"
      ? "You have been signed out."
      : safeNextPath(searchParams.get("next"))
        ? "Sign in to continue."
        : "",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [loginChallenge, setLoginChallenge] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);
  const mfaInputRef = useRef<HTMLInputElement>(null);

  // Someone already signed in goes straight on.
  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/v1/auth/session`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((response) => {
        if (active && response.ok) router.replace(destination);
        else if (active) setIsLoading(false);
      })
      .catch(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [destination, router]);

  useEffect(() => {
    if (loginChallenge) mfaInputRef.current?.focus();
  }, [loginChallenge]);

  function fail(text: string) {
    setHasError(true);
    setMessage(text);
  }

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
        fail("The email address or password is not correct.");
        return;
      }
      if (response.status === 403) {
        // DEC-095: only returned when the password was correct.
        const body = (await response.json().catch(() => null)) as {
          code?: string;
          verificationEmailSent?: boolean;
        } | null;
        if (body?.code === "EMAIL_NOT_VERIFIED") {
          setPassword("");
          fail(
            body.verificationEmailSent
              ? "Your email address is not verified yet. We sent you a new verification link; open it, then sign in. Check your spam folder if it does not arrive."
              : "Your email address is not verified yet. Open the verification link we sent you, then sign in. If you cannot find it, wait a few minutes and sign in again to get a new one.",
          );
          return;
        }
        fail("Sign-in is temporarily unavailable. Please try again later.");
        return;
      }
      if (response.status === 429) {
        fail("Too many sign-in attempts. Please wait a few minutes before trying again.");
        return;
      }
      if (!response.ok) {
        fail("Sign-in is temporarily unavailable. Please try again later.");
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
        setMessage("Enter the six-digit code from your authenticator app, or one of your recovery codes.");
        return;
      }
      if (!result.csrfToken) {
        fail("Sign-in could not be confirmed. Please try again.");
        return;
      }
      announceAuthChange("signed-in");
      router.replace(destination);
    } catch {
      fail("We could not reach the sign-in service. Check your connection and try again.");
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
          // Codes are often copied with spaces ("123 456").
          code: mfaCode.trim().replace(/\s+/g, ""),
        }),
      });
      if (response.status === 401) {
        fail("That code is not valid. Codes change every 30 seconds; try the current one.");
        return;
      }
      if (response.status === 429) {
        fail("Too many codes were tried. Please wait 15 minutes before trying again.");
        return;
      }
      if (!response.ok) {
        fail("Verification is temporarily unavailable. Please try again later.");
        return;
      }
      const result = (await response.json()) as { csrfToken?: string };
      if (!result.csrfToken) {
        fail("Sign-in could not be confirmed. Please try again.");
        return;
      }
      announceAuthChange("signed-in");
      router.replace(destination);
    } catch {
      fail("We could not reach the sign-in service. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const status = message || arrivalNotice;

  return (
    <>
      {status ? (
        <p
          className="login-status"
          id="login-status"
          role={hasError ? "alert" : "status"}
        >
          {status}
        </p>
      ) : null}
      <form
        aria-describedby={status ? "login-status" : undefined}
        className="login-form"
        onSubmit={loginChallenge ? submitMfaLogin : submitLogin}
      >
        {loginChallenge ? (
          <>
            <label htmlFor="mfa-login-code">Authenticator or recovery code</label>
            <input
              autoComplete="one-time-code"
              disabled={isSubmitting}
              id="mfa-login-code"
              maxLength={40}
              onChange={(event) => setMfaCode(event.target.value)}
              ref={mfaInputRef}
              required
              spellCheck={false}
              type="text"
              value={mfaCode}
            />
            <button
              className="button button-primary login-submit"
              disabled={isSubmitting}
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
                setHasError(false);
              }}
              type="button"
            >
              Use a different account
            </button>
          </>
        ) : (
          <>
            <label htmlFor="email">Email address</label>
            <input
              autoComplete="username"
              disabled={isLoading || isSubmitting}
              id="email"
              inputMode="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.org"
              required
              spellCheck={false}
              type="email"
              value={email}
            />
            <label htmlFor="password">Password</label>
            <PasswordInput
              autoComplete="current-password"
              disabled={isLoading || isSubmitting}
              id="password"
              maxLength={256}
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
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
    </>
  );
}
