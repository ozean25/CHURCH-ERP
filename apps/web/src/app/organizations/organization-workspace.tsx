"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { signInPath } from "../auth-navigation";
import { useSignedOutElsewhere } from "../session-guard";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const ACTIVE_ORGANIZATION_KEY = "church-erp.activeOrganizationId";

type Organization = {
  id: string;
  tenantId: string;
  name: string;
  type: string;
  status: string;
  timezone: string;
  role: string;
};

type Tenant = {
  id: string;
  name: string;
  status: string;
};

type VerifiedOrganization = {
  organizationId: string;
  selectionAttempt: number;
  role: string;
  /** Present only when the verified role includes organization.read. */
  tenant: Tenant | null;
};

type OrganizationContext = {
  role: string;
  permissions: string[];
};

const ORGANIZATION_READ_PERMISSION = "organization.read";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseOrganization(value: unknown): Organization {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.tenantId !== "string" ||
    typeof value.name !== "string" ||
    typeof value.type !== "string" ||
    typeof value.status !== "string" ||
    typeof value.timezone !== "string" ||
    typeof value.role !== "string"
  ) {
    throw new Error("The organization response was invalid.");
  }

  return {
    id: value.id,
    tenantId: value.tenantId,
    name: value.name,
    type: value.type,
    status: value.status,
    timezone: value.timezone,
    role: value.role,
  };
}

function parseOrganizations(value: unknown): Organization[] {
  if (!Array.isArray(value)) {
    throw new Error("The organization response was invalid.");
  }
  return value.map(parseOrganization);
}

function parseTenant(value: unknown): Tenant {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.status !== "string"
  ) {
    throw new Error("The organization context response was invalid.");
  }

  return { id: value.id, name: value.name, status: value.status };
}

function parseOrganizationContext(
  value: unknown,
  expectedOrganizationId: string,
): OrganizationContext {
  if (
    !isRecord(value) ||
    !isRecord(value.organization) ||
    value.organization.id !== expectedOrganizationId ||
    typeof value.role !== "string" ||
    !Array.isArray(value.permissions) ||
    !value.permissions.every((permission) => typeof permission === "string")
  ) {
    throw new Error("The organization context response was invalid.");
  }

  return { role: value.role, permissions: value.permissions as string[] };
}

function getOrganizationInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join("");
}

function formatStatus(status: string) {
  return status.replaceAll("_", " ").toLowerCase();
}

