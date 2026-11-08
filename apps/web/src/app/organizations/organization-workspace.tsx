"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";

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

export function OrganizationWorkspace() {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("");
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [isVerifyingSelection, setIsVerifyingSelection] = useState(false);
  const [selectionAttempt, setSelectionAttempt] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadOrganizations() {
      try {
        const sessionResponse = await fetch(
          `${API_BASE_URL}/api/v1/auth/session`,
          { credentials: "include", cache: "no-store", signal: controller.signal },
        );
        if (sessionResponse.status === 401) {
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
          setMessage("We could not load your organization access. Please try again.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadOrganizations();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !selectedOrganizationId) {
      setTenant(null);
      setIsVerifyingSelection(false);
      return;
    }

    const organization = organizations.find(
      (item) => item.id === selectedOrganizationId,
    );
    if (!organization) {
      setTenant(null);
      return;
    }

    const controller = new AbortController();
    setTenant(null);
    setMessage("");
    setIsVerifyingSelection(true);

    async function verifySelection() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/tenants/current`, {
          credentials: "include",
          cache: "no-store",
          headers: { "X-Organization-ID": organization.id },
          signal: controller.signal,
        });
        if (response.status === 401) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          setIsAuthenticated(false);
          return;
        }
        if (!response.ok) {
          throw new Error("This organization is no longer available to your account.");
        }

        const verifiedTenant = parseTenant(await response.json());
        if (controller.signal.aborted) return;
        setTenant(verifiedTenant);
        window.sessionStorage.setItem(
          ACTIVE_ORGANIZATION_KEY,
          organization.id,
        );
      } catch {
        if (!controller.signal.aborted) {
          window.sessionStorage.removeItem(ACTIVE_ORGANIZATION_KEY);
          setMessage(
            "We could not verify access to this organization. Choose it again to retry.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsVerifyingSelection(false);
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

  return (
    <main className="organization-page">
      <header className="organization-header">
        <Brand />
        <Link className="login-home-link" href="/login">
          Account and sign-in
        </Link>
      </header>

      <section
        aria-labelledby="organization-title"
        aria-busy={isLoading || isVerifyingSelection}
        className="organization-content"
      >
        <p className="section-kicker">YOUR WORKSPACE</p>
        <h1 id="organization-title">Choose an organization</h1>
        <p className="organization-intro">
          Only organizations assigned to your account are listed. Your access
          is rechecked by the server before opening each workspace.
        </p>

        {isLoading ? (
          <p className="organization-status" role="status">
            Checking your sign-in and organization access…
          </p>
        ) : isAuthenticated === false ? (
          <div className="organization-empty">
            <p>Your sign-in has ended. Sign in to view your organization access.</p>
            <Link className="button button-primary" href="/login">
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
                <h2>No organization access yet</h2>
                <p>
                  Your account is signed in, but it does not have an active
                  organization assignment.
                </p>
              </div>
            ) : (
              <div className="organization-layout">
                <ul aria-label="Available organizations" className="organization-list">
                  {organizations.map((organization) => (
                    <li key={organization.id}>
                      <button
                        aria-pressed={
                          selectedOrganizationId === organization.id
                        }
                        className="organization-option"
                        onClick={() => {
                          if (selectedOrganizationId === organization.id) {
                            setSelectionAttempt((attempt) => attempt + 1);
                            return;
                          }
                          setSelectedOrganizationId(organization.id);
                        }}
                        type="button"
                      >
                        <span className="organization-option-name">
                          {organization.name}
                        </span>
                        <span className="organization-option-meta">
                          {organization.type} · {organization.role}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>

                <section
                  aria-labelledby="selected-organization-title"
                  className="organization-details"
                  aria-live="polite"
                >
                  {selectedOrganization && tenant ? (
                    <>
                      <p className="section-kicker">ACTIVE ORGANIZATION</p>
                      <h2 id="selected-organization-title">
                        {selectedOrganization.name}
                      </h2>
                      <dl>
                        <div>
                          <dt>Your role</dt>
                          <dd>{selectedOrganization.role}</dd>
                        </div>
                        <div>
                          <dt>Organization type</dt>
                          <dd>{selectedOrganization.type}</dd>
                        </div>
                        <div>
                          <dt>Time zone</dt>
                          <dd>{selectedOrganization.timezone}</dd>
                        </div>
                        <div>
                          <dt>Tenant</dt>
                          <dd>{tenant.name}</dd>
                        </div>
                      </dl>
                      <p className="organization-status" role="status">
                        Organization access verified. Member and business-data
                        features are not available yet.
                      </p>
                    </>
                  ) : selectedOrganization ? (
                    <p className="organization-status" role="status">
                      {isVerifyingSelection
                        ? "Verifying your organization access…"
                        : "Choose this organization to verify access."}
                    </p>
                  ) : (
                    <p className="organization-status" role="status">
                      Select an organization to verify your access.
                    </p>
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
