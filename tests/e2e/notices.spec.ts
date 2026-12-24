/**
 * Notifications in a real browser. Google's and Apple's servers are replaced:
 * the browser gives out an invented push address, and messages are handed
 * straight to our background script. Real phones are checked by hand.
 */
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  expectGoodPage,
  fillPerson,
  fillPlace,
  fillTrip,
  openBoard,
  requestRide,
  signInAs,
  watchForErrors,
} from "./helpers";
import { addressOf } from "./servers";

/**
 * Lets this browser turn notifications on. The address has the right shape but
 * leads nowhere, so every message sent to it fails.
 */
async function allowNotices(context: BrowserContext) {
  await context.addInitScript(() => {
    // The real permission box cannot be tapped from a test.
    let permission = localStorage.getItem("test-permission") ?? "default";
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => {
      permission = "granted";
      localStorage.setItem("test-permission", permission);
      return "granted";
    };
    const saved = () => {
      const json = localStorage.getItem("test-subscription");
      return json ? { toJSON: () => JSON.parse(json) } : null;
    };
    PushManager.prototype.getSubscription = async () => saved() as PushSubscription | null;
    PushManager.prototype.subscribe = async () => {
      const pair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveBits"],
      );
      const text = (bytes: Uint8Array) =>
        btoa(String.fromCharCode(...bytes))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replaceAll("=", "");
      const key = await crypto.subtle.exportKey("raw", pair.publicKey);
      const keys = {
        p256dh: text(new Uint8Array(key)),
        auth: text(crypto.getRandomValues(new Uint8Array(16))),
      };
      const endpoint = `https://nowhere-for-tests.push.services.mozilla.com/${crypto.randomUUID()}`;
      localStorage.setItem("test-subscription", JSON.stringify({ endpoint, keys }));
      return saved() as PushSubscription;
    };
  });
}

const QUESTION = "Want to know when you have a driver?";

test("a rider turns notifications on after asking, then off again", async ({
  page,
  context,
}) => {
  await allowNotices(context);
  const errors = watchForErrors(page);
  await requestRide(page, "Nadia");
  await expect(page.getByRole("heading", { name: QUESTION })).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Notifications are on.")).toBeVisible();
  await expectGoodPage(page);

  await page.reload();
  await expect(page.getByRole("button", { name: "Cancel my ride" })).toBeVisible();
  await expect(page.getByRole("heading", { name: QUESTION })).toBeHidden();

  await page.goto("/me");
  const onThisPhone = page.getByRole("switch", { name: "On this phone" });
  await expect(onThisPhone).toBeChecked();
  await expectGoodPage(page);
  const thursdays = page.getByRole("switch", { name: "Ask me on Thursdays" });
  await expect(thursdays).toBeChecked();
  await thursdays.click();
  await expect(thursdays).not.toBeChecked();
  await expect(thursdays).not.toHaveAttribute("aria-disabled");
  await onThisPhone.click();
  await expect(onThisPhone).not.toBeChecked();
  await page.reload();
  await expect(onThisPhone).not.toBeChecked();
  await expect(thursdays).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("'Not now' hides the question", async ({ page, context }) => {
  await allowNotices(context);
  await requestRide(page, "Nora");
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("heading", { name: QUESTION })).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Cancel my ride" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: QUESTION })).toBeHidden();
});

test("someone who blocked notifications is told how to change that, and not asked", async ({
  page,
  context,
}) => {
  await context.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "denied" }),
  );
  await requestRide(page, "Noel");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: QUESTION })).toBeHidden();
  await page.goto("/me");
  await expect(page.getByText("Notifications are blocked here.")).toBeVisible();
  await expectGoodPage(page);
});

test("an iPhone shows how to add the app to the Home Screen first", async ({ browser }) => {
  const context = await browser.newContext({ userAgent: devices["iPhone 15"].userAgent });
  const page = await context.newPage();
  await requestRide(page, "Imani");
  await expect(page.getByRole("button", { name: "Turn on" })).toBeHidden();
  await page.getByRole("button", { name: "Show me how" }).click();
  await expect(page.getByText("Tap Add to Home Screen")).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Get a code" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A code for Imani");
  await context.close();
});

