import type { Page, Request } from "@playwright/test";

type StubResponse = { status: number; body?: unknown };

/** Keyed by "<METHOD> <path>", for example "GET /api/v1/auth/session". */
export type ApiStubs = Record<string, StubResponse>;

/**
 * Stubs every API request at the network layer. Unlisted endpoints fail the
 * request with 599 and are recorded, so a test can assert the UI made no
 * unexpected calls. CORS headers mirror the real API's credentialed setup;
 * without them the browser would block the cross-origin responses.
 */
export async function stubApi(page: Page, stubs: ApiStubs) {
  const calls: string[] = [];
  const unexpected: string[] = [];

  await page.route(/\/api\/v1\//, async (route) => {
    const request: Request = route.request();
    const origin = (await request.headerValue("origin")) ?? "*";
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type, x-csrf-token, x-organization-id",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      vary: "Origin",
    };

    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }

    const key = `${request.method()} ${new URL(request.url()).pathname}`;
    calls.push(key);
    const stub = stubs[key];
    if (!stub) {
      unexpected.push(key);
      await route.fulfill({ status: 599, headers: cors, body: "" });
      return;
    }

    await route.fulfill({
      status: stub.status,
      headers: { ...cors, "content-type": "application/json" },
      body: stub.body === undefined ? "" : JSON.stringify(stub.body),
    });
  });

  return { calls, unexpected };
}

export const signedInSession: StubResponse = {
  status: 200,
  body: {
    account: { email: "secretary@example.test", emailVerified: true },
    csrfToken: "test-csrf-token",
  },
};
