"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { FormEvent, useEffect, useState } from "react";
import { BREACHED_PASSWORD_MESSAGE, PasswordHint, PASSWORD_MIN_LENGTH } from "@/components/password-hint";
import { PasswordInput } from "@/components/password-input";
import { signInPath } from "../auth-navigation";
import {
  accountErrorCode,
  accountErrorStatus,
  changePassword,
  completeMfaEnrollment,
  disableMfa,
  formatSessionExpiry,
  listSignedInDevices,
  regenerateRecoveryCodes,
  requestEmailChange,
  signOutDevice,
  signOutOtherDevices,
  type SignedInDevice,
  startMfaEnrollment,
  type AccountSession,
} from "./account-session-api";
import { AccountSessionState, useAccountSession } from "./account-session-screens";
import { EmailPreferencesSection } from "./notifications-screens";
import { SignOutButton } from "./sign-out-button";

type Notice = { tone: "error" | "success"; text: string } | null;

function NoticeLine({ notice, id }: { notice: Notice; id: string }) {
  if (!notice) return null;
  return (
    <div
      className={`workspace-inline-notice${notice.tone === "success" ? " workspace-inline-notice-success" : ""}`}
      id={id}
      role={notice.tone === "error" ? "alert" : "status"}
    >
      <span>{notice.text}</span>
    </div>
  );
}

function commonError(status: number, fallback: string): string {
  if (status === 401) return "Your sign-in has ended. Sign in again to continue.";
  if (status === 429) return "Too many attempts. Please wait a few minutes before trying again.";
  if (status === 0) return "We could not reach the account service. Check your connection and try again.";
  return fallback;
}

/* Email ----------------------------------------------------------------- */

function EmailSection({ session }: { session: AccountSession }) {
  const [isOpen, setIsOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setNotice(null);
    try {
      await requestEmailChange(session.csrfToken, newEmail.trim(), password);
      setNotice({
        tone: "success",
        text: `If ${newEmail.trim()} can be used, we sent it a confirmation link. Your current address keeps working until you open that link.`,
      });
      setIsOpen(false);
      setNewEmail("");
    } catch (error) {
      const status = accountErrorStatus(error);
      setNotice({
        tone: "error",
        text:
          status === 401
            ? "The current password is not correct."
            : status === 409
              ? "That is already your email address."
              : status === 400
                ? "Enter a valid email address."
                : commonError(status, "We could not request the change. Please try again later."),
      });
    } finally {
      setPassword("");
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="security-email-title" className="workspace-panel workspace-security-section">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="security-email-title">Email address</h2>
          <p>
            You sign in with <strong>{session.email}</strong>. Security messages are sent here.
          </p>
        </div>
        {!isOpen ? (
          <button className="workspace-select-button" onClick={() => { setIsOpen(true); setNotice(null); }} type="button">
            Change email
          </button>
        ) : null}
      </div>
      {isOpen ? (
        <form className="workflow-form" onSubmit={submit}>
          <div className="workflow-fields-grid">
            <label className="workflow-field" htmlFor="security-new-email">
              <span>New email address</span>
              <input
                autoComplete="email"
                disabled={isSaving}
                id="security-new-email"
                inputMode="email"
                maxLength={254}
                onChange={(event) => setNewEmail(event.target.value)}
                required
                spellCheck={false}
                type="email"
                value={newEmail}
              />
            </label>
            <div className="workflow-field">
              <label htmlFor="security-email-password">Current password</label>
              <PasswordInput
                autoComplete="current-password"
                disabled={isSaving}
                id="security-email-password"
                maxLength={256}
                onChange={(event) => setPassword(event.target.value)}
                required
                value={password}
              />
            </div>
          </div>
          <p className="workflow-field-help">
            We send a link to the new address. When it is opened, every session is signed out and you sign in with the new address.
          </p>
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => setIsOpen(false)} type="button">
              Cancel
            </button>
            <button className="workspace-primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Sending…" : "Send confirmation link"}
            </button>
          </div>
        </form>
      ) : null}
      <NoticeLine id="security-email-notice" notice={notice} />
    </section>
  );
}

/* Password -------------------------------------------------------------- */

