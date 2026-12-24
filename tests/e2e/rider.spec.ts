import { expect, test } from "@playwright/test";
import {
  expectGoodPage,
  fillPerson,
  fillPlace,
  fillTrip,
  next,
  requestRide,
  signInAs,
  watchForErrors,
} from "./helpers";
import { addressOf } from "./servers";

test("a new rider asks for a ride, and nothing personal enters the address", async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const addresses: string[] = [];
  page.on("request", (request) => addresses.push(request.url()));

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sunday, 27 December");
  await page.getByRole("link", { name: "I need a ride" }).click();
  await expectGoodPage(page);
  await fillPerson(page, "Zainab");
  await expectGoodPage(page);
  await fillPlace(page);
  await expectGoodPage(page);
  await fillTrip(page);
  await page.getByRole("button", { name: "One more" }).click();
  await page.getByLabel("Note for the driver").fill("Blue door");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Request my ride" }).click();

  await expect(page.getByText("Finding you a driver")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "To church" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ride home" })).toBeVisible();
  await expect(page.getByText("2 people")).toBeVisible();
  await expectGoodPage(page);
  expect(addresses.join("\n")).not.toMatch(/Zainab|0188|Example|Blue/i);
  expect(errors).toEqual([]);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hi Zainab" })).toBeVisible();
  await expectGoodPage(page);
});

test("each step explains what is missing and moves to it", async ({ page }) => {
  await page.goto("/ride");
  await next(page);
  await expect(page.getByLabel("First name")).toBeFocused();
  await expect(page.getByLabel("First name")).toHaveAccessibleDescription(
    /Enter your first name/,
  );
  await expectGoodPage(page);
  await fillPerson(page, "Zainab");
  await next(page);
  await expect(page.getByText("Step 2 of 3")).toBeVisible();
  await fillPlace(page);
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByText("Choose a time")).toHaveCount(2);
  await expectGoodPage(page);
});

test("the phone's Back button goes back one step and keeps the answers", async ({ page }) => {
  await page.goto("/ride");
  await fillPerson(page, "Zainab");
  await fillPlace(page);
  await expect(page.getByText("Step 3 of 3")).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Street address")).toHaveValue("12 Example Street");
  await page.goBack();
  await expect(page.getByLabel("First name")).toHaveValue("Zainab");
  await page.goForward();
  await expect(page.getByLabel("Street address")).toHaveValue("12 Example Street");
});

test("a lost connection keeps everything that was typed", async ({ page, context }) => {
  await page.goto("/ride");
  await fillPerson(page, "Zainab");
  await fillPlace(page);
  await fillTrip(page);
  await page.getByLabel("Note for the driver").fill("Blue door");
  await page.getByRole("checkbox").check();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByText("That didn’t go through")).toBeVisible();
  await expect(page.getByLabel("Note for the driver")).toHaveValue("Blue door");
  await expect(page.getByRole("radio", { name: "Both ways" })).toBeChecked();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByText("Finding you a driver")).toHaveCount(2);
});

test("a rider changes to one way, then cancels, then asks again", async ({ page }) => {
  await requestRide(page, "Changer");
  await page.getByRole("link", { name: "Change" }).click();
  await expect(page.getByLabel("Street address")).toHaveValue("12 Example Street");
  await next(page);
  await page.getByRole("radio", { name: "Home only" }).check();
  await expect(page.getByLabel("Ready from")).toBeHidden();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Finding you a driver")).toHaveCount(1);
  await expect(page.getByText("Ride cancelled")).toHaveCount(1);

  await page.getByRole("button", { name: "Cancel my ride" }).click();
  await expectGoodPage(page);
  await page.getByRole("button", { name: "Keep my ride" }).click();
  await expect(page.getByText("Finding you a driver")).toBeVisible();
  await page.getByRole("button", { name: "Cancel my ride" }).click();
  await page.getByRole("button", { name: "Yes, cancel my ride" }).click();
  await expect(page.getByText("Ride cancelled")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Request again" })).toBeVisible();
});

test("a confirmed rider can call their driver, and one waiting is told nothing", async ({
  browser,
}) => {
  const ada = await browser.newContext();
  await signInAs(ada, "Ada");
  const page = await ada.newPage();
  await page.goto("/ride");
  await expect(page.getByText("Ben is picking you up")).toBeVisible();
  await expect(page.getByText("Ben is driving you home")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call" }).first()).toHaveAttribute(
    "href",
    "tel:+17055550101",
  );
  await expectGoodPage(page);

  const mercy = await browser.newContext();
  await signInAs(mercy, "Mercy");
  const waiting = await mercy.newPage();
  await waiting.goto("/ride");
  await expect(waiting.getByText("Finding you a driver").first()).toBeVisible();
  expect(await waiting.content()).not.toMatch(/Grace|5550102/);
});

test("a family shares one phone", async ({ page }) => {
  await requestRide(page, "Mum");
  await page.goto("/");
  await page.getByRole("link", { name: "Not Mum?" }).click();
  await expectGoodPage(page);
  await page.getByRole("button", { name: "Someone else" }).click();
  await expect(page.getByRole("link", { name: "Choose your name" })).toBeVisible();
  await requestRide(page, "Son");
  await page.goto("/switch");
  await page.getByRole("button", { name: "Mum" }).click();
  await expect(page.getByRole("heading", { name: "Hi Mum" })).toBeVisible();

  await page.getByRole("link", { name: "My details" }).click();
  await expectGoodPage(page);
  await page.getByLabel("First name").fill("Mother");
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out of this phone" }).click();
  await page.getByRole("button", { name: "Yes, sign out" }).click();
  await page.waitForURL("/");
  await page.goto("/switch");
  await expect(page.getByRole("button", { name: "Son" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mother" })).toBeHidden();
});

test("a late rider is warned first and goes to the coordinator", async ({ page }) => {
  await page.goto(`${addressOf("saturday")}/ride`);
  await expect(page.getByText("can’t promise a ride")).toBeVisible();
  await requestRide(page, "Late", "saturday");
  await expect(page.getByText("We have your request")).toHaveCount(2);
});

test("a regular taps once, or says not this week", async ({ page, context }) => {
  await signInAs(context, "Regular");
  await page.goto("/");
  await expect(
    page.getByText("2 people, adult travelling, near Trent University"),
  ).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("button", { name: "Not this week" }).click();
  await expect(page.getByRole("heading", { name: "OK Regular, not this week" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "OK Regular, not this week" })).toBeVisible();
});

test("'Yes, same as usual' finishes in one tap", async ({ page, context }) => {
  await signInAs(context, "Steady");
  await page.goto("/");
  await page.getByRole("button", { name: "Yes, same as usual" }).click();
  await expect(page.getByText("Finding you a driver")).toHaveCount(2);
});

test("a stranger never receives the coordinator's number", async ({ page }) => {
  const received: string[] = [];
  page.on("response", async (response) => {
    received.push(await response.text().catch(() => ""));
  });
  for (const path of ["/", "/ride", "/drive", "/go", "/privacy", "/board/login"]) {
    await page.goto(path, { waitUntil: "networkidle" });
  }
  expect(received.join("\n")).not.toContain("7055550100");
});
