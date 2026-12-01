"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { getActiveOrganizationId } from "./members-api";
import {
  createOrganizationUnit,
  getOrganizationProfile,
  getOrganizationUnits,
  organizationChangeError,
  organizationLoadError,
  SIGNED_OUT_MESSAGE,
  statusLabel,
  timeZones,
  typeLabel,
  updateOrganizationProfile,
  type OrganizationProfile,
  type OrganizationUnit,
  type OrganizationUnits,
  type ProfileChanges,
} from "./organization-api";
import { SignInAgainLink } from "./sign-in-again-link";
import { ACTIVE_ORGANIZATION_KEY } from "./workspace-context";

const noOrganizationUpdates = () => () => undefined;
const getServerOrganizationId = () => null;
const useOrganizationId = () =>
  useSyncExternalStore(noOrganizationUpdates, getActiveOrganizationId, getServerOrganizationId);

function Notice({ title, message, alert = false }: { title: string; message: string; alert?: boolean }) {
  return (
    <div className="workspace-inline-notice" role={alert ? "alert" : "status"}>
      <strong>{title}</strong>
      <span>{message}</span>
      {message === SIGNED_OUT_MESSAGE ? <SignInAgainLink /> : null}
    </div>
  );
}

/** Switches the workspace to another organization the caller is assigned in. */
function openOrganization(id: string) {
  window.sessionStorage.setItem(ACTIVE_ORGANIZATION_KEY, id);
  // Deliberately a full load (absolute URL): the workspace frame stays mounted
  // across in-app navigation, and must verify the new organization from scratch.
  window.location.assign(new URL("/app", window.location.origin).toString());
}

export function OrganizationSettingsScreen() {
  const organizationId = useOrganizationId();
  const [state, setState] = useState<{ key: string; profile?: OrganizationProfile; units?: OrganizationUnits | null; error?: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const current = organizationId && state?.key === organizationId ? state : null;

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    void Promise.all([
      getOrganizationProfile(organizationId, controller.signal),
      getOrganizationUnits(organizationId, controller.signal).catch(() => null),
    ])
      .then(([profile, units]) => {
        if (!controller.signal.aborted) setState({ key: organizationId, profile, units });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key: organizationId, error: organizationLoadError(error) });
      });
    return () => controller.abort();
  }, [organizationId]);

  const heading = (
    <div className="workspace-page-heading">
      <div>
        <p className="workspace-eyebrow">ADMINISTRATION · ORGANIZATION</p>
        <h1>{current?.profile?.name ?? "Organization settings"}</h1>
        <p className="workspace-page-description">
          {current?.profile?.type ? `${typeLabel(current.profile.type)} · ${statusLabel(current.profile.status)}` : "Profile, time zone, branches and congregations."}
        </p>
      </div>
    </div>
  );

  if (!organizationId) {
    return (
      <>
        {heading}
        <div className="workspace-inline-notice" role="status">
          <strong>No organization selected</strong>
          <span><Link href="/organizations">Choose an organization</Link> to see its settings.</span>
        </div>
      </>
    );
  }
  if (current?.error) return (<>{heading}<Notice alert message={current.error} title="Organization unavailable" /></>);
  if (!current?.profile) return (<>{heading}<p className="workspace-loading" role="status">Loading organization…</p></>);
  if (current.profile.type === undefined) {
    return (<>{heading}<Notice message="Organization settings are for church staff." title="Not available for your role" /></>);
  }

  return (
    <>
      {heading}
      <p aria-live="polite" className="visually-hidden">{announcement}</p>
      <ProfilePanel
        onSaved={(profile) => {
          setState({ key: organizationId, profile, units: current.units });
          setAnnouncement("Organization details saved.");
        }}
        organizationId={organizationId}
        profile={current.profile}
      />
      {current.units ? (
        <UnitsPanel
          defaultTimeZone={current.profile.timezone ?? "Africa/Lusaka"}
          onCreated={(units, name) => {
            setState({ key: organizationId, profile: current.profile, units });
            setAnnouncement(`${name} created. You are its first administrator.`);
          }}
          organizationId={organizationId}
          units={current.units}
        />
      ) : null}
    </>
  );
}

