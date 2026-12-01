import type { Page, Request } from "@playwright/test";

type StubResponse = { status: number; body?: unknown };

/**
 * Keyed by "<METHOD> <path>", for example "GET /api/v1/auth/session". An array
 * is served in order, repeating its last entry, to model state that changes
 * after a mutation.
 */
export type ApiStubs = Record<string, StubResponse | StubResponse[]>;

/**
 * Answers to requests pages make on their own (the notification bell, the
 * email preferences on Account security). A test
 * overrides them by listing the same key.
 */
const backgroundStubs: ApiStubs = {
  "GET /api/v1/notifications/unread-count": { status: 200, body: { unread: 0 } },
  "GET /api/v1/account/email-preferences": { status: 200, body: { announcementEmails: true, eventEmails: true } },
  // Add member checks names before saving (DEC-121); no matches unless a test says so.
  "POST /api/v1/duplicate-reviews/name-check": { status: 200, body: { matches: [] } },
};

export type RecordedRequest = {
  key: string;
  headers: Record<string, string>;
  body: unknown;
};

/**
 * Stubs every API request at the network layer. Unlisted endpoints fail the
 * request with 599 and are recorded, so a test can assert the UI made no
 * unexpected calls. CORS headers mirror the real API's credentialed setup;
 * without them the browser would block the cross-origin responses.
 */
export async function stubApi(page: Page, stubs: ApiStubs) {
  const calls: string[] = [];
  const unexpected: string[] = [];
  const requests: RecordedRequest[] = [];
  const served = new Map<string, number>();

  await page.route(/\/api\/v1\//, async (route) => {
    const request: Request = route.request();
    const origin = (await request.headerValue("origin")) ?? "*";
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type, x-csrf-token, x-organization-id",
      "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      vary: "Origin",
    };

    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }

    const key = `${request.method()} ${new URL(request.url()).pathname}`;
    calls.push(key);
    const postData = request.postData();
    requests.push({
      key,
      headers: await request.allHeaders(),
      body: postData ? (JSON.parse(postData) as unknown) : undefined,
    });

    const configured = stubs[key] ?? backgroundStubs[key];
    if (!configured) {
      unexpected.push(key);
      await route.fulfill({ status: 599, headers: cors, body: "" });
      return;
    }
    const sequence = Array.isArray(configured) ? configured : [configured];
    const index = served.get(key) ?? 0;
    served.set(key, index + 1);
    const stub = sequence[Math.min(index, sequence.length - 1)];

    await route.fulfill({
      status: stub.status,
      headers: { ...cors, "content-type": "application/json" },
      body: stub.body === undefined ? "" : JSON.stringify(stub.body),
    });
  });

  return { calls, unexpected, requests };
}

export const signedInSession: StubResponse = {
  status: 200,
  body: {
    account: { email: "secretary@example.test", emailVerified: true },
    csrfToken: "test-csrf-token",
  },
};

export function sessionFor(email: string): StubResponse {
  return {
    status: 200,
    body: { account: { email, emailVerified: true }, csrfToken: "test-csrf-token" },
  };
}