function PasswordSection({ session }: { session: AccountSession }) {
  const [isOpen, setIsOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  function close() {
    setIsOpen(false);
    setCurrent("");
    setNext("");
    setConfirmation("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    if (Array.from(next).length < PASSWORD_MIN_LENGTH) {
      setNotice({ tone: "error", text: `Use at least ${PASSWORD_MIN_LENGTH} characters for the new password.` });
      return;
    }
    if (next !== confirmation) {
      setNotice({ tone: "error", text: "The new passwords do not match." });
      return;
    }
    setIsSaving(true);
    try {
      const { otherSessionsSignedOut } = await changePassword(session.csrfToken, current, next);
      close();
      setNotice({
        tone: "success",
        text:
          otherSessionsSignedOut > 0
            ? `Your password has been changed. ${otherSessionsSignedOut === 1 ? "Your other signed-in device was" : `Your ${otherSessionsSignedOut} other signed-in devices were`} signed out.`
            : "Your password has been changed.",
      });
    } catch (error) {
      const status = accountErrorStatus(error);
      const code = accountErrorCode(error);
      setNotice({
        tone: "error",
        text:
          code === "PASSWORD_BREACHED"
            ? BREACHED_PASSWORD_MESSAGE
            : code === "PASSWORD_UNCHANGED"
              ? "Choose a password different from your current one."
              : status === 401
                ? "The current password is not correct."
                : status === 409
                  ? "Your password was changed elsewhere. Sign in again and retry."
                  : commonError(status, "We could not change your password. Please try again later."),
      });
      setCurrent("");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="security-password-title" className="workspace-panel workspace-security-section">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="security-password-title">Password</h2>
          <p>Changing your password signs out your other devices. This one stays signed in.</p>
        </div>
        {!isOpen ? (
          <button className="workspace-select-button" onClick={() => { setIsOpen(true); setNotice(null); }} type="button">
            Change password
          </button>
        ) : null}
      </div>
      {isOpen ? (
        <form className="workflow-form" onSubmit={submit}>
          {/* Lets password managers attach the new password to this account. */}
          <input autoComplete="username" hidden readOnly type="email" value={session.email} />
          <div className="workflow-fields-grid">
            <div className="workflow-field">
              <label htmlFor="security-current-password">Current password</label>
              <PasswordInput
                autoComplete="current-password"
                disabled={isSaving}
                id="security-current-password"
                maxLength={256}
                onChange={(event) => setCurrent(event.target.value)}
                required
                value={current}
              />
            </div>
            <div className="workflow-field">
              <label htmlFor="security-new-password">New password</label>
              <PasswordInput
                aria-describedby="security-new-password-hint"
                autoComplete="new-password"
                disabled={isSaving}
                id="security-new-password"
                maxLength={256}
                minLength={PASSWORD_MIN_LENGTH}
                onChange={(event) => setNext(event.target.value)}
                required
                value={next}
              />
              <PasswordHint id="security-new-password-hint" value={next} />
            </div>
            <div className="workflow-field">
              <label htmlFor="security-confirm-password">Confirm new password</label>
              <PasswordInput
                autoComplete="new-password"
                disabled={isSaving}
                id="security-confirm-password"
                maxLength={256}
                onChange={(event) => setConfirmation(event.target.value)}
                required
                value={confirmation}
              />
            </div>
          </div>
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={close} type="button">
              Cancel
            </button>
            <button className="workspace-primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Changing…" : "Change password"}
            </button>
          </div>
        </form>
      ) : null}
      <NoticeLine id="security-password-notice" notice={notice} />
    </section>
  );
}

/* Two-step verification -------------------------------------------------- */

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="security-recovery-codes">
      <p>
        <strong>Save these recovery codes now.</strong> Each works once if you lose your authenticator. They will not be shown again.
      </p>
      <ul aria-label="Recovery codes">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <div className="workflow-form-footer">
        <button
          className="workspace-select-button"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true));
          }}
          type="button"
        >
          {copied ? "Copied" : "Copy codes"}
        </button>
        <a
          className="workspace-select-button"
          download="church-erp-recovery-codes.txt"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Church ERP recovery codes\n\n${text}\n`)}`}
        >
          Download codes
        </a>
      </div>
    </div>
  );
}

