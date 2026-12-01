import { expect, test } from "@playwright/test";

/**
 * Guards the CH-08 / WCAG 2.2 AA baseline on representative routes: no
 * visible text under 12px, and text contrast of at least 4.5:1 (3:1 for large
 * text) against the background actually behind it.
 *
 * Exempt, as WCAG allows: decorative content marked aria-hidden, disabled
 * controls (inactive user interface components), and text collapsed to
 * font-size 0 that is visually absent.
 */
const ROUTES = [
  "/",
  "/login",
  "/organizations",
  "/app",
  "/app/members",
  "/app/requests",
  "/app/assignments",
  "/app/attendance",
  "/app/ministries",
  "/app/events",
  "/app/duplicates",
  "/app/organization",
  "/app/security",
  "/app/members/new",
  "/privacy",
];

type Finding = { route: string; text: string; size: number; ratio: number; needed: number };

for (const route of ROUTES) {
  test(`text size and contrast meet the baseline on ${route}`, async ({ page }) => {
    // Signed-out rendering; no API is needed for these checks.
    await page.route(/\/api\/v1\//, (request) => request.abort());
    await page.goto(route, { waitUntil: "networkidle" });

    const findings: Omit<Finding, "route">[] = await page.evaluate(() => {
      const parse = (value: string) => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        if (!match) return null;
        const [r, g, b, a = 1] = match[1].split(",").map((part) => parseFloat(part));
        return { r, g, b, a };
      };
      type Rgb = { r: number; g: number; b: number; a: number };
      const luminance = ({ r, g, b }: Rgb) => {
        const channel = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const backgroundOf = (element: Element): Rgb => {
        for (let node: Element | null = element; node; node = node.parentElement) {
          const colour = parse(getComputedStyle(node).backgroundColor);
          if (colour && colour.a >= 0.99) return colour;
        }
        return { r: 255, g: 255, b: 255, a: 1 };
      };

      const results: { text: string; size: number; ratio: number; needed: number }[] = [];
      for (const element of document.querySelectorAll("body *")) {
        const text = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .join(" ")
          .trim();
        if (!text) continue;
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        if (style.visibility === "hidden" || style.display === "none" || box.width === 0 || box.height === 0) continue;
        if (element.closest("[aria-hidden='true'], .visually-hidden, :disabled")) continue;
        const size = parseFloat(style.fontSize);
        if (size === 0) continue;

        const background = backgroundOf(element);
        const raw = parse(style.color)!;
        const foreground =
          raw.a < 1
            ? {
                r: raw.r * raw.a + background.r * (1 - raw.a),
                g: raw.g * raw.a + background.g * (1 - raw.a),
                b: raw.b * raw.a + background.b * (1 - raw.a),
                a: 1,
              }
            : raw;
        const [high, low] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
        const ratio = (high + 0.05) / (low + 0.05);
        const large = size >= 24 || (size >= 18.66 && parseInt(style.fontWeight, 10) >= 700);
        const needed = large ? 3 : 4.5;
        if (size < 12 || ratio < needed) {
          results.push({ text: text.slice(0, 50), size, ratio: Math.round(ratio * 100) / 100, needed });
        }
      }
      return results;
    });

    expect(findings, JSON.stringify(findings, null, 1)).toEqual([]);
  });
}