function ProfilePanel({
  profile,
  organizationId,
  onSaved,
}: {
  profile: OrganizationProfile;
  organizationId: string;
  onSaved: (profile: OrganizationProfile) => void;
}) {
  const [draft, setDraft] = useState<null | Required<Pick<OrganizationProfile, "name">> & { contactEmail: string; contactPhone: string; address: string; timezone: string }>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const start = () =>
    setDraft({
      name: profile.name,
      contactEmail: profile.contactEmail ?? "",
      contactPhone: profile.contactPhone ?? "",
      address: profile.address ?? "",
      timezone: profile.timezone ?? "Africa/Lusaka",
    });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const changes: ProfileChanges = {};
    if (draft.name.trim() !== profile.name) changes.name = draft.name.trim();
    for (const field of ["contactEmail", "contactPhone", "address"] as const) {
      const next = draft[field].trim() || null;
      if (next !== (profile[field] ?? null)) changes[field] = next;
    }
    if (draft.timezone !== profile.timezone) changes.timezone = draft.timezone;
    setIsSaving(true);
    setError("");
    try {
      onSaved(await updateOrganizationProfile(organizationId, changes));
      setDraft(null);
    } catch (caught) {
      setError(organizationChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  const set = (field: keyof NonNullable<typeof draft>) => (event: { target: { value: string } }) => {
    const value = event.target.value;
    setDraft((previous) => (previous ? { ...previous, [field]: value } : previous));
  };

  return (
    <section aria-labelledby="organization-profile-title" className="workspace-panel workspace-list-panel ministry-panel">
      <div className="workspace-list-toolbar">
        <div>
          <h2 id="organization-profile-title">Profile</h2>
          <p>How the church is named and reached, and the time zone for dates and times.</p>
        </div>
        {profile.canEdit && !draft ? (
          <button className="workspace-select-button" onClick={start} type="button">Edit profile</button>
        ) : null}
      </div>
      {draft ? (
        <form className="workflow-form event-edit-form" onSubmit={save}>
          <fieldset className="workflow-fieldset" disabled={isSaving}>
            <legend className="visually-hidden">Organization profile</legend>
            <div className="workflow-fields-grid">
              <label className="workflow-field workflow-field-wide" htmlFor="organization-name">
                <span>Name</span>
                <input id="organization-name" maxLength={120} minLength={2} onChange={set("name")} required value={draft.name} />
              </label>
              <label className="workflow-field" htmlFor="organization-email">
                <span>Contact email</span>
                <input id="organization-email" maxLength={254} onChange={set("contactEmail")} type="email" value={draft.contactEmail} />
              </label>
              <label className="workflow-field" htmlFor="organization-phone">
                <span>Phone</span>
                <input id="organization-phone" maxLength={40} onChange={set("contactPhone")} type="tel" value={draft.contactPhone} />
              </label>
              <label className="workflow-field workflow-field-wide" htmlFor="organization-address">
                <span>Address</span>
                <textarea id="organization-address" maxLength={300} onChange={set("address")} rows={2} value={draft.address} />
              </label>
              <label className="workflow-field workflow-field-wide" htmlFor="organization-time-zone">
                <span>Time zone</span>
                <select aria-describedby="organization-time-zone-help" id="organization-time-zone" onChange={set("timezone")} value={draft.timezone}>
                  {timeZones(profile.timezone).map((zone) => (
                    <option key={zone} value={zone}>{zone}</option>
                  ))}
                </select>
                <small className="workflow-field-help" id="organization-time-zone-help">
                  Changing it changes how every date and time is shown, including past attendance and events.
                </small>
              </label>
            </div>
          </fieldset>
          {error ? <Notice alert message={error} title="Not saved" /> : null}
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => setDraft(null)} type="button">Discard changes</button>
            <button className="workspace-primary-button" disabled={isSaving || draft.name.trim().length < 2} type="submit">
              {isSaving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>
      ) : (
        <dl className="event-facts">
          <div><dt>Contact email</dt><dd>{profile.contactEmail ?? "Not set"}</dd></div>
          <div><dt>Phone</dt><dd>{profile.contactPhone ?? "Not set"}</dd></div>
          <div><dt>Time zone</dt><dd>{profile.timezone}</dd></div>
          <div className="event-facts-wide"><dt>Address</dt><dd>{profile.address ?? "Not set"}</dd></div>
        </dl>
      )}
    </section>
  );
}

function UnitRow({ unit }: { unit: OrganizationUnit }) {
  return (
    <li>
      <span aria-hidden="true" className="ministry-person-mark">{unit.name.charAt(0).toUpperCase()}</span>
      <span className="ministry-person-copy">
        <strong>{unit.name}</strong>
        <small>{typeLabel(unit.type)} · {statusLabel(unit.status)}</small>
      </span>
      {unit.youHaveAccess && unit.status === "ACTIVE" ? (
        <button className="workspace-select-button" onClick={() => openOrganization(unit.id)} type="button">
          Open <span className="visually-hidden">{unit.name}</span>
        </button>
      ) : (
        <small className="unit-no-access">No access</small>
      )}
    </li>
  );
}

function UnitsPanel({
  units,
  organizationId,
  defaultTimeZone,
  onCreated,
}: {
  units: OrganizationUnits;
  organizationId: string;
  defaultTimeZone: string;
  onCreated: (units: OrganizationUnits, name: string) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<"BRANCH" | "CONGREGATION">("BRANCH");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function create(event: FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    try {
      const result = await createOrganizationUnit(organizationId, { name: name.trim(), type, timezone: defaultTimeZone });
      onCreated(result, name.trim());
      setName("");
    } catch (caught) {
      setError(organizationChangeError(caught));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="organization-units-title" className="workspace-panel workspace-list-panel ministry-panel">
      <div className="workspace-list-toolbar">
        <div>
          <h2 id="organization-units-title">{units.parent ? "Part of" : "Branches and congregations"}</h2>
          <p>
            {units.parent
              ? "The church this unit belongs to."
              : "Each has its own staff and records. Being part of this church gives no access to them."}
          </p>
        </div>
      </div>
      {units.parent ? (
        <ul aria-label="Parent church" className="ministry-people-list"><UnitRow unit={units.parent} /></ul>
      ) : units.units.length === 0 ? (
        <p className="workspace-empty-panel">No branches or congregations yet.</p>
      ) : (
        <ul aria-label="Branches and congregations" className="ministry-people-list">
          {units.units.map((unit) => <UnitRow key={unit.id} unit={unit} />)}
        </ul>
      )}
      {units.canCreate ? (
        <form className="ministry-inline-form" onSubmit={create}>
          <label className="workflow-field" htmlFor="unit-name">
            <span>New branch or congregation</span>
            <input id="unit-name" maxLength={120} minLength={2} onChange={(e) => setName(e.target.value)} placeholder="For example, Kabwata branch" required value={name} />
            <small className="workflow-field-help">You become its first administrator and can then give its staff their roles.</small>
          </label>
          <label className="workflow-field unit-type-field" htmlFor="unit-type">
            <span>Type</span>
            <select id="unit-type" onChange={(e) => setType(e.target.value as "BRANCH" | "CONGREGATION")} value={type}>
              <option value="BRANCH">Branch</option>
              <option value="CONGREGATION">Congregation</option>
            </select>
          </label>
          <button className="workspace-primary-button" disabled={isSaving || name.trim().length < 2} type="submit">
            {isSaving ? "Creating…" : "Create"}
          </button>
        </form>
      ) : null}
      {error ? <Notice alert message={error} title="Not saved" /> : null}
    </section>
  );
}