/** The setup link as a QR code for a phone's authenticator app. */
function SetupQrCode({ uri }: { uri: string }) {
  const [image, setImage] = useState<{ uri: string; src: string } | null>(null);
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(uri, { margin: 1, width: 192, errorCorrectionLevel: "M" })
      .then((src) => {
        if (active) setImage({ uri, src });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uri]);
  if (image?.uri !== uri) return null;
  return (
    // A data URL generated in the browser; next/image adds nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt="QR code for adding Church ERP to an authenticator app"
      className="security-qr"
      height={192}
      src={image.src}
      width={192}
    />
  );
}

type ManageAction = "codes" | "off";

/** Password plus a current code, for changes once two-step verification is on. */
function ManageTwoStep({
  session,
  action,
  onCancel,
  onCodes,
  onDisabled,
}: {
  session: AccountSession;
  action: ManageAction;
  onCancel: () => void;
  onCodes: (codes: string[]) => void;
  onDisabled: () => void;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setNotice(null);
    try {
      const cleaned = code.trim().replace(/\s+/g, "");
      if (action === "codes") {
        onCodes(await regenerateRecoveryCodes(session.csrfToken, password, cleaned));
      } else {
        await disableMfa(session.csrfToken, password, cleaned);
        onDisabled();
      }
    } catch (error) {
      const status = accountErrorStatus(error);
      const reason = accountErrorCode(error);
      setNotice({
        tone: "error",
        text:
          reason === "INVALID_PASSWORD"
            ? "The current password is not correct."
            : reason === "INVALID_MFA_CODE"
              ? "That code is not valid. Codes change every 30 seconds; enter the current one."
              : reason === "MFA_REQUIRED_BY_ROLE"
                ? "Your Administrator or Pastor role requires two-step verification, so it cannot be turned off."
                : commonError(status, "We could not make that change. Please try again later."),
      });
    } finally {
      setPassword("");
      setCode("");
      setIsSaving(false);
    }
  }

  return (
    <form className="workflow-form" onSubmit={submit}>
      <p className="workflow-field-help">
        {action === "codes"
          ? "New codes replace your current ones, which stop working. Enter the code from your authenticator app."
          : "Signing in will need only your password. Your other devices will be signed out. Enter a code from your authenticator app or a recovery code."}
      </p>
      <div className="workflow-fields-grid">
        <div className="workflow-field">
          <label htmlFor={`security-manage-password-${action}`}>Current password</label>
          <PasswordInput
            autoComplete="current-password"
            disabled={isSaving}
            id={`security-manage-password-${action}`}
            maxLength={256}
            onChange={(event) => setPassword(event.target.value)}
            required
            value={password}
          />
        </div>
        <label className="workflow-field" htmlFor={`security-manage-code-${action}`}>
          <span>{action === "codes" ? "Authenticator code" : "Authenticator or recovery code"}</span>
          <input
            autoComplete="one-time-code"
            disabled={isSaving}
            id={`security-manage-code-${action}`}
            inputMode={action === "codes" ? "numeric" : "text"}
            maxLength={40}
            onChange={(event) => setCode(event.target.value)}
            required
            spellCheck={false}
            value={code}
          />
        </label>
      </div>
      <div className="workflow-form-footer">
        <button className="workspace-select-button" disabled={isSaving} onClick={onCancel} type="button">
          Cancel
        </button>
        <button
          className={action === "off" ? "workspace-danger-button" : "workspace-primary-button"}
          disabled={isSaving}
          type="submit"
        >
          {isSaving ? "Saving…" : action === "codes" ? "Get new recovery codes" : "Turn off two-step verification"}
        </button>
      </div>
      <NoticeLine id={`security-manage-notice-${action}`} notice={notice} />
    </form>
  );
}

