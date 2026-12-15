import { currentEvent } from "./event-workspaces.ts";
import {
  check,
  loadTickets,
  audit,
  uid,
  TicketError,
  type TicketEnv,
  type State,
  type Order,
  type Seat,
} from "./ticket-store.ts";
import { expire, paid } from "./ticket-actions.ts";
import { notify, ticketPage } from "./ticket-mail.ts";

type Refund = {
  id: string;
  status: string;
  amount: number;
  metadata?: { seat?: string };
};
type Session = {
  id: string;
  url?: string;
  status: string;
  payment_status: string;
  amount_total: number;
  currency: string;
  livemode: boolean;
  metadata: { event: string; order: string };
  total_details: { amount_tax: number };
  payment_intent?: {
    id: string;
    latest_charge?: { id: string; amount_refunded: number; disputed: boolean };
  };
};
async function stripe<T>(
  env: TicketEnv,
  path: string,
  params?: URLSearchParams,
  key?: string,
): Promise<T> {
  check(
    env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_ACCOUNT_ID,
    "Payments not configured.",
    503,
  );
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Stripe-Version": "2025-03-31.basil",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(params ? { body: params } : {}),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new TicketError(
      "Stripe has not confirmed the operation. Check the order before retrying.",
      503,
    );
  }
  return await res.json<T>();
}
export async function verifyTax(env: TicketEnv, id: string, bps: number) {
  if (env.ticketReview) return;
  const [account, rate] = await Promise.all([
    stripe<{ id: string }>(env, "account"),
    stripe<{
      country: string;
      active: boolean;
      inclusive: boolean;
      percentage: number;
    }>(env, `tax_rates/${id}`),
  ]);
  check(
    account.id === env.STRIPE_ACCOUNT_ID &&
      rate.active &&
      rate.country === "FI" &&
      rate.inclusive &&
      Math.round(rate.percentage * 100) === bps,
    "Check Stripe account and active inclusive Finnish VAT rate.",
  );
}
export async function checkout(env: TicketEnv, id: string) {
  const { s, save } = await loadTickets(env);
  const o = s.orders.find((o) => o.id === id)!;
  check(o.state === "held" && o.expires, "Checkout no longer available.", 409);
  if (o.session) return o.url;
  const event = currentEvent(env);
  const page = ticketPage(env);
  const params = new URLSearchParams({
    mode: "payment",
    customer_email: o.email,
    "payment_method_types[0]": "card",
    "metadata[event]": event.id,
    "metadata[order]": o.id,
    "payment_intent_data[metadata][order]": o.id,
    "payment_intent_data[metadata][event]": event.id,
    "payment_intent_data[receipt_email]": o.email,
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(o.unit),
    "line_items[0][price_data][product_data][name]": `${event.label} · Attendee${o.quantity >= 3 ? " · group −10%" : ""}`,
    "line_items[0][quantity]": String(o.quantity),
    "line_items[0][tax_rates][0]": o.rate,
    expires_at: String(Math.floor(o.expires / 1000)),
    success_url: `${page}?return=${id}`,
    cancel_url: `${page}?return=${id}`,
  });
  const session = env.ticketReview
    ? { id: `cs_test_${id}`, url: `${page}?return=${id}` }
    : await stripe<Session>(
        env,
        "checkout/sessions",
        params,
        `ticket-${event.id}-${id}`,
      );
  check(
    session.url &&
      (env.ticketReview ||
        new URL(session.url).origin === "https://checkout.stripe.com"),
    "Unexpected checkout URL.",
    503,
  );
  o.session = session.id;
  o.url = session.url;
  await save();
  return session.url;
}
function reconcileRefund(s: State, o: Order, t: Seat, r: Refund) {
  if (t.refund === "done") return;
  check(
    r.amount === o.unit && r.metadata?.seat === t.id,
    "Refund mismatch.",
    409,
  );
  t.refundId = r.id;
  t.refund =
    r.status === "succeeded"
      ? "done"
      : ["failed", "canceled"].includes(r.status)
        ? "failed"
        : "pending";
  if (t.refund === "done") {
    t.status = "cancelled";
    t.nonce = uid();
    delete t.diet;
    delete t.answers;
    notify(
      s,
      o.email,
      `Refund of €${o.unit / 100} confirmed for order ${o.ref}.`,
    );
    if (t.email && t.email !== o.email)
      notify(s, t.email, "The organizer cancelled your ticket.");
  }
  audit(s, `Refund ${t.refund}`, t.id);
}
export async function sendRefund(env: TicketEnv, id: string) {
  const { s, save } = await loadTickets(env);
  const t = s.seats.find((t) => t.id === id)!;
  const o = s.orders.find((o) => o.id === t.order)!;
  check(
    t.refund === "pending" &&
      t.refundAttempt &&
      o.payment &&
      !o.flag &&
      t.refundStarted &&
      Date.now() - t.refundStarted < 23 * 3600000,
    "Reconcile in Stripe before retrying an uncertain refund.",
  );
  const refund = env.ticketReview
    ? {
        id: `re_${uid()}`,
        status: "succeeded",
        metadata: { seat: id },
        amount: o.unit,
      }
    : await stripe<Refund>(
        env,
        "refunds",
        new URLSearchParams({
          payment_intent: o.payment,
          amount: String(o.unit),
          "metadata[seat]": id,
        }),
        `refund-${t.refundAttempt}`,
      );
  reconcileRefund(s, o, t, refund);
  await save();
}
export function settleSession(env: TicketEnv, s: State, o: Order, x: Session) {
  check(
    x.id === o.session &&
      x.metadata.order === o.id &&
      x.metadata.event === currentEvent(env).id &&
      x.livemode === Boolean(env.STRIPE_SECRET_KEY?.includes("_live_")) &&
      x.currency === "eur" &&
      x.amount_total === o.quantity * o.unit,
    "Payment does not match order.",
    409,
  );
  if (x.status === "expired" && o.state === "held") expire(s, o);
  if (
    x.status === "complete" &&
    x.payment_status === "paid" &&
    x.payment_intent
  ) {
    if (x.total_details.amount_tax !== o.vat) {
      o.flag = "VAT discrepancy";
      o.vat = x.total_details.amount_tax;
    }
    check(
      !o.payment || o.payment === x.payment_intent.id,
      "Payment reference mismatch.",
      409,
    );
    if (o.financial) o.financial.net = o.financial.gross - o.vat;
    paid(s, o, x.payment_intent.id);
  }
}
export async function reconcile(env: TicketEnv, id: string, cancel = false) {
  const { s, save } = await loadTickets(env);
  const o = s.orders.find((o) => o.id === id);
  check(o, "Order unavailable.", 404);
  if (o.state === "expired") return;
  if (o.state === "offered") {
    if (cancel || o.expires! <= Date.now()) {
      expire(s, o);
      await save();
    }
    return;
  }
  if (!o.session) {
    // Retry an uncertain create with the original idempotency key and payload.
    // Don't replay after Stripe's idempotency window.
    check(
      Date.now() - o.created < 23 * 3600000,
      "Review missing session in Stripe.",
      409,
    );
    await checkout(env, id);
    return;
  }
  if (env.ticketReview) {
    if (o.state === "held" && (cancel || o.expires! <= Date.now())) {
      expire(s, o);
      await save();
    }
    return;
  }
  const path = `checkout/sessions/${o.session}`;
  let x = await stripe<Session>(
    env,
    `${path}?expand[]=payment_intent.latest_charge`,
  );
  if (cancel && x.status === "open")
    x = await stripe<Session>(
      env,
      `${path}/expire`,
      new URLSearchParams(),
      `expire-${id}`,
    );
  settleSession(env, s, o, x);
  const charge = x.payment_intent?.latest_charge;
  if (charge?.disputed) o.flag = "Disputed payment";
  if (
    charge &&
    o.payment &&
    (charge.amount_refunded ||
      s.seats.some((t) => t.order === id && t.refund === "pending"))
  ) {
    const refunds = await stripe<{ data: Refund[] }>(
      env,
      `refunds?payment_intent=${o.payment}&limit=100`,
    );
    for (const r of refunds.data) {
      const t = s.seats.find(
        (t) =>
          t.order === id &&
          t.id === r.metadata?.seat &&
          t.refund === "pending" &&
          (!t.refundId || t.refundId === r.id),
      );
      if (t) reconcileRefund(s, o, t, r);
    }
    o.refunded = charge.amount_refunded;
    if (
      o.refunded !==
      s.seats.filter((t) => t.order === id && t.refund === "done").length *
        o.unit
    )
      o.flag = "Unmatched Stripe refund";
  }
  o.lastCheck = Date.now();
  await save();
}
export async function webhook(req: Request, env: TicketEnv) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  check(secret && env.STRIPE_ACCOUNT_ID, "Unavailable.", 404);
  const parts = (req.headers.get("stripe-signature") ?? "").split(",");
  const stamp = parts.find((v) => v.startsWith("t="))?.slice(2);
  check(
    stamp &&
      /^\d+$/.test(stamp) &&
      Math.abs(Date.now() / 1000 - Number(stamp)) <= 300,
    "Invalid signature.",
    400,
  );
  const reader = req.body?.getReader();
  check(reader, "Missing payload.");
  let raw = "",
    size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    check(size <= 262144, "Payload too large.", 413);
    raw += decoder.decode(chunk.value, { stream: true });
  }
  raw += decoder.decode();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  let valid = false;
  for (const p of parts.filter((p) => /^v1=[a-f0-9]{64}$/.test(p)).slice(0, 4))
    if (
      await crypto.subtle.verify(
        "HMAC",
        key,
        Uint8Array.from(p.slice(3).match(/../g)!, (v) => parseInt(v, 16)),
        enc.encode(`${stamp}.${raw}`),
      )
    )
      valid = true;
  check(valid, "Invalid signature.");
  const event = JSON.parse(raw);
  check(
    (!event.account || event.account === env.STRIPE_ACCOUNT_ID) &&
      event.livemode === Boolean(env.STRIPE_SECRET_KEY?.includes("_live_")),
    "Wrong Stripe environment.",
  );
  const obj = event.data.object;
  if (obj.metadata?.event && obj.metadata.event !== currentEvent(env).id)
    return;
  const { s } = await loadTickets(env);
  const o = s.orders.find(
    (o) =>
      o.session === obj.id ||
      (o.payment && o.payment === obj.payment_intent) ||
      o.id === obj.metadata?.order,
  );
  if (!o) return;
  if (!o.session && obj.object === "checkout.session") {
    const current = await loadTickets(env);
    const target = current.s.orders.find((p) => p.id === o.id)!;
    check(!target.session && target.state === "held", "Retry.", 409);
    target.session = obj.id;
    await current.save();
  }
  if (env.ticketReview && obj.object === "checkout.session") {
    const fresh = await loadTickets(env);
    settleSession(
      env,
      fresh.s,
      fresh.s.orders.find((p) => p.id === o.id)!,
      obj,
    );
    await fresh.save();
    return;
  }
  await reconcile(env, o.id);
}
