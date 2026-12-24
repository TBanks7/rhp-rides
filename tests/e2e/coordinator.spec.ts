import { expect, test } from "@playwright/test";
import { TEST_PASSWORD } from "../test-env";
import {
  expectGoodPage,
  fillPerson,
  fillPlace,
  fillTrip,
  next,
  requestRide,
  signInAs,
  openBoard,
  watchForErrors,
} from "./helpers";

const PRIVATE = ["/board", "/board/add", "/board/people", "/board/settings"];

test("only the coordinator's password opens the board", async ({ page, context }) => {
  await signInAs(context, "Ada");
  for (const path of PRIVATE) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/board\/login$/);
  }
  await expectGoodPage(page);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That password isn’t right")).toBeVisible();

  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/board$/);
  // "Sign out all" is covered by the database tests. Here it would sign out
  // the other tests that are running at the same time.
  await page.goto("/board/settings");
  await page.getByRole("button", { name: "Sign out of this device" }).click();
  await expect(page).toHaveURL(/\/board\/login$/);
  await page.goto("/board");
  await expect(page).toHaveURL(/\/board\/login$/);
});

test("the board counts, searches and filters, without names in the address", async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await openBoard(page);
  await expect(page.getByText("Need a driver", { exact: true })).toBeVisible();
  await expectGoodPage(page);

  await page.getByLabel("Name or place").fill("ada ex");
  // The cars further down name their riders too, so look only at the full rows.
  const rows = page.getByRole("link", { name: /^Ada Example 2 people, near/ });
  await expect(rows).toHaveCount(1);
  await expect(page.getByText(/^1 of \d+ requests$/)).toBeVisible();
  expect(page.url()).not.toMatch(/ada/i);
  await rows.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ada Example");
  await expect(page.getByText("705-555-0111")).toBeVisible();
  await expectGoodPage(page);
  expect(errors).toEqual([]);
});

test("the board uses a laptop's width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openBoard(page);
  const main = await page.getByRole("main").boundingBox();
  expect(main?.width).toBeGreaterThan(900);
  await expectGoodPage(page);
});

test("a late request reaches 'Needs you' and can be opened to drivers", async ({ browser }) => {
  const rider = await (await browser.newContext()).newPage();
  await requestRide(rider, "Latecomer", "saturday");
  const board = await (await browser.newContext()).newPage();
  await openBoard(board, "saturday");
  const card = board
    .getByRole("listitem")
    .filter({ has: board.getByRole("heading", { name: "Latecomer Invented" }) });
  await expect(card.getByText("Asked after the cutoff")).toBeVisible();
  await card.getByRole("button", { name: "Open to drivers" }).click();
  await expect(card).toHaveCount(0);
  await rider.reload();
  await expect(rider.getByText("Finding you a driver")).toHaveCount(2);
});

test("the coordinator adds someone who phoned, changes and cancels it", async ({ page }, {
  repeatEachIndex,
}) => {
  const name = `Phoned${repeatEachIndex}`;
  await openBoard(page);
  await page.getByRole("link", { name: "Add a request" }).click();
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Someone new" }).click();
  await fillPerson(page, name);
  await fillPlace(page);
  await fillTrip(page, { adult: false });
  await page.getByRole("button", { name: "Add this request" }).click();
  await expect(page.getByText("Tell them first, then tick this box")).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Add this request" }).click();
  await expect(page).toHaveURL(/\/board$/);

  const card = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: `${name} Invented` }) });
  await expect(card.getByText("No adult is travelling")).toBeVisible();
  await card.getByRole("link", { name: "Choose a driver" }).click();
  await page.getByRole("link", { name: "Change" }).click();
  await expectGoodPage(page);
  await page.getByRole("radio", { name: "Severn Court" }).check();
  await next(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Severn Court")).toBeVisible();

  await page.getByRole("button", { name: "Cancel this request" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByText("This request was cancelled.")).toBeVisible();
});

test("settings change a later Sunday, and reject times out of order", async ({ page }) => {
  await openBoard(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await expectGoodPage(page);
  // The last of the four, so the other tests' Sunday is left alone.
  const fold = page.locator("details", { hasText: "Sunday, 17 January" });
  await fold.locator("summary").click();
  await expectGoodPage(page);
  await fold.getByLabel("Pickup until").fill("08:00");
  await fold.getByRole("button", { name: "Save" }).click();
  await expect(fold.getByLabel("Pickup until")).toHaveAttribute("aria-invalid", "true");
  await fold.getByLabel("Pickup until").fill("10:00");
  await fold.getByLabel("Notice for everyone").fill("Invented notice");
  await fold.getByRole("checkbox").check();
  await fold.getByRole("button", { name: "Save" }).click();
  await expect(fold.getByText("Saved", { exact: true })).toBeVisible();
  await expect(fold.locator("summary")).toContainText("No rides");

  await page.goto("/board?sunday=2027-01-17");
  await expect(page.getByText("Nobody had asked for a ride.")).toBeVisible();
  await expect(page.getByText("Invented notice")).toBeVisible();
});

test("changing this Sunday warns first, and editing again takes the warning away", async ({
  page,
}) => {
  await openBoard(page);
  await page.goto("/board/settings");
  const fold = page.locator("details", { hasText: "Sunday, 27 December" });
  await fold.locator("summary").click();
  await fold.getByRole("checkbox").check();
  await fold.getByRole("button", { name: "Save" }).click();
  await expect(fold.getByRole("alert")).toContainText("requests");
  await expect(fold.getByRole("button", { name: "Save anyway" })).toBeVisible();
  // Nothing is saved, because the other tests need this Sunday.
  await fold.getByRole("checkbox").uncheck();
  await expect(fold.getByRole("button", { name: "Save anyway" })).toBeHidden();
  await page.reload();
  await expect(fold.locator("summary")).toContainText("Service at 10:00 AM");
});
