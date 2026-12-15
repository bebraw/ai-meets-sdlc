import { chromium } from "playwright";
import assert from "node:assert/strict";
import { ticketFixture } from "../test/helpers/ticket-fixture.mjs";
const fixture = await ticketFixture();
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 830 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto(fixture.base + "/tickets/");
    await page.getByLabel("Number of attendees").fill("3");
    await page.getByText("€270", { exact: true }).waitFor();
    await page.getByLabel("Buyer email").fill("buyer@example.test");
    await click("Continue to checkout");
    await click("Simulate successful Stripe payment");
    await click("Use one myself");
    await page.getByLabel("Full name").fill("Matti Testi");
    await page.getByLabel("Vegan", { exact: true }).check();
    await page.getByText(/I explicitly consent/).click();
    await click("Confirm registration");
    await page.getByText("Your ticket", { exact: true }).waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.setExtraHTTPHeaders({ authorization: fixture.authorization });
    await page.goto(fixture.origin + "/admin/events/exchange/tickets/");
    await click("Sponsors");
    await page.getByLabel("Tier name").fill("Community");
    await click("Add tier");
    await page.getByLabel("Sponsor company").fill("Demo");
    await page.getByLabel("Contact email").fill("sponsor@example.test");
    await click("Grant and email order link");
    await page.getByText(/Community · 1\/1 granted/).waitFor();
    await click("Mail & log");
    await page
      .getByText(/Manage your tickets · sponsor@example.test/)
      .waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log("Exchange buyer, registration and sponsor workflows passed.");
  } finally {
    await browser.close();
  }
} finally {
  await fixture.dispose();
}
