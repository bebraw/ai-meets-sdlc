import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { ticketFixture } from "./helpers/ticket-fixture.mjs";
const tokenOf = (m) => new URL(m.link).hash.slice(1);
test("Signed payment, desk proof, duplicate events and scheduled erasure", async (t) => {
  const f = await ticketFixture();
  t.after(f.dispose);
  const { request, admin, view, base, authorization, origin } = f;
  const { id, token } = await request("buy", {
    email: "payer@example.test",
    quantity: 2,
    request: crypto.randomUUID(),
  });
  const session = {
    object: "checkout.session",
    id: `cs_test_${id}`,
    metadata: { order: id, event: "exchange" },
    status: "complete",
    payment_status: "paid",
    currency: "eur",
    amount_total: 20000,
    total_details: { amount_tax: 4064 },
    livemode: false,
    payment_intent: { id: "pi_fixture" },
  };
  const send = async (key, changes = {}) => {
    const body = JSON.stringify({
      livemode: false,
      data: { object: { ...session, ...changes } },
    });
    const time = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", key)
      .update(`${time}.${body}`)
      .digest("hex");
    const res = await fetch(base + "/api/tickets/webhook", {
      method: "POST",
      headers: { "stripe-signature": `t=${time},v1=${sig}` },
      body,
    });
    await res.text();
    return res.status;
  };
  assert.equal(await send("wrong"), 400);
  assert.equal(await send("whsec_fixture", { amount_total: 1 }), 409);
  assert.equal((await view()).orders[0].seats.length, 0);
  assert.equal(await send("whsec_fixture"), 200);
  assert.equal(await send("whsec_fixture"), 200);
  const seats = (await request("view", { token })).order.seats;
  assert.equal(seats.length, 2);
  const roster = await (
    await fetch(base + "/api/admin/attendees", { headers: { authorization } })
  ).json();
  const desk = async (proof) => {
    const response = await fetch(base + "/api/registration/assign", {
      method: "POST",
      headers: {
        authorization,
        origin,
        "x-admin-action": "manage-attendees",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: seats[0].id,
        name: "Desk guest",
        proof,
        revision: 0,
        rosterRevision: roster.revision,
      }),
    });
    await response.text();
    return response.status;
  };
  assert.equal(await desk("wrong"), 403);
  assert.equal(await desk(seats[0].proof), 200);
  await assert.rejects(
    request("invite", {
      token,
      id: seats[0].id,
      ref: seats[0].ref,
      email: "other@example.test",
    }),
    /used/,
  );
  const self = await request("self", {
    token,
    id: seats[1].id,
    ref: seats[1].ref,
  });
  const ticket = (await request("view", { token: self.token })).ticket;
  await request("register", {
    token: self.token,
    ref: ticket.ref,
    name: "Guest",
    company: "",
    version: ticket.version,
    choices: ["Vegan"],
    consent: true,
  });
  await admin("maintenance", { now: f.start + 7 * 86400000 });
  assert.doesNotMatch((await view()).summary, /Vegan/);
  await admin("maintenance", { now: f.start + 30 * 86400000 });
  const state = await view();
  assert.equal(state.orders[0].payment, "pi_fixture");
  assert.doesNotMatch(JSON.stringify(state), /payer@example|Desk guest/);
  assert.equal(
    (
      await (
        await fetch(base + "/api/admin/attendees", {
          headers: { authorization },
        })
      ).json()
    ).attendees.length,
    0,
  );
});
test("Exchange admission, private assignment, capacity, sponsor terms and sold-out resale", async (t) => {
  const f = await ticketFixture();
  t.after(f.dispose);
  const { request, admin, view, base, authorization } = f;
  assert.equal(
    (await fetch(base + "/api/admin/tickets", { method: "POST" })).status,
    401,
  );
  assert.equal((await fetch(f.origin + "/events/2026/tickets/")).status, 404);
  const tier = {
    name: "Partner",
    benefits: "Logo",
    seats: 3,
    limit: 2,
    active: true,
  };
  await admin("tier", tier);
  const id = (await view()).settings.tiers[0].id;
  const sponsor = {
    role: "sponsor",
    tier: id,
    company: "Example",
    email: "contact@example.test",
  };
  await admin("manual", sponsor);
  await admin("tier", { ...tier, id, name: "New", seats: 4, active: false });
  await assert.rejects(
    admin("manual", { ...sponsor, company: "Another" }),
    /unavailable/,
  );
  const after = await view();
  assert.equal(after.orders[0].tier, "Partner");
  assert.equal(after.orders[0].seats.length, 3);
  await assert.rejects(
    admin("release", { pool: "sponsor", quantity: 14 }),
    /uncommitted/,
  );
  const csv =
    "Name;Email;Ticket code;Diet\nStudent;student@example.test;UNI-1;Vegan";
  const body = { csv, authorized: true, covered: true };
  const preview = await admin("preview", body);
  assert.equal(preview.left, 29);
  assert.ok(preview.columns.includes("email: Email"));
  await admin("import", { ...body, digest: preview.digest });
  assert.equal(
    (await admin("preview", body)).preview[0].result,
    "Already registered",
  );
  const buy = (quantity) =>
    request("buy", {
      email: "buyer@example.test",
      quantity,
      request: crypto.randomUUID(),
    });
  const payment = await buy(3);
  const token = payment.token;
  await request("reviewPay", { token });
  const order = async () => (await request("view", { token })).order;
  assert.equal((await order()).unit, 9000);
  const seat = (await order()).seats[0];
  await request("invite", {
    token,
    id: seat.id,
    ref: seat.ref,
    email: "holder@example.test",
  });
  const holder = tokenOf((await view()).mailbox.at(-1));
  const ticket = (await request("view", { token: holder })).ticket;
  await request("register", {
    token: holder,
    ref: ticket.ref,
    name: "Holder",
    company: "Co",
    version: ticket.version,
    choices: ["Vegan"],
    consent: true,
    note: "private detail",
  });
  assert.doesNotMatch(JSON.stringify(await view()), /private detail/);
  assert.doesNotMatch(JSON.stringify(await order()), /private detail/);
  assert.match(
    JSON.stringify(await admin("notes", { key: "review-catering" })),
    /private detail/,
  );
  const roster = await (
    await fetch(base + "/api/admin/attendees", { headers: { authorization } })
  ).json();
  assert.ok(roster.attendees.some((p) => p.name === "Holder"));
  assert.doesNotMatch(JSON.stringify(roster), /private detail/);
  await request("invite", {
    token: holder,
    ref: ticket.ref,
    email: "next@example.test",
  });
  await assert.rejects(request("view", { token: holder }), /replaced/);
  const competing = await Promise.allSettled([buy(134), buy(134)]);
  assert.equal(competing.filter((x) => x.status === "fulfilled").length, 1);
  await request("reviewPay", {
    token: competing.find((x) => x.status === "fulfilled").value.token,
  });
  assert.equal((await request("view")).available, 0);
  await request("join", { email: "first@example.test" });
  await request("join", { email: "second@example.test" });
  const sell = (await order()).seats[1];
  await request("resale", { token, id: sell.id, ref: sell.ref });
  await admin("offer", { id: sell.id });
  const first = (await view()).mailbox.at(-1);
  assert.equal(first.to, "first@example.test");
  await request("decline", { token: tokenOf(first) });
  await admin("offer", { id: sell.id });
  const second = (await view()).mailbox.at(-1);
  assert.equal(second.to, "second@example.test");
  const accepted = await request("accept", { token: tokenOf(second) });
  await request("reviewPay", { token: accepted.token });
  assert.equal((await order()).seats[1].refund, "due");
  await admin("refund", { id: sell.id });
  assert.equal((await order()).seats[1].refund, "done");
  assert.equal((await request("view")).available, 0);
  const rows = await f.eventDb.prepare("SELECT * FROM ticket_records").all();
  assert.doesNotMatch(JSON.stringify(rows), /example\.test|private detail/);
});