function TwoStepSection({ session }: { session: AccountSession }) {
  const [step, setStep] = useState<"idle" | "password" | "code" | "done">("idle");
  const [isOn, setIsOn] = useState(session.mfaEnabled);
  const [managing, setManaging] = useState<ManageAction | null>(null);
  const [newCodes, setNewCodes] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; provisioningUri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setNotice(null);
    try {
      setSetup(await startMfaEnrollment(session.csrfToken, password));
      setStep("code");
    } catch (error) {
      const status = accountErrorStatus(error);
      setNotice({
        tone: "error",
        text: status === 401 ? "The current password is not correct." : commonError(status, "We could not start setup. Please try again later."),
      });
    } finally {
      setPassword("");
      setIsSaving(false);
    }
  }

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setNotice(null);
    try {
      setRecoveryCodes(await completeMfaEnrollment(session.csrfToken, code.replace(/\s+/g, "")));
      setStep("done");
      setSetup(null);
    } catch (error) {
      const status = accountErrorStatus(error);
      setNotice({
        tone: "error",
        text:
          status === 401
            ? "That code is not valid. Codes change every 30 seconds; enter the current one."
            : status === 409
              ? "Two-step verification is already on for this account."
              : commonError(status, "We could not finish setup. Please try again later."),
      });
    } finally {
      setCode("");
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="security-mfa-title" className="workspace-panel workspace-security-section">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="security-mfa-title">Two-step verification</h2>
          <p>
            {isOn || step === "done"
              ? "On. Signing in needs your password and a code from your authenticator app."
              : "Off. Add a code from an authenticator app to your password. Administrators and Pastors must turn this on."}
          </p>
        </div>
        <span className={`workspace-status${isOn || step === "done" ? "" : " workspace-status-pending"}`}>
          {isOn || step === "done" ? "On" : "Off"}
        </span>
      </div>

      {!isOn && step === "idle" ? (
        <button className="workspace-primary-button" onClick={() => setStep("password")} type="button">
          Turn on two-step verification
        </button>
      ) : null}

      {step === "password" ? (
        <form className="workflow-form" onSubmit={start}>
          <div className="workflow-field">
            <label htmlFor="security-mfa-password">Confirm your password to continue</label>
            <PasswordInput
              autoComplete="current-password"
              disabled={isSaving}
              id="security-mfa-password"
              maxLength={256}
              onChange={(event) => setPassword(event.target.value)}
              required
              value={password}
            />
          </div>
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => setStep("idle")} type="button">
              Cancel
            </button>
            <button className="workspace-primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Preparing…" : "Continue"}
            </button>
          </div>
        </form>
      ) : null}

      {step === "code" && setup ? (
        <form className="workflow-form" onSubmit={complete}>
          <SetupQrCode uri={setup.provisioningUri} />
          <ol className="security-steps">
            <li>
              Scan the QR code with an authenticator app (for example Google Authenticator, Microsoft Authenticator or 1Password).
              On this device you can <a href={setup.provisioningUri}>open the setup link</a> instead, or add an account and enter this key:
              <code className="security-secret">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
            </li>
            <li>Enter the six-digit code the app shows.</li>
          </ol>
          <div className="workflow-field">
            <label htmlFor="security-mfa-code">Six-digit code</label>
            <input
              autoComplete="one-time-code"
              disabled={isSaving}
              id="security-mfa-code"
              inputMode="numeric"
              maxLength={7}
              onChange={(event) => setCode(event.target.value)}
              pattern="[0-9 ]{6,7}"
              required
              value={code}
            />
          </div>
          <div className="workflow-form-footer">
            <button className="workspace-select-button" disabled={isSaving} onClick={() => { setStep("idle"); setSetup(null); }} type="button">
              Cancel
            </button>
            <button className="workspace-primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Verifying…" : "Turn on"}
            </button>
          </div>
        </form>
      ) : null}

      {isOn && step === "idle" && !managing ? (
        <div className="workflow-form-footer security-manage-actions">
          <button className="workspace-select-button" onClick={() => { setManaging("codes"); setNewCodes([]); }} type="button">
            Get new recovery codes
          </button>
          <button className="workspace-danger-button" onClick={() => { setManaging("off"); setNewCodes([]); }} type="button">
            Turn off
          </button>
        </div>
      ) : null}
      {isOn && managing ? (
        <ManageTwoStep
          action={managing}
          onCancel={() => setManaging(null)}
          onCodes={(codes) => {
            setManaging(null);
            setNewCodes(codes);
          }}
          onDisabled={() => {
            setManaging(null);
            setIsOn(false);
            setNotice({
              tone: "success",
              text: "Two-step verification is off. Your other devices were signed out. You can turn it on again at any time.",
            });
          }}
          session={session}
        />
      ) : null}
      {newCodes.length > 0 ? <RecoveryCodes codes={newCodes} /> : null}
      {step === "done" ? (
        <>
          <RecoveryCodes codes={recoveryCodes} />
          <div className="workspace-inline-notice" role="status">
            <span>
              Two-step verification is on. For your security every session was signed out, including this one.
            </span>
            <Link href={signInPath("/app/security")}>I saved my codes — sign in again</Link>
          </div>
        </>
      ) : null}
      <NoticeLine id="security-mfa-notice" notice={notice} />
    </section>
  );
}

