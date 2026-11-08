"use client";

import { FormEvent, useState } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function PasswordRecoveryRequestForm() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/password-recovery/request`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        },
      );
      if (response.status === 202) {
        setMessage(
          "If an active account uses this address, a password recovery email will be sent.",
        );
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
    <>
      <form
        aria-describedby="recovery-request-status"
        className="login-form"
        onSubmit={submitRequest}
      >
        <label htmlFor="recovery-email">Email address</label>
        <input
          autoComplete="email"
          id="recovery-email"
          maxLength={254}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.org"
          required
          type="email"
          value={email}
        />
        <button
          className="button button-primary login-submit"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? "Sending…" : "Send recovery link"}
        </button>
      </form>
      {message ? (
        <p
          className="login-status"
          id="recovery-request-status"
          role={hasError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </>
  );
}
