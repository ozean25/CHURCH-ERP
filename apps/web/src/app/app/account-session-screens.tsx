"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signInPath } from "../auth-navigation";
import { useEffect, useState } from "react";
import {
  accountSessionError,
  getAccountSession,
  type AccountSession,
} from "./account-session-api";

export function useAccountSession() {
  const [refresh, setRefresh] = useState(0);
  const [response, setResponse] = useState<{
    key: number;
    session?: AccountSession;
    error?: string;
  } | null>(null);
  const currentResponse =
    response?.key === refresh ? response : null;

  useEffect(() => {
    const controller = new AbortController();
    void getAccountSession(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) {
          setResponse({ key: refresh, session });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResponse({
            key: refresh,
            error: accountSessionError(error),
          });
        }
      });

    return () => controller.abort();
  }, [refresh]);

  return {
    session: currentResponse?.session ?? null,
    error: currentResponse?.error ?? "",
    isLoading: !currentResponse,
    retry: () => setRefresh((current) => current + 1),
  };
}

export function AccountSessionState({
  isLoading,
  error,
  onRetry,
}: {
  isLoading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const pathname = usePathname();
  if (isLoading) {
    return <p className="workspace-loading" role="status">Loading account status…</p>;
  }
  if (!error) return null;

  return (
    <section className="workspace-panel workspace-empty-panel" role="alert">
      <span aria-hidden="true">!</span>
      <h2>Account details unavailable</h2>
      <p>{error}</p>
      {error.startsWith("Your sign-in has ended") ? (
        <Link className="workspace-primary-button" href={signInPath(pathname)}>
          Sign in
        </Link>
      ) : (
        <button
          className="workspace-select-button"
          onClick={onRetry}
          type="button"
        >
          Try again
        </button>
      )}
    </section>
  );
}

export function AccountProfileScreen() {
  const { session, error, isLoading, retry } = useAccountSession();

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">ACCOUNT</p>
          <h1>My profile</h1>
          <p className="workspace-page-description">
            Account details and verification status for your signed-in account.
          </p>
        </div>
        <Link className="workspace-primary-button" href="/app/security">
          Account security
        </Link>
      </div>
      <div className="workspace-section-caption">
        <span>Personal account</span>
        <span>Only your authenticated account details are shown</span>
      </div>
      <AccountSessionState
        error={error}
        isLoading={isLoading}
        onRetry={retry}
      />
      {session ? (
        <section className="workspace-panel workspace-account-card">
          <div className="workspace-account-profile-heading">
            <span aria-hidden="true" className="workspace-account-profile-avatar">
              {session.email.charAt(0).toUpperCase()}
            </span>
            <div>
              <h2>{session.email}</h2>
              <p>Signed-in account</p>
            </div>
            <span className="workspace-status">
              {session.emailVerified ? "Verified" : "Unverified"}
            </span>
          </div>
          <dl className="workspace-settings-list">
            <div>
              <dt>Email address</dt>
              <dd>{session.email}</dd>
            </div>
            <div>
              <dt>Email verification</dt>
              <dd>{session.emailVerified ? "Verified" : "Unverified"}</dd>
            </div>
          </dl>
          <div className="workspace-inline-notice">
            <strong>Profile scope</strong>
            <span>
              Phone, language, and time-zone preferences are not available from
              the account session service.
            </span>
          </div>
        </section>
      ) : null}
    </>
  );
}