/** A code from someone's phone, typed into an app that does not know them. */
async function readCode(page: Page) {
  await page.goto("/code");
  await page.getByRole("button", { name: "Get a code" }).click();
  return (await page.getByText(/^\d{3} \d{3}$/).textContent())!;
}

test("a code signs a rider in to the Home Screen app, once", async ({ browser }) => {
  const known = await (await browser.newContext()).newPage();
  await requestRide(known, "Codie");
  const code = await readCode(known);
  await expectGoodPage(known);

  const app = await (await browser.newContext()).newPage();
  await app.goto("/code");
  await app.getByRole("button", { name: "Continue" }).click();
  await expect(app.getByText("Enter the 6 numbers")).toBeVisible();
  await expectGoodPage(app);
  await app.getByLabel("Code").fill(code);
  await app.getByRole("button", { name: "Continue" }).click();
  await expect(app.getByRole("heading", { name: "Hi Codie" })).toBeVisible();
  expect(app.url()).not.toMatch(/\d{6}/);

  const other = await (await browser.newContext()).newPage();
  await other.goto("/code");
  await other.getByLabel("Code").fill(code);
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByText("That didn’t match.")).toBeVisible();
});

test("a driver's code also needs the end of their number", async ({ browser }) => {
  const context = await browser.newContext();
  await signInAs(context, "Tunde");
  const code = await readCode(await context.newPage());
  const app = await (await browser.newContext()).newPage();
  await app.goto("/code");
  await app.getByLabel("Code").fill(code);
  await app.getByRole("button", { name: "Continue" }).click();
  const digits = app.getByLabel("Last four digits");
  await expect(digits).toBeVisible();
  await expectGoodPage(app);
  await digits.fill("0103");
  await app.getByRole("button", { name: "Continue" }).click();
  await expect(app).toHaveURL(/\/drive$/);
  await expect(app.getByRole("heading", { name: "Rides you could take" })).toBeVisible();
});

test("a failed notification does not stop a driver taking a ride", async ({ browser }) => {
  const riderContext = await browser.newContext();
  await allowNotices(riderContext);
  const rider = await riderContext.newPage();
  await rider.goto("/ride");
  await fillPerson(rider, "Nuru");
  await rider.getByRole("radio", { name: "Portage Place" }).check();
  await rider.getByLabel("Street address").fill("77 Example Street");
  await rider.getByRole("button", { name: "Continue" }).click();
  await fillTrip(rider);
  await rider.getByRole("checkbox").check();
  await rider.getByRole("button", { name: "Request my ride" }).click();
  await rider.getByRole("button", { name: "Turn on" }).click();
  await expect(rider.getByText("Notifications are on.")).toBeVisible();

  const driverContext = await browser.newContext();
  await signInAs(driverContext, "Samuel");
  const driver = await driverContext.newPage();
  await driver.goto("/drive");
  const ride = driver.getByRole("listitem").filter({ hasText: "77 Example Street" });
  const started = Date.now();
  await ride.getByRole("button", { name: /^Take/ }).first().click();
  await expect(driver.getByText("Nuru").first()).toBeVisible();
  // Did not wait for the message that could not be delivered.
  expect(Date.now() - started).toBeLessThan(5000);
  await rider.reload();
  await expect(rider.getByText(/Samuel/).first()).toBeVisible();
});

test("the coordinator turns them on, and sees who else has them", async ({ page, context }) => {
  await allowNotices(context);
  const errors = watchForErrors(page);
  await openBoard(page, "saturday");
  const home = addressOf("saturday");
  const ask = page.getByRole("switch", { name: "Want to know when something needs you?" });
  await expect(ask).not.toBeChecked();
  await expectGoodPage(page);
  await ask.click();
  await expect(ask).toBeHidden();
  await page.goto(`${home}/board/settings`);
  await expect(page.getByRole("switch", { name: "On this device" })).toBeChecked();
  await expectGoodPage(page);
  await page.goto(`${home}/board/people?list=drivers`);
  await expect(page.getByText("Notifications not on").first()).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("link", { name: /^Grace/ }).click();
  await expect(page.getByText("Notifications are not on, so call or message")).toBeVisible();
  await expectGoodPage(page);
  expect(errors).toEqual([]);
});

