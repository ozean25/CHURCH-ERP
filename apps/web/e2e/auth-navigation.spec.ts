import { expect, test } from "@playwright/test";
import { safeNextPath, signInPath } from "../src/app/auth-navigation";

// Pure checks: the sign-in page must never become an open redirect.
test.describe("where sign-in may send people", () => {
  test("accepts same-site paths", () => {
    expect(safeNextPath("/app/members")).toBe("/app/members");
    expect(safeNextPath("/app/attendance/new?x=1#top")).toBe("/app/attendance/new?x=1#top");
    // Encoded characters stay part of a same-site path.
    expect(safeNextPath("/%0d%0aevil")).toBe("/%0d%0aevil");
  });

  for (const value of [
    null,
    "",
    "app/members",
    "//evil.example/path",
    "/\\evil.example",
    "/app\\..\\evil",
    "https://evil.example",
    "/app\u0000",
    "/login",
    "/login?next=/app",
    "/register",
    `/${"a".repeat(600)}`,
  ]) {
    test(`refuses ${JSON.stringify(value)?.slice(0, 40)}`, () => {
      expect(safeNextPath(value)).toBeNull();
    });
  }

  test("builds sign-in links", () => {
    expect(signInPath("/app/members")).toBe("/login?next=%2Fapp%2Fmembers");
    expect(signInPath("//evil.example")).toBe("/login");
    expect(signInPath(null, "signed-out")).toBe("/login?reason=signed-out");
  });
});
