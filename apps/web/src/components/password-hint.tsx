/**
 * Live guidance under a new-password field: length is what matters most, so
 * show progress toward the minimum instead of composition rules.
 */
export const PASSWORD_MIN_LENGTH = 15;

export function PasswordHint({ id, value }: { id: string; value: string }) {
  const length = Array.from(value).length;
  const met = length >= PASSWORD_MIN_LENGTH;
  return (
    <small className={`password-hint${met ? " password-hint-met" : ""}`} id={id}>
      {met
        ? "Long enough. We also check it has not appeared in a known data breach."
        : `At least ${PASSWORD_MIN_LENGTH} characters${length ? ` (${length} so far)` : ""}. A few unrelated words make a strong, memorable password.`}
    </small>
  );
}

/** The message for a password the API refused as breached (DEC-098). */
export const BREACHED_PASSWORD_MESSAGE =
  "This password has appeared in a data breach, so it is easy for others to guess. Choose a different password.";