test("the board and driving lead to each other, only on a device signed in to both", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Open the board" })).toBeHidden();
  await openBoard(page);
  await expect(page.getByRole("link", { name: "My driving" })).toBeHidden();
  await signInAs(context, "Ben");
  await page.goto("/board");
  await page.getByRole("link", { name: "My driving" }).click();
  await expect(page).toHaveURL(/\/drive$/);
  await page.goto("/");
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Open the board" }).click();
  await expect(page).toHaveURL(/\/board$/);
});

test("the background script shows a notification and opens the right page", async ({
  page,
  context,
}) => {
  await allowNotices(context);
  await context.grantPermissions(["notifications"]);
  await page.goto("/ride");
  await fillPerson(page, "Wren");
  await fillPlace(page);
  await fillTrip(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Request my ride" }).click();
  const workerStarts = context.waitForEvent("serviceworker");
  await page.getByRole("button", { name: "Turn on" }).click();
  const worker = await workerStarts;
  await expect(page.getByText("Notifications are on.")).toBeVisible();

  const shownFor = (data: string | null) =>
    worker.evaluate(async (message) => {
      const scope = self as unknown as {
        registration: { showNotification: (...all: unknown[]) => Promise<void> };
        clients: { openWindow: (address: string) => Promise<null> };
      };
      const shown: { title: string; body: string; opened?: string }[] = [];
      let data: unknown;
      scope.registration.showNotification = async (title, options) => {
        const { body, data: page } = options as { body: string; data: unknown };
        shown.push({ title: String(title), body });
        data = page;
      };
      scope.clients.openWindow = async (address) => {
        shown[0]!.opened = address;
        return null;
      };
      const push = new Event("push") as Event & Record<string, unknown>;
      push.waitUntil = () => undefined;
      push.data = message === null ? null : { json: () => JSON.parse(message) };
      self.dispatchEvent(push);
      const tap = new Event("notificationclick") as Event & Record<string, unknown>;
      tap.waitUntil = () => undefined;
      tap.notification = { close: () => undefined, data };
      self.dispatchEvent(tap);
      return shown;
    }, data);

  const send = (navigate: string) =>
    JSON.stringify({
      web_push: 8030,
      notification: { title: "RHP Rides", body: "Hi", navigate },
    });
  const home = addressOf("thursday");
  expect(await shownFor(send(`${home}/ride`))).toEqual([
    { title: "RHP Rides", body: "Hi", opened: `${home}/ride` },
  ]);
  // Never leads outside the app, and an empty message still shows something.
  expect((await shownFor(send("https://example.org/")))[0]?.opened).toBe("/");
  expect((await shownFor(null))[0]?.body).toBe("Something has changed. Tap to see.");
  // Nothing from any page is kept on the phone.
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
});

test("the app can be added to a Home Screen", async ({ page, request }) => {
  await page.goto("/");
  const address = await page.locator("link[rel=manifest]").getAttribute("href");
  const manifest = await (await request.get(address!)).json();
  expect(manifest).toMatchObject({ name: "RHP Rides", display: "standalone", start_url: "/" });
  const icons = manifest.icons.map((icon: { src: string }) => icon.src);
  const apple = await page.locator("link[rel=apple-touch-icon]").getAttribute("href");
  for (const path of [...icons, apple, "/badge.png"]) {
    const response = await request.get(path);
    expect(response.headers()["content-type"], path).toBe("image/png");
  }
});

test("the scheduled job refuses anyone without the secret", async ({ request }) => {
  expect((await request.get("/api/daily")).status()).toBe(401);
});
