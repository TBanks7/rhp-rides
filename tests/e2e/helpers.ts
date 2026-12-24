/** Steps and checks shared by the browser tests. */
import AxeBuilder from "@axe-core/playwright";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import {
  addressOf,
  COORDINATOR_TOKEN,
  testToken,
  type ServerName,
  type SIGNED_IN,
} from "./servers";

/** Fails the test if the browser reports any error, including a blocked script or style. */
export function watchForErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // The browser logs the 404 itself, which is what that page is meant to send.
    if (message.type() === "error" && !message.text().includes("404"))
      errors.push(message.text());
  });
  return errors;
}

export const sidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );

/** Nothing for a screen reader to trip on, no sideways scrolling, and easy to tap. */
export async function expectGoodPage(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Next.js swaps the title a moment after the page when moving between pages.
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
  expect(await sidewaysScroll(page)).toBe(0);

  const tooSmall = await page
    .locator("button, a, input:not([type=hidden]), select, summary, label:has(input)")
    .evaluateAll((elements) =>
      elements
        // Taps on a radio button or box land on the large row around it. A link
        // inside a sentence may be the height of the text.
        .filter((element) => !(element.matches("input") && element.closest("label")))
        .filter((element) => !element.matches("label a"))
        // The hidden trap for programs that fill in every box.
        .filter((element) => !element.closest("[aria-hidden=true]"))
        .filter((element) => element.checkVisibility())
        .filter((element) => element.getBoundingClientRect().height < 48)
        .map((element) => element.outerHTML.slice(0, 100)),
    );
  expect(tooSmall, "too small to tap").toEqual([]);
}

function addCookie(context: BrowserContext, name: string, value: string) {
  // Secure cookies need an https address here. Browsers still send them to
  // localhost, where the tests run.
  const url = "https://localhost";
  return context.addCookies([
    { name, value, url, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

/** Gives this browser the phone of someone the test databases already know. */
export const signInAs = (context: BrowserContext, firstName: (typeof SIGNED_IN)[number]) =>
  addCookie(context, "__Host-rhp_people", testToken(firstName));

/**
 * Opens the board on a device that is already signed in. One test types the
 * real password. If they all did at the same moment, the limit on password
 * tries would rightly slow them down.
 */
export async function openBoard(page: Page, server: ServerName = "thursday") {
  await addCookie(page.context(), "__Host-rhp_coordinator", COORDINATOR_TOKEN);
  await page.goto(`${addressOf(server)}/board`);
  await expect(page).toHaveURL(/\/board$/);
}

export const next = (page: Page) => page.getByRole("button", { name: "Continue" }).click();

export async function fillPerson(page: Page, firstName: string, phone = "705-555-0188") {
  await page.getByLabel("First name").fill(firstName);
  await page.getByLabel("Last name").fill("Invented");
  await page.getByLabel("Mobile number").fill(phone);
  await next(page);
}

export async function fillPlace(page: Page) {
  await page.getByRole("radio", { name: "Trent University" }).check();
  await page.getByLabel("Street address").fill("12 Example Street");
  await next(page);
}

export async function fillTrip(page: Page, { adult = true } = {}) {
  await page.getByRole("radio", { name: "Both ways" }).check();
  await page.getByLabel("Ready from").selectOption("09:15");
  await page
    .getByRole("group", { name: "Is an adult" })
    .or(page.getByRole("radiogroup", { name: "Is an adult" }))
    .getByRole("radio", { name: adult ? "Yes" : "No", exact: true })
    .check();
}

/** Asks for a ride as a brand new person, and ends on their ride page. */
export async function requestRide(
  page: Page,
  firstName: string,
  server: ServerName = "thursday",
) {
  await page.goto(`${addressOf(server)}/ride`);
  await fillPerson(page, firstName);
  await fillPlace(page);
  await fillTrip(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByRole("button", { name: "Cancel my ride" })).toBeVisible();
}
