import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  expectGoodPage,
  fillPlace,
  fillTrip,
  openBoard,
  requestRide,
  sidewaysScroll,
  signInAs,
  watchForErrors,
} from "./helpers";
import { addressOf, type ServerName, type SIGNED_IN } from "./servers";

const phone = async (browser: Browser, who?: (typeof SIGNED_IN)[number]) => {
  const context = await browser.newContext();
  if (who) await signInAs(context, who);
  return context.newPage();
};

/** The open ride at a place, on a driver's page. */
const openRide = (page: Page, title: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title, exact: true, level: 3 }) });

async function signUp(page: Page, firstName: string, number: string) {
  await page.getByLabel("First name").fill(firstName);
  await page.getByLabel("Last name").fill("Invented");
  await page.getByLabel("Mobile number").fill(number);
  await page.getByLabel("Where do you usually drive from?").selectOption("Severn Court");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Sign up to drive" }).click();
}

test("a new driver signs up, is approved, says yes, takes a ride and backs out", async ({
  browser,
}, { repeatEachIndex }) => {
  test.slow();
  const name = `Wade${repeatEachIndex}`;
  const rider = `Passenger${repeatEachIndex}`;
  const passenger = await phone(browser);
  await requestRide(passenger, rider);

  // Signing up. Nothing about any ride is sent before approval, not even a count.
  const driver = await phone(browser);
  const errors = watchForErrors(driver);
  await driver.goto("/");
  await driver.getByRole("link", { name: "I can drive" }).click();
  await expectGoodPage(driver);
  await driver.getByRole("button", { name: "Sign up to drive" }).click();
  await expect(driver.getByLabel("First name")).toBeFocused();
  await expect(driver.getByText("Tick this box if your vehicle is insured")).toBeVisible();
  await expectGoodPage(driver);
  await signUp(driver, name, "705-555-0190");
  await expect(driver.getByRole("heading", { level: 1 })).toHaveText(`Thanks, ${name}`);
  await expect(driver.getByRole("link", { name: "Tell the coordinator" })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/17055550100\?text=/,
  );
  await expectGoodPage(driver);
  expect(await driver.content()).not.toMatch(/Example Street|near Trent/);

  // The coordinator approves and gets the link once.
  const board = await phone(browser);
  await openBoard(board);
  await board.getByRole("link", { name: "Check and approve" }).click();
  await expectGoodPage(board);
  await board.getByRole("link", { name: `${name} Invented` }).click();
  await expect(board.getByText("705-555-0190 is really their number")).toBeVisible();
  await expectGoodPage(board);
  await board.getByRole("button", { name: `Approve ${name}` }).click();
  const link = (await board.getByText(/\/go#/).textContent())!;
  await expect(board.getByText("Approved driver")).toBeVisible();
  await expectGoodPage(board);
  await board.reload();
  await expect(board.getByText(/\/go#/)).toHaveCount(0);

  // Approved, but this phone has not opened the link yet.
  await driver.goto("/drive");
  await expect(driver.getByRole("heading", { level: 1 })).toHaveText(
    "You’re approved to drive",
  );
  expect(await driver.content()).not.toMatch(/Example Street|near Trent/);

  const sent: string[] = [];
  driver.on("request", (request) => sent.push(request.url()));
  await driver.goto(link);
  await expect(driver).toHaveURL(/\/go$/);
  await expect(driver.getByLabel("Last four digits")).toBeHidden();
  await expectGoodPage(driver);
  await driver.getByRole("button", { name: `Continue as ${name}` }).click();
  await expect(
    driver.getByRole("heading", { name: "Can you drive this Sunday?" }),
  ).toBeVisible();
  expect(sent.join("\n")).not.toContain(link.split("#")[1]);
  await expectGoodPage(driver);

  // Tapping a ride first asks for seats, then comes back to it.
  const ride = openRide(driver, "1 person near Trent University").filter({
    hasText: "12 Example Street",
  });
  await expect(ride.first()).toBeVisible();
  expect(await driver.content()).not.toMatch(new RegExp(`${rider}|0188`));
  await ride.first().getByRole("link", { name: "Take this ride" }).click();
  await expect(driver.getByText("then you can take the ride")).toBeVisible();
  await driver.getByRole("button", { name: "Yes, I can drive" }).click();
  await expect(driver).toHaveURL(/\/drive#ride-/);

  // Several tests ask for the same kind of ride, so take them until it is ours.
  const mine = driver.getByRole("heading", { name: `${rider} Invented` });
  await driver.getByRole("link", { name: "Change seats or direction" }).click();
  for (let seats = 3; seats < 7; seats++) {
    await driver.getByRole("button", { name: "One more" }).click();
  }
  await driver.getByRole("button", { name: "Save changes" }).click();
  await expect(driver.getByRole("heading", { name: "Your rides" })).toBeVisible();
  for (let tries = 0; tries < 6 && (await mine.count()) === 0; tries++) {
    const rows = await driver.getByRole("button", { name: "I can’t take this one" }).count();
    await ride.first().getByRole("button", { name: "Take this ride" }).click();
    await expect
      .poll(() => driver.getByRole("button", { name: "I can’t take this one" }).count())
      .toBeGreaterThan(rows);
  }
  await expect(mine).toHaveCount(2);
  const card = driver
    .getByRole("listitem")
    .filter({ has: mine })
    .filter({ hasText: "ready from" });
  await expect(card.getByText("705-555-0188")).toBeVisible();
  await expect(card.getByRole("link", { name: "Open in maps" })).toHaveAttribute(
    "href",
    "geo:0,0?q=12%20Example%20Street%2C%20Peterborough%2C%20Ontario",
  );
  // The day's buttons wait for the day.
  await expect(driver.getByRole("button", { name: "Picked up" })).toHaveCount(0);
  await expectGoodPage(driver);
  await passenger.reload();
  await expect(passenger.getByText(`${name} is picking you up`)).toBeVisible();

  // Backing out: the rider goes to the top of the board, and the details are gone.
  await driver.getByRole("button", { name: "I can’t make it this Sunday" }).click();
  await expectGoodPage(driver);
  await driver.getByRole("button", { name: "Yes, I can’t make it" }).click();
  await expect(
    driver.getByRole("heading", { name: `OK ${name}, not this week` }),
  ).toBeVisible();
  expect(await driver.content()).not.toMatch(new RegExp(`${rider}|0188`));
  await board.goto("/board");
  const urgent = board
    .getByRole("listitem")
    .filter({ has: board.getByRole("heading", { name: `${rider} Invented` }) });
  await expect(urgent.getByText("Their driver backed out")).toBeVisible();
  await passenger.reload();
  await expect(passenger.getByText("We’re finding you another driver")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("a private link on a new phone needs the right four digits", async ({ browser }) => {
  const board = await phone(browser);
  await openBoard(board, "saturday");
  await board.getByRole("link", { name: "People", exact: true }).click();
  await board.getByRole("link", { name: /^Drivers \(/ }).click();
  await expectGoodPage(board);
  await board.getByLabel("Name").fill("tun");
  await board.getByRole("link", { name: "Tunde Placeholder" }).click();
  await board.getByRole("button", { name: "Create new private link" }).click();
  await expect(board.getByText("their phones will be signed out")).toBeVisible();
  await board.getByRole("button", { name: "Yes, make a new link" }).click();
  const link = (await board.getByText(/\/go#/).textContent())!;

  const page = await phone(browser);
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi Tunde");
  await expectGoodPage(page);
  await page.getByLabel("Last four digits").fill("1234");
  await page.getByRole("button", { name: "Continue as Tunde" }).click();
  await expect(page.getByText("You have 4 tries left")).toBeVisible();
  await page.getByLabel("Last four digits").fill("0103");
  await page.getByRole("button", { name: "Continue as Tunde" }).click();
  await expect(page.getByRole("heading", { name: "You’re driving" })).toBeVisible();

  // The replaced phone is signed out, and a damaged link says what to do.
  const old = await phone(browser, "Tunde");
  await old.goto(`${addressOf("saturday")}/drive`);
  await expect(old.getByRole("heading", { level: 1 })).toHaveText("Sign up to drive");
  await old.goto(`${addressOf("saturday")}/go#half-a-link`);
  await expect(old.getByRole("heading", { level: 1 })).toHaveText("This link doesn’t work");
  // A refresh loses the secret, which does not mean that the link is bad.
  await old.reload();
  await expect(old.getByRole("heading", { level: 1 })).toHaveText("Open your link again");
  await expectGoodPage(old);
});

test("a late request is offered to one driver, who accepts", async ({ browser }, {
  repeatEachIndex,
}) => {
  const name = `Overdue${repeatEachIndex}`;
  const rider = await phone(browser);
  await requestRide(rider, name, "saturday");

  const board = await phone(browser);
  await openBoard(board, "saturday");
  await board
    .getByRole("listitem")
    .filter({ has: board.getByRole("heading", { name: `${name} Invented` }) })
    .getByRole("link", { name: "Choose a driver" })
    .click();
  await expect(board.getByRole("heading", { name: "Choose a driver" })).toBeVisible();
  await expectGoodPage(board);
  await board.getByRole("radio", { name: /^Samuel Testing/ }).check();
  await board.getByRole("radio", { name: "Home only", exact: true }).check();
  await board.getByRole("button", { name: "Give them this ride" }).click();
  await expect(board.getByText("Ride home: Waiting for a reply, Samuel")).toBeVisible();
  const ask = board.getByRole("link", { name: "Ask Samuel on WhatsApp" });
  expect(decodeURIComponent((await ask.getAttribute("href"))!)).toContain(
    "1 person near Trent University. Accept or decline here: http://localhost:3101/drive",
  );
  await expectGoodPage(board);

  const samuel = await phone(browser, "Samuel");
  await samuel.goto(addressOf("saturday"));
  await expect(samuel.getByText("The coordinator is asking you to take a ride.")).toBeVisible();
  await expectGoodPage(samuel);
  await samuel.getByRole("link", { name: "See my rides" }).click();
  const offer = samuel.getByRole("listitem").filter({
    has: samuel.getByRole("button", { name: "Accept" }),
  });
  await expect(offer.getByText("12 Example Street")).toBeVisible();
  expect(await samuel.content()).not.toContain(name);
  await expectGoodPage(samuel);
  await offer.getByRole("button", { name: "Accept" }).click();
  await expect(samuel.getByRole("heading", { name: `${name} Invented` })).toBeVisible();
  await rider.reload();
  await expect(rider.getByText("Samuel is driving you home")).toBeVisible();
});

test("on Sunday the driver and rider see each other's progress", async ({ browser }) => {
  const at = (server: ServerName, path: string) => `${addressOf(server)}${path}`;
  const ada = await phone(browser, "Ada");
  await ada.goto(at("sunday", "/ride"));
  await ada.getByRole("button", { name: "I’m ready" }).first().click();
  await expect(ada.getByText("You’ve said you’re ready")).toBeVisible();
  await expectGoodPage(ada);

  const ben = await phone(browser, "Ben");
  await ben.goto(at("sunday", "/drive"));
  const card = ben
    .getByRole("listitem")
    .filter({ has: ben.getByRole("heading", { name: "Ada Example" }) })
    .first();
  await expect(card.getByText("Ready", { exact: true })).toBeVisible();
  await expectGoodPage(ben);
  await card.getByRole("button", { name: "On my way" }).click();
  await expect(card.getByRole("button", { name: "Undo “On my way”" })).toBeVisible();
  await ada.reload();
  await expect(ada.getByText("Ben is on the way")).toBeVisible();

  await card.getByRole("button", { name: "Picked up" }).click();
  await expect(card.getByText("In your car")).toBeVisible();
  await card.getByRole("button", { name: "Undo “Picked up”" }).click();
  await card.getByRole("button", { name: "Picked up", exact: true }).click();
  await card.getByRole("button", { name: "Dropped off", exact: true }).click();
  await expect(card.getByRole("button", { name: "Undo “Dropped off”" })).toBeVisible();
  await expectGoodPage(ben);
  await ada.reload();
  // Her ride home is still to come, so nobody says goodbye yet.
  await expect(ada.getByText("You’ve arrived")).toBeVisible();
  await expect(ada.getByText("See you next Sunday")).toBeHidden();
  await ada.goto(at("sunday", "/"));
  await expect(ada.getByText("You’ve arrived")).toBeVisible();

  const home = ben
    .getByRole("listitem")
    .filter({ has: ben.getByRole("heading", { name: "Ada Example" }) })
    .last();
  await home.getByRole("button", { name: "Picked up", exact: true }).click();
  await home.getByRole("button", { name: "Dropped off", exact: true }).click();
  await expect(home.getByRole("button", { name: "Undo “Dropped off”" })).toBeVisible();
  await ada.goto(at("sunday", "/ride"));
  await expect(ada.getByText("See you next Sunday")).toHaveCount(2);
});

test("the driver's page still fits at 200% zoom and with large phone text", async ({
  browser,
}) => {
  const page = await phone(browser, "Samuel");
  await page.setViewportSize({ width: 188, height: 406 });
  await page.goto("/drive");
  await expect(page.getByRole("heading", { name: "Your rides" })).toBeVisible();
  expect(await sidewaysScroll(page)).toBe(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  expect(await sidewaysScroll(page)).toBe(0);
});

test("offering fewer seats asks which ride to give back", async ({ browser }) => {
  const ben = await phone(browser, "Ben");
  await ben.goto("/drive?answer=1");
  await ben.getByRole("button", { name: "One fewer" }).click();
  await ben.getByRole("button", { name: "One fewer" }).click();
  await ben.getByRole("button", { name: "Save changes" }).click();
  await expect(ben.getByText("These rides no longer fit")).toBeVisible();
  await expect(ben.getByLabel("Ada, 2 people, to church")).not.toBeChecked();
  await expectGoodPage(ben);
  // Nothing has changed, because other tests need these rides.
  await ben.getByRole("link", { name: "Keep it as it was" }).click();
  await expect(ben.getByRole("heading", { name: "Joy Sample" })).toBeVisible();
});

test("the coordinator answers for a driver who phoned, on a laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openBoard(page, "sunday");
  await expect(page.getByText(/^To church: \d+ seats for \d+ people$/)).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Esther Mockup" }).click();
  await expect(page.getByText("Esther hasn’t answered")).toBeVisible();
  await page.getByRole("button", { name: "Esther can drive" }).click();
  await expect(page.getByText("Esther is driving.")).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Board", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Esther Mockup", level: 3 })).toBeVisible();
});

test("a paused driver keeps the phone but loses the rides", async ({ browser }) => {
  const board = await phone(browser);
  await openBoard(board, "sunday");
  await board.getByRole("link", { name: "People", exact: true }).click();
  await board.getByRole("link", { name: /^Drivers \(/ }).click();
  await board.getByRole("link", { name: "Grace Example" }).click();
  const grace = await phone(browser, "Grace");
  await grace.goto(`${addressOf("sunday")}/drive`);
  await expect(grace.getByRole("heading", { name: "Peter Placeholder" }).first()).toBeVisible();
  await board.getByRole("button", { name: "Pause Grace" }).click();
  await board.getByRole("button", { name: "Yes, I’m sure" }).click();
  await expect(board.getByText("Driver, paused")).toBeVisible();
  // A tap on the page Grace still has open explains itself.
  await grace.getByRole("button", { name: "Picked up", exact: true }).first().click();
  await expect(grace.getByText("You’re not driving for now.")).toBeVisible();
  await expectGoodPage(grace);
});

test("someone can ride one way and drive the other, but not both the same way", async ({
  browser,
}) => {
  test.slow();
  const page = await phone(browser, "Esther");
  const drive = async (way: string) => {
    await page.goto(addressOf("saturday") + "/drive?answer=1");
    await page.getByRole("radio", { name: way }).check();
    await page.getByRole("button", { name: /^(Yes, I can drive|Save changes)$/ }).click();
  };
  await drive("Both ways");
  await expect(page.getByRole("heading", { name: "You’re driving" })).toBeVisible();

  // Asking for a ride explains what to change first.
  await page.goto(addressOf("saturday") + "/ride?change=1");
  await fillPlace(page);
  await fillTrip(page);
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByText("You’re driving both ways this Sunday.")).toBeVisible();
  await expectGoodPage(page);
  await page.getByRole("link", { name: "Change my driving" }).click();
  await expect(page).toHaveURL(/\/drive\?answer=1$/);
  await drive("Home only");
  await expect(page.getByRole("heading", { name: "You’re driving" })).toBeVisible();

  await page.goto(addressOf("saturday") + "/ride?change=1");
  await fillPlace(page);
  await fillTrip(page);
  await page.getByRole("radio", { name: "To church only" }).check();
  await page.getByRole("button", { name: "Request my ride" }).click();
  await expect(page.getByText("We have your request")).toBeVisible();

  // Offering to drive that way asks before cancelling the ride.
  await drive("Both ways");
  const cancel = page.getByRole("checkbox", { name: "Cancel my ride to church" });
  await expect(cancel).not.toBeChecked();
  await expectGoodPage(page);
  await cancel.check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(cancel).toBeHidden();
  await page.goto(addressOf("saturday") + "/ride");
  await expect(page.getByText("Ride cancelled")).toBeVisible();
});
