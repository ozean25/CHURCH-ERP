"use client";

import { FormEvent, useState } from "react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function RegistrationRequestForm() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);

  async function submitRegistrationRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    setHasError(false);

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/auth/registration/request`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        },
      );

      if (response.status === 202) {
        setMessage(
          "If this address can be used to create an account, a verification email will be sent.",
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
      <form
        aria-describedby="registration-status"
        className="login-form"
        onSubmit={submitRegistrationRequest}
      >
        <label htmlFor="registration-email">Email address</label>
        <input
          autoComplete="email"
          id="registration-email"
          maxLength={254}
          name="email"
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
          {isSubmitting ? "Sending…" : "Send verification link"}
        </button>
      </form>
      {message ? (
        <p
          className="login-status"
          id="registration-status"
          role={hasError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </>
  );
}
