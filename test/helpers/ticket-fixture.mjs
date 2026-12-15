import { createEventFixture } from "./event-fixture.mjs";
export async function ticketFixture() {
  const fixture = await createEventFixture({
    TICKET_REVIEW: "local",
    TICKET_CATERING_KEY: "review-catering",
    STRIPE_WEBHOOK_SECRET: "whsec_fixture",
    STRIPE_ACCOUNT_ID: "acct_test",
  });
  const origin = `http://127.0.0.1:${fixture.worker.port}`;
  const base = origin + "/events/exchange";
  const authorization =
    "Basic " + Buffer.from("events-admin:events-password").toString("base64");
  async function request(action, body = {}, admin = false) {
    const r = await fetch(`${base}/api/${admin ? "admin/" : ""}tickets`, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-admin-action": "tickets",
        ...(admin ? { authorization } : {}),
      },
      body: JSON.stringify({ action, ...body }),
    });
    const result = await r.json();
    if (!r.ok)
      throw Object.assign(new Error(`${action}: ${result.error}`), {
        status: r.status,
      });
    return result;
  }
  const view = () => request("view", {}, true);
  const admin = async (action, body = {}) =>
    request(action, { revision: (await view()).version, ...body }, true);
  const start = Math.max(
    Date.parse("2027-04-06T09:00:00+03:00"),
    Date.now() + 30 * 86400000,
  );
  try {
    await admin("configure", {
      start,
      open: Date.now() - 86400000,
      close: start,
      resaleEnd: start - 3600000,
      offerMinutes: 90,
      max: 137,
      vatRate: "txr_Test",
      vatBps: 2550,
    });
    const { settings } = await view();
    await admin("diet", {
      options: settings.options,
      notice: settings.notice,
      active: true,
    });
    return {
      ...fixture,
      origin,
      base,
      authorization,
      request,
      admin,
      view,
      start,
    };
  } catch (e) {
    await fixture.dispose();
    throw e;
  }
}