export function OrganizationWorkspace() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  useSignedOutElsewhere();

  // Signed out (or the session ended): sign in, then come back here.
  useEffect(() => {
    if (isAuthenticated === false) router.replace(signInPath("/organizations"));
  }, [isAuthenticated, router]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");
  const [verifiedOrganization, setVerifiedOrganization] =
    useState<VerifiedOrganization | null>(null);
  const [selectionAttempt, setSelectionAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOrganizations() {
      setIsLoading(true);
      setLoadError("");
      setMessage("");
      setVerifiedOrganization(null);
      try {
        const sessionResponse = await fetch(
          `${API_BASE_URL}/api/v1/auth/session`,
          { credentials: "include", cache: "no-store", signal: controller.signal },
        );
        if (sessionResponse.status === 401) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          setIsAuthenticated(false);
          return;
        }
        if (!sessionResponse.ok) {
          throw new Error("We could not verify your sign-in.");
        }

        setIsAuthenticated(true);
        const organizationsResponse = await fetch(
          `${API_BASE_URL}/api/v1/tenants/available-organizations`,
          { credentials: "include", cache: "no-store", signal: controller.signal },
        );
        if (organizationsResponse.status === 401) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          setIsAuthenticated(false);
          return;
        }
        if (!organizationsResponse.ok) {
          throw new Error("We could not load your organizations.");
        }

        const availableOrganizations = parseOrganizations(
          await organizationsResponse.json(),
        );
        setOrganizations(availableOrganizations);

        const preferredOrganizationId = window.sessionStorage.getItem(
          ACTIVE_ORGANIZATION_KEY,
        );
        if (
          preferredOrganizationId &&
          availableOrganizations.some(
            (organization) => organization.id === preferredOrganizationId,
          )
        ) {
          setSelectedOrganizationId(preferredOrganizationId);
        }
      } catch {
        if (!controller.signal.aborted) {
          setLoadError("We could not load your organization access.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadOrganizations();
    return () => controller.abort();
  }, [loadAttempt]);

  useEffect(() => {
    if (!isAuthenticated || !selectedOrganizationId) {
      return;
    }

    const selectedOrganization = organizations.find(
      (item) => item.id === selectedOrganizationId,
    );
    if (!selectedOrganization) return;

    const controller = new AbortController();
    const organizationId = selectedOrganization.id;
    const attempt = selectionAttempt;

    /** Returns null when the session has ended (HTTP 401). */
    async function fetchForOrganization(path: string): Promise<unknown> {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        credentials: "include",
        cache: "no-store",
        headers: { "X-Organization-ID": organizationId },
        signal: controller.signal,
      });
      if (response.status === 401) {
        return null;
      }
      if (!response.ok) {
        throw new Error("This organization is no longer available to your account.");
      }
      return response.json();
    }

    function endSession() {
      window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
      setIsAuthenticated(false);
    }

    async function verifySelection() {
      try {
        // Any permitted role can confirm its own context; tenant details
        // additionally require organization.read.
        const contextPayload = await fetchForOrganization(
          "/api/v1/tenants/current/context",
        );
        if (contextPayload === null) {
          endSession();
          return;
        }
        const context = parseOrganizationContext(contextPayload, organizationId);

        let verifiedTenant: Tenant | null = null;
        if (context.permissions.includes(ORGANIZATION_READ_PERMISSION)) {
          const tenantPayload = await fetchForOrganization("/api/v1/tenants/current");
          if (tenantPayload === null) {
            endSession();
            return;
          }
          verifiedTenant = parseTenant(tenantPayload);
        }

        if (controller.signal.aborted) return;
        setVerifiedOrganization({
          organizationId,
          selectionAttempt: attempt,
          role: context.role,
          tenant: verifiedTenant,
        });
        window.sessionStorage.setItem(
          ACTIVE_ORGANIZATION_KEY,
          organizationId,
        );
      } catch {
        if (!controller.signal.aborted) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          setMessage(
            "We could not verify access to this organization. Choose it again to retry.",
          );
        }
      }
    }

    void verifySelection();
    return () => controller.abort();
  }, [
    isAuthenticated,
    organizations,
    selectedOrganizationId,
    selectionAttempt,
  ]);

  const selectedOrganization = organizations.find(
    (organization) => organization.id === selectedOrganizationId,
  );
  const verified =
    isAuthenticated &&
    verifiedOrganization?.organizationId === selectedOrganizationId &&
    verifiedOrganization.selectionAttempt === selectionAttempt
      ? verifiedOrganization
      : null;
  const tenant = verified?.tenant ?? null;

  return (
    <main className="organization-page">
      <header className="organization-header">
        <Brand />
        <Link className="login-home-link" href="/app/security">
          Account security
        </Link>
      </header>

      <section
        aria-labelledby="organization-title"
        aria-busy={
          isLoading ||
          Boolean(isAuthenticated && selectedOrganization && !verified && !message)
        }
        className="organization-content"
      >
        <p className="section-kicker">YOUR WORKSPACE</p>
        <h1 id="organization-title">Choose an organization</h1>
        <p className="organization-intro">
          Only organizations your account can access are listed. Your access
          is rechecked by the server before opening each workspace.
        </p>

        {isLoading ? (
          <div className="organization-loading" role="status">
            <span aria-hidden="true" className="organization-loading-mark" />
            <span>Checking your sign-in and organization access…</span>
          </div>
        ) : loadError ? (
          <div className="organization-empty" role="alert">
            <h2>Organization access unavailable</h2>
            <p>{loadError} Your access has not been confirmed.</p>
            <button
              className="button button-primary"
              onClick={() => {
                setIsLoading(true);
                setLoadAttempt((attempt) => attempt + 1);
              }}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : isAuthenticated === false ? (
          <div className="organization-empty">
            <span aria-hidden="true" className="organization-empty-mark">
              ↗
            </span>
            <h2>Your sign-in has ended</h2>
            <p>Sign in again to view the organizations your account can access.</p>
            <Link className="button button-primary" href="/login?next=%2Forganizations">
              Sign in
            </Link>
          </div>
        ) : (
          <>
            {message ? (
              <p className="organization-status" role="alert">
                {message}
              </p>
            ) : null}

            {organizations.length === 0 ? (
              <div className="organization-empty">
                <span aria-hidden="true" className="organization-empty-mark">
                  +
                </span>
                <h2>No organization access yet</h2>
                <p>
                  Your account is signed in, but it does not have an active
                  organization role or a linked church membership yet. Ask an
                  organization administrator to review your access.
                </p>
              </div>
            ) : (
              <div className="organization-layout">
                <aside aria-labelledby="organization-list-title" className="organization-selector">
                  <div className="organization-selector-heading">
                    <div>
                      <h2 id="organization-list-title">Your organizations</h2>
                      <p>Choose an organization to continue.</p>
                    </div>
                    <span aria-label={`${organizations.length} organizations`} className="organization-count">
                      {organizations.length}
                    </span>
                  </div>
                  <ul aria-label="Available organizations" className="organization-list">
                    {organizations.map((organization) => {
                      const isSelected =
                        selectedOrganizationId === organization.id;

                      return (
                        <li key={organization.id}>
                          <button
                            aria-pressed={isSelected}
                            className="organization-option"
                            onClick={() => {
                              setMessage("");
                              if (isSelected) {
                                setSelectionAttempt((attempt) => attempt + 1);
                                return;
                              }
                              setSelectedOrganizationId(organization.id);
                            }}
                            type="button"
                          >
                            <span aria-hidden="true" className="organization-avatar">
                              {getOrganizationInitials(organization.name)}
                            </span>
                            <span className="organization-option-copy">
                              <span className="organization-option-name">
                                {organization.name}
                              </span>
                              <span className="organization-option-meta">
                                {organization.type} · {formatStatus(organization.role)}
                              </span>
                            </span>
                            {isSelected ? (
                              <span className="organization-selected-label">
                                Selected
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="organization-selector-note">
                    Only organizations your account can access are shown.
                  </p>
                </aside>

                <section
                  aria-labelledby="selected-organization-title"
                  className="organization-details"
                  aria-live="polite"
                >
                  {selectedOrganization && verified ? (
                    <>
                      <div className="organization-details-heading">
                        <div>
                          <p className="section-kicker">ACTIVE ORGANIZATION</p>
                          <h2 id="selected-organization-title">
                            {selectedOrganization.name}
                          </h2>
                        </div>
                        <span className="organization-verified">
                          <span aria-hidden="true" />
                          Access verified
                        </span>
                      </div>
                      <dl>
                        <div>
                          <dt>Your role</dt>
                          <dd>{formatStatus(verified.role)}</dd>
                        </div>
                        <div>
                          <dt>Organization type</dt>
                          <dd>{selectedOrganization.type}</dd>
                        </div>
                        <div>
                          <dt>Time zone</dt>
                          <dd>{selectedOrganization.timezone}</dd>
                        </div>
                        {tenant ? (
                          <div>
                            <dt>Tenant</dt>
                            <dd>{tenant.name}</dd>
                          </div>
                        ) : null}
                        <div>
                          <dt>Organization status</dt>
                          <dd>{formatStatus(selectedOrganization.status)}</dd>
                        </div>
                        {tenant ? (
                          <div>
                            <dt>Tenant status</dt>
                            <dd>{formatStatus(tenant.status)}</dd>
                          </div>
                        ) : null}
                      </dl>
                      <div className="organization-boundary" role="status">
                        <span aria-hidden="true" className="organization-boundary-mark">
                          i
                        </span>
                        <p>
                          Access to this organization is verified. Each
                          workspace area checks your role again before showing
                          any information.
                        </p>
                      </div>
                      <Link className="button button-primary" href="/app">
                        Open workspace
                      </Link>
                    </>
                  ) : selectedOrganization ? (
                    <div className="organization-details-pending" role="status">
                      <span aria-hidden="true" className="organization-loading-mark" />
                      <div>
                        <h2>{selectedOrganization.name}</h2>
                        <p>
                          {message
                            ? "Access could not be verified. Select this organization to try again."
                            : "Verifying your organization access…"}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="organization-details-pending" role="status">
                      <span aria-hidden="true" className="organization-empty-mark">
                        ←
                      </span>
                      <div>
                        <h2>Select an organization</h2>
                        <p>
                          Choose an assigned organization to verify access and
                          view its workspace details.
                        </p>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
