"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  accountSessionError,
  formatSessionExpiry,
  getAccountSession,
  type AccountSession,
} from "./account-session-api";

function useAccountSession() {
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

function AccountSessionState({
  isLoading,
  error,
  onRetry,
}: {
  isLoading: boolean;
  error: string;
  onRetry: () => void;
}) {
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
        <Link className="workspace-primary-button" href="/login">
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
        <Link className="workspace-primary-button" href="/login">
          Manage account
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

export function AccountSecurityScreen() {
  const { session, error, isLoading, retry } = useAccountSession();

  return (
    <>
      <div className="workspace-page-heading">
        <div>
          <p className="workspace-eyebrow">ACCOUNT</p>
          <h1>Account security</h1>
          <p className="workspace-page-description">
            Current sign-in protections for your account.
          </p>
        </div>
        <Link className="workspace-primary-button" href="/login">
          Manage security
        </Link>
      </div>
      <div className="workspace-section-caption">
        <span>Authenticated account status</span>
        <span>Session-bound and not cached in browser storage</span>
      </div>
      <AccountSessionState
        error={error}
        isLoading={isLoading}
        onRetry={retry}
      />
      {session ? (
        <>
          <section className="workspace-panel workspace-security-panel">
            <div className="workspace-security-heading">
              <span aria-hidden="true" className="workspace-security-symbol">
                ⌑
              </span>
              <div>
                <h2>Sign-in protection</h2>
                <p>{session.email}</p>
              </div>
              <span className="workspace-status">Session active</span>
            </div>
            <div className="workspace-security-row">
              <div>
                <strong>Authenticator MFA</strong>
                <p>
                  {session.mfaEnabled
                    ? "An authenticator is enabled for this account."
                    : "No authenticator is enabled for this account."}
                </p>
              </div>
              <Link className="workspace-select-button" href="/login">
                Manage MFA
              </Link>
            </div>
            <div className="workspace-security-row">
              <div>
                <strong>Current session</strong>
                <p>
                  Idle expiry: {formatSessionExpiry(session.idleExpiresAt)}
                  <br />
                  Absolute expiry: {formatSessionExpiry(session.absoluteExpiresAt)}
                </p>
              </div>
              <Link className="workspace-select-button" href="/login">
                Manage account
              </Link>
            </div>
            <div className="workspace-security-row">
              <div>
                <strong>Other sessions</strong>
                <p>
                  Listing or remotely revoking other sessions is not available.
                </p>
              </div>
            </div>
          </section>
          <div className="workspace-inline-notice">
            <strong>MFA enforcement boundary</strong>
            <span>
              This reports enrollment status only. Enforcement for privileged
              organization roles remains pending role-policy implementation.
            </span>
          </div>
        </>
      ) : null}
    </>
  );
}