/* Signed-in devices ----------------------------------------------------- */

function relativeTime(value: string): string {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 2) return "Active now";
  if (minutes < 60) return `Active ${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Active ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return `Last active ${formatSessionExpiry(value)}`;
}

function DevicesSection({ session }: { session: AccountSession }) {
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<{ key: number; devices?: SignedInDevice[]; failed?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const current = state?.key === refresh ? state : null;

  useEffect(() => {
    const controller = new AbortController();
    void listSignedInDevices(controller.signal)
      .then((devices) => {
        if (!controller.signal.aborted) setState({ key: refresh, devices });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key: refresh, failed: true });
      });
    return () => controller.abort();
  }, [refresh]);

  async function run(id: string, action: () => Promise<string>) {
    setBusy(id);
    setNotice(null);
    try {
      setNotice({ tone: "success", text: await action() });
      setRefresh((value) => value + 1);
    } catch (error) {
      const status = accountErrorStatus(error);
      setNotice({
        tone: "error",
        text:
          status === 404
            ? "That device was already signed out."
            : commonError(status, "We could not sign that device out. Please try again."),
      });
      if (status === 404) setRefresh((value) => value + 1);
    } finally {
      setBusy(null);
    }
  }

  const devices = current?.devices ?? [];
  const others = devices.filter((device) => !device.current);

  return (
    <section aria-labelledby="security-devices-title" className="workspace-panel workspace-security-section">
      <div className="workspace-panel-heading">
        <div>
          <h2 id="security-devices-title">Signed-in devices</h2>
          <p>
            {session.idleTimeoutSeconds
              ? `You are signed out after ${Math.round(session.idleTimeoutSeconds / 60)} minutes without activity. `
              : "You are signed out after a period without activity. "}
            This sign-in ends by {formatSessionExpiry(session.absoluteExpiresAt)}; how long a sign-in lasts depends on your role.
            Sign out any device you do not recognise, then change your password.
          </p>
        </div>
        {others.length > 1 ? (
          <button
            className="workspace-select-button"
            disabled={busy !== null}
            onClick={() =>
              void run("others", async () => {
                const count = await signOutOtherDevices(session.csrfToken);
                return count === 1 ? "1 other device was signed out." : `${count} other devices were signed out.`;
              })
            }
            type="button"
          >
            Sign out all other devices
          </button>
        ) : null}
      </div>
      {!current ? (
        <p className="workspace-loading" role="status">Loading devices…</p>
      ) : current.failed ? (
        <p className="workspace-inline-notice" role="alert">We could not load your devices.</p>
      ) : (
        <ul aria-label="Signed-in devices" className="security-device-list">
          {devices.map((device) => (
            <li key={device.id}>
              <div>
                <strong>{device.deviceLabel ?? "Unknown device"}</strong>
                <small>
                  {device.current ? "This device" : relativeTime(device.lastActiveAt)} · Signed in{" "}
                  {formatSessionExpiry(device.signedInAt)}
                </small>
              </div>
              {device.current ? (
                <SignOutButton className="workspace-select-button" />
              ) : (
                <button
                  className="workspace-select-button"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(device.id, async () => {
                      await signOutDevice(session.csrfToken, device.id);
                      return `${device.deviceLabel ?? "The device"} was signed out.`;
                    })
                  }
                  type="button"
                >
                  {busy === device.id ? "Signing out…" : "Sign out"}
                  <span className="visually-hidden"> {device.deviceLabel ?? "unknown device"}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <NoticeLine id="security-devices-notice" notice={notice} />
    </section>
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
          <p className="workspace-page-description">Manage how you sign in and keep your account safe.</p>
        </div>
      </div>
      <AccountSessionState error={error} isLoading={isLoading} onRetry={retry} />
      {session ? (
        <div className="workspace-security-sections">
          <EmailSection session={session} />
          <PasswordSection session={session} />
          <TwoStepSection session={session} />
          <DevicesSection session={session} />
          <EmailPreferencesSection />
        </div>
      ) : null}
    </>
  );
}
