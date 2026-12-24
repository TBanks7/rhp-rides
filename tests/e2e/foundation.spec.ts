import { expect, test } from "@playwright/test";
import { expectGoodPage, sidewaysScroll, watchForErrors } from "./helpers";

const PAGES = [
  "/",
  "/ride",
  "/drive",
  "/go",
  "/code",
  "/privacy",
  "/board/login",
  "/preview",
  "/no-such-page",
];

for (const path of PAGES) {
  test(`${path} is accessible, fits the screen and breaks no security rule`, async ({
    page,
  }) => {
    const errors = watchForErrors(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(path === "/no-such-page" ? 404 : 200);
    await expectGoodPage(page);
    expect(errors).toEqual([]);
  });

  test(`${path} still fits at 200% zoom and with large phone text`, async ({ page }) => {
    // Zooming a 375px screen to 200% leaves room for about 188px.
    await page.setViewportSize({ width: 188, height: 406 });
    await page.goto(path);
    expect(await sidewaysScroll(page)).toBe(0);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    expect(await sidewaysScroll(page)).toBe(0);
  });
}

test("every page sends the security headers", async ({ request }) => {
  const nonces = new Set<string>();
  for (const path of PAGES) {
    const headers = (await request.get(path)).headers();
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["strict-transport-security"]).toContain("max-age=63072000");
    expect(headers["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(headers["cache-control"]).toContain("private");
    expect(headers["cache-control"]).toContain("no-store");
    expect(headers["x-powered-by"]).toBeUndefined();

    const policy = headers["content-security-policy"] ?? "";
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("unsafe");
    nonces.add(policy.match(/nonce-([^']+)/)?.[1] ?? "");
  }
  expect(nonces.size, "each response needs its own nonce").toBe(PAGES.length);
});

test("an injected script does not run", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const holder = document.createElement("div");
    holder.innerHTML = `<img src="data:," onerror="document.title = 'hacked'">`;
    document.body.append(holder);
  });
  await page.waitForTimeout(300);
  await expect(page).not.toHaveTitle("hacked");
});

test("no page loads anything from another site", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.hostname !== "localhost") outside.push(url.href);
  });
  for (const path of PAGES) await page.goto(path, { waitUntil: "networkidle" });
  expect(outside).toEqual([]);
});

test("no secret setting reaches the browser", async ({ page }) => {
  const received: string[] = [];
  page.on("response", async (response) => {
    received.push(await response.text().catch(() => ""));
  });
  for (const path of PAGES) await page.goto(path, { waitUntil: "networkidle" });
  const everything = received.join("\n");
  expect(everything).toContain("RHP Rides");
  for (const name of ["DATA_ENCRYPTION_KEY", "PHONE_LOOKUP_KEY", "COORDINATOR_WHATSAPP"]) {
    expect(everything).not.toContain(name);
  }
});

test.describe("building blocks", () => {
  test.beforeEach(({ page }) => page.goto("/preview"));

  test("the seat picker counts, stops at its limits and works from the keyboard", async ({
    page,
  }) => {
    const picker = page.getByRole("group", { name: "How many people, including you?" });
    const value = picker.locator("input[name=headcount]");
    const fewer = picker.getByRole("button", { name: "One fewer" });

    await picker.getByRole("button", { name: "One more" }).click({ clickCount: 10 });
    await expect(picker.getByRole("status")).toHaveText("8 people");
    await expect(value).toHaveValue("8");
    await expect(picker.locator("svg.fill-primary")).toHaveCount(8);

    await fewer.focus();
    for (let press = 0; press < 10; press++) await page.keyboard.press("Enter");
    await expect(picker.getByRole("status")).toHaveText("1 person");
    await expect(fewer).toHaveAttribute("aria-disabled", "true");
    await expect(fewer).toBeFocused();
  });

  test("options work with arrow keys and show focus", async ({ page }) => {
    const both = page.getByRole("radio", { name: "Both ways" });
    await both.focus();
    await page.keyboard.press("ArrowDown");
    const toChurch = page.getByRole("radio", { name: "To church only" });
    await expect(toChurch).toBeChecked();
    await expect(page.locator("label", { has: toChurch })).toHaveCSS("outline-style", "solid");
  });

  test("a field reads out its hint and error", async ({ page }) => {
    await expect(page.getByLabel("Street address")).toHaveAccessibleDescription(
      "Our approved drivers and the coordinator can see this.",
    );
    const phone = page.getByLabel("Mobile number");
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    await expect(phone).toHaveAccessibleDescription("Enter a 10-digit phone number");
  });

  test("a busy button keeps focus and says what it is doing", async ({ page }) => {
    const busy = page.getByRole("button", { name: "Requesting your ride" });
    await busy.focus();
    await expect(busy).toBeFocused();
    await expect(busy).toHaveAttribute("aria-disabled", "true");
  });

  test("text is never smaller than 14px, and fields are at least 16px", async ({ page }) => {
    const sizes = await page.locator("main *").evaluateAll((elements) =>
      elements.map((element) => ({
        isField: element.matches("input"),
        size: parseFloat(getComputedStyle(element).fontSize),
      })),
    );
    expect(Math.min(...sizes.map(({ size }) => size))).toBeGreaterThanOrEqual(14);
    expect(
      Math.min(...sizes.filter((s) => s.isField).map((s) => s.size)),
    ).toBeGreaterThanOrEqual(16);
  });
});
