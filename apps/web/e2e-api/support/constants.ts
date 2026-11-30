export const WEB_PORT = 3101;
export const API_PORT = 4000;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
export const API_ORIGIN = `http://localhost:${API_PORT}`;

/** Password for every seeded account (15+ characters, as the API requires). */
export const E2E_PASSWORD = "e2e-correct-horse-battery";
/** Base32 TOTP secret of the seeded administrator. */
export const E2E_ADMIN_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

/** Local SMTP server that captures the API's emails (see support/mail-sink.ts). */
export const MAIL_SINK_PORT = 2525;
export const MAIL_SINK_FILE_ENV = "E2E_MAIL_SINK_FILE";
