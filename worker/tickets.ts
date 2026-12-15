import { currentEvent, sharedEnvironment } from "./event-workspaces.ts";
import {
  getExpectedTurnstileHostnames,
  hashText,
  requireAdminAction,
  sha256Hex,
} from "./form-utils.ts";
import { isRecord, readJsonWithinLimit } from "./speaker-workspace-utils.ts";
import { verifyTurnstile } from "./turnstile.ts";
import { requestNewsConfirmation } from "./newsletter.ts";
import type { RegistrationActor } from "./registration-auth.ts";
import {
  audit,
  check,
  day,
  loadTickets,
  remaining,
  TicketError,
  uid,
  type Pool,
  type Snapshot,
  type State,
  type TicketEnv,
} from "./ticket-store.ts";
import {
  configure,
  createOrder,
  editable,
  email,
  expire,
  invite,
  join,
  manual,
  num,
  offer,
  paid,
  questions,
  register,
  soldOut,
  students,
  text,
  updateCatalog,
  type Body,
} from "./ticket-actions.ts";
import {
  checkout,
  reconcile,
  sendRefund,
  verifyTax,
  webhook,
} from "./ticket-stripe.ts";
import {
  deliver,
  grant,
  message,
  notify,
  queue,
  resolveGrant,
} from "./ticket-mail.ts";
import { ticketHtml } from "./ticket-page.ts";

const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};
function json(data: unknown, status = 200) {
  return Response.json(data, { headers, status });
}
function failure(e: unknown) {
  return e instanceof TicketError
    ? json({ error: e.message }, e.status)
    : json(
        {
          error:
            "Unable to confirm this operation. Reload and verify the current state before retrying.",
        },
        503,
      );
}
async function limit(env: TicketEnv, value: string, max: number) {
  const now = Math.floor(Date.now() / 3600000);
  const hash = await hashText(
    value,
    env.EMAIL_ENCRYPTION_KEY,
    `ticket-rate:${currentEvent(env).id}`,
  );
  const result = await env.INTERESTS.prepare(
    `INSERT INTO ticket_limits VALUES(?,?,1)
    ON CONFLICT(fingerprint) DO UPDATE SET window=excluded.window, attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END
    WHERE window<>excluded.window OR attempts<? RETURNING attempts`,
  )
    .bind(hash, now, max)
    .first();
  check(result, "Request limit reached. Try later.", 429);
}
async function challenge(env: TicketEnv, req: Request, b: Body) {
  if (env.ticketReview) return;
  check(
    env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY,
    "Security configuration missing.",
    503,
  );
  const result = await verifyTurnstile({
    request: req,
    token: text(b.challenge, 2048),
    secret: env.TURNSTILE_SECRET_KEY,
    expectedAction: "tickets",
    expectedHostnames: getExpectedTurnstileHostnames(env),
  });
  check(result.success, "Complete the security check again.", 403);
  await limit(env, `email:${email(b.email)}`, 6);
}
function publicView(s: State, env: TicketEnv) {
  const c = s.settings,
    now = Date.now();
  return {
    start: c.start,
    open: c.open,
    close: c.close,
    max: c.max,
    available: remaining(s, "attendee"),
    sale: now >= c.open && now < c.close,
    wait: soldOut(s) && now < c.resaleEnd && now >= c.open,
    siteKey: env.ticketReview ? "" : env.TURNSTILE_SITE_KEY,
    tiers: c.tiers
      .filter((t) => t.active)
      .map((t) => ({
        name: t.name,
        benefits: t.benefits,
        seats: t.seats,
        available:
          remaining(s, "sponsor") >= t.seats &&
          s.orders.filter((o) => o.tier?.id === t.id).length < t.limit,
      })),
    review: !!env.ticketReview,
  };
}
function summary(s: State) {
  const groups = new Map<string, number>(),
    totals = new Map<string, number>();
  const add = (m: Map<string, number>, k: string) =>
    m.set(k, (m.get(k) ?? 0) + 1);
  for (const t of s.seats) {
    if (t.status === "cancelled") continue;
    const choices = t.diet?.choices ?? [];
    const labels = choices.length
      ? [...choices].sort()
      : [t.diet?.note ? "Exception" : "No answer"];
    for (const l of labels) add(totals, l);
    add(groups, labels.join(" + "));
  }
  const rows = ["Meal combinations (one per seat)"];
  let rare = 0;
  for (const [k, n] of groups)
    if (n < 3 && k.includes(" + ")) rare += n;
    else rows.push(`${n} × ${k}`);
  if (rare) rows.push(`${rare} × other combinations — review privately`);
  rows.push(
    "Requirements (overlap possible)",
    ...[...totals].map(([k, n]) => `${n} × ${k}`),
  );
  return rows.join("\n");
}
async function adminView(env: TicketEnv, snapshot: Snapshot) {
  const { s, arrived, version } = snapshot;
  const counts = Object.entries(s.settings.limits).map(([k, n]) => ({
    pool: k,
    limit: n,
    left: remaining(s, k as Pool),
  }));
  const mailbox = env.ticketReview
    ? (
        await Promise.all(s.mail.slice(-100).map((m) => message(env, s, m)))
      ).filter(Boolean)
    : [];
  const answers = new Map<string, number>();
  for (const seat of s.seats)
    for (const { question, value } of seat.answers ?? []) {
      if (
        !question.aggregate ||
        Date.now() >= s.settings.start + question.days * day
      )
        continue;
      const key = `${question.prompt} · ${value}`;
      answers.set(key, (answers.get(key) ?? 0) + 1);
    }
  return {
    answerTotals: [...answers].map(([key, n]) => `${n} × ${key}`),
    settings: s.settings,
    version,
    counts,
    summary: summary(s),
    mailbox,
    waiting: s.waiting.filter((w) => w.status === "waiting").length,
    delivery: s.mail
      .filter((m) => m.status !== "sent")
      .map((m) => ({
        id: m.id,
        subject: m.subject,
        status: m.status,
        to: m.to,
      })),
    history: s.history.slice(-40).reverse(),
    orders: s.orders.map(
      ({
        id,
        ref,
        role,
        quantity,
        email,
        state,
        unit,
        flag,
        tier,
        sponsor,
        session,
        payment,
        expires,
      }) => ({
        id,
        ref,
        role,
        quantity,
        email,
        state,
        unit,
        flag,
        tier: tier?.name,
        tierId: tier?.id,
        sponsor,
        session,
        payment,
        expires,
        seats: s.seats
          .filter((t) => t.order === id)
          .map(
            ({
              id,
              ref,
              name,
              email,
              status,
              resale,
              refund,
              refundReason,
            }) => ({
              id,
              ref,
              name,
              email,
              status,
              resale,
              refund,
              refundReason,
              used: arrived.has(id),
            }),
          ),
      }),
    ),
  };
}
async function privateView(env: TicketEnv, snapshot: Snapshot, token: string) {
  const { s, arrived } = snapshot,
    c = s.settings;
  const t = await resolveGrant(env, s, token);
  if ("quantity" in t) {
    const seats = s.seats.filter((p) => p.order === t.id);
    return {
      order: {
        ref: t.ref,
        state: t.state,
        role: t.role,
        email: t.email,
        quantity: t.quantity,
        unit: t.unit,
        expires: t.expires,
        url: t.url,
        seats: seats.map((p) => ({
          id: p.id,
          ref: p.ref,
          status: p.status,
          email: p.email,
          name: p.name,
          proof: p.status === "open" ? p.proof : undefined,
          deliveryProblem: s.mail.some(
            (m) =>
              m.target === p.id &&
              m.nonce === p.nonce &&
              ["failed", "unknown"].includes(m.status),
          ),
          used: arrived.has(p.id),
          resale: p.resale,
          refund: p.refund,
        })),
      },
    };
  }
  if ("position" in t) return { waiting: t.status };
  const o = s.orders.find((o) => o.id === t.order)!;
  check(t.status !== "cancelled", "Ticket cancelled.", 410);
  const diet = c.diet && Date.now() < c.start + 7 * day;
  return {
    ticket: {
      ref: t.ref,
      status: t.status,
      email: t.email,
      name: t.name,
      company: t.company,
      proof: t.proof,
      role: o.role,
      used: arrived.has(t.id),
      locked: t.resale || !!t.refund || t.status === "locked",
      questions: questions(c, o.role),
      version: c.version,
      answers: t.answers,
      diet,
      options: c.options,
      notice: c.notice,
      ...(diet ? { choices: t.diet?.choices, note: t.diet?.note } : {}),
    },
  };
}
function getSeat(s: State, id: unknown) {
  const t = s.seats.find((t) => t.id === id);
  check(t, "Unknown ticket.", 404);
  return t;
}
function getOrder(s: State, id: unknown) {
  const o = s.orders.find((o) => o.id === id);
  check(o, "Unknown order.", 404);
  return o;
}
async function adminAction(env: TicketEnv, snapshot: Snapshot, b: Body) {
  const { s, save, version, arrived } = snapshot;
  if (b.action === "view") return adminView(env, snapshot);
  if (b.action === "notes") {
    const key = env.TICKET_CATERING_KEY;
    check(
      key &&
        typeof b.key === "string" &&
        (await sha256Hex(key)) === (await sha256Hex(b.key)),
      "Catering access required.",
      403,
    );
    check(
      Date.now() < s.settings.start + 7 * day,
      "Dietary information closed.",
    );
    return {
      notes: s.seats
        .filter((t) => t.status !== "cancelled" && t.diet)
        .map((t) => ({
          ref: t.ref,
          choices: t.diet!.choices,
          note: t.diet!.note,
        })),
    };
  }
  check(
    version === b.revision,
    "The event changed. Refresh to see the latest information.",
    409,
  );
  if (b.action === "configure") {
    configure(s, b);
    await verifyTax(env, s.settings.vatRate, s.settings.vatBps);
  } else if (["tier", "question", "diet", "release"].includes(String(b.action)))
    updateCatalog(s, b);
  else if (
    b.action === "manual" ||
    b.action === "import" ||
    b.action === "preview"
  ) {
    check(
      s.settings.start > Date.now(),
      "Set a future event start before granting seats.",
    );
    if (b.action === "manual") manual(s, b);
    else {
      let preview;
      try {
        preview = await students(s, b);
      } catch (e) {
        if (e instanceof TicketError) throw e;
        throw new TicketError(
          "Check CSV headers, row lengths, names, email and status.",
        );
      }
      const digest = await sha256Hex(
        JSON.stringify([b.csv, b.covered, version]),
      );
      if (b.action === "preview") return { ...preview, digest };
      check(
        b.digest === digest && b.authorized === true,
        "Preview and confirm the university data sharing terms.",
      );
    }
  } else if (b.action === "reconcile" || b.action === "expire") {
    const o = getOrder(s, b.id);
    check(o.role === "attendee", "Not a paid order.");
    await reconcile(env, o.id, b.action === "expire");
    return {};
  } else if (b.action === "retry") {
    const m = s.mail.find((m) => m.id === b.id);
    check(
      m && ["unknown", "failed"].includes(m.status),
      "Review delivery status first.",
    );
    m.status = "queued";
  } else if (b.action === "maintenance") {
    await maintainTickets(
      env,
      env.ticketReview && typeof b.now === "number" ? b.now : Date.now(),
    );
    return {};
  } else {
    const t = getSeat(s, b.id),
      o = getOrder(s, t.order);
    if (b.action === "offer") offer(snapshot, t);
    else if (b.action === "releaseRequest") {
      check(
        t.resale && t.status !== "locked" && !t.refund,
        "Resolve the active offer first.",
      );
      delete t.resale;
      audit(s, "Resale request closed", t.id);
    } else if (b.action === "refund") {
      check(
        o.payment &&
          !o.flag &&
          !arrived.has(t.id) &&
          t.refund !== "done" &&
          (t.refund ||
            (!t.resale && !["locked", "cancelled"].includes(t.status))),
        "Refund unavailable.",
      );
      if (t.refund !== "pending") {
        t.refundReason = t.refundReason || text(b.reason, 200);
        t.refundAttempt = uid();
        t.refundStarted = Date.now();
        delete t.refundId;
        if (t.status !== "cancelled") t.status = "locked";
        t.refund = "pending";
        audit(s, "Organizer approved refund", t.id);
        await save();
      }
      await sendRefund(env, t.id);
      return {};
    } else if (b.action === "cancelFree") {
      check(!o.unit, "Paid seats require refund review.");
      editable(snapshot, t);
      t.status = "cancelled";
      t.nonce = uid();
      delete t.diet;
      delete t.answers;
      notify(s, t.email, "Your admission has been cancelled.");
      audit(s, "Cancelled free seat", t.id);
    } else if (b.action === "resend") {
      check(t.email && t.status !== "cancelled", "No active recipient.");
      queue(s, t, "Ticket access", "Your private ticket link.");
    } else throw new TicketError("Unknown action.");
  }
  await save();
  return {};
}
async function publicAction(
  env: TicketEnv,
  req: Request,
  snapshot: Snapshot,
  b: Body,
) {
  const { s, save } = snapshot,
    c = s.settings,
    now = Date.now();
  const view = publicView(s, env);
  const token = typeof b.token === "string" ? b.token : "";
  if (b.action === "view")
    return {
      ...view,
      ...(token ? await privateView(env, snapshot, token) : {}),
    };
  if (["buy", "join", "recover"].includes(String(b.action))) {
    const address = email(b.email);
    await challenge(env, req, b);
    if (b.action === "buy") {
      const quantity = num(b.quantity, c.max),
        request = text(b.request, 80);
      check(/^[0-9a-f-]{36}$/u.test(request), "Invalid request.");
      const existing = s.orders.find((o) => o.request === request);
      if (existing) {
        check(
          existing.email === address &&
            existing.quantity === quantity &&
            existing.state === "held",
          "Check your order email.",
          409,
        );
        return {
          token: await grant(env, s, existing),
          id: existing.id,
          url: await checkout(env, existing.id),
        };
      }
      check(
        view.sale && view.available >= quantity,
        "Seats unavailable. Refresh for current availability.",
        409,
      );
      const o = createOrder(s, "attendee", address, quantity, request);
      check(
        c.start - now >= 31 * 60000,
        "Too little time before the event for a new checkout.",
      );
      o.expires = Math.min(c.start, now + 35 * 60000);
      o.account = env.STRIPE_ACCOUNT_ID ?? "";
      audit(s, "Checkout held", o.id);
      await save();
      const url = await checkout(env, o.id);
      return { id: o.id, url, token: await grant(env, s, o), news: address };
    }
    if (b.action === "join") {
      check(view.wait, "List closed.");
      join(s, address);
    } else {
      for (const o of s.orders.filter(
        (o) =>
          o.email === address &&
          ["attendee", "sponsor"].includes(o.role) &&
          ["issued", "offered", "held"].includes(o.state),
      ))
        queue(s, o, "Order access", `Manage order ${o.ref}.`);
      for (const t of s.seats.filter(
        (t) => t.email === address && t.status !== "cancelled",
      ))
        queue(s, t, "Ticket access", "Your private ticket link.");
      for (const w of s.waiting.filter(
        (w) => w.email === address && w.status === "waiting",
      ))
        queue(s, w, "Waiting list", "Manage your waiting list entry.");
    }
    await save();
    return { message: "Check your email for any matching links." };
  }
  const target = await resolveGrant(env, s, token);
  if ("position" in target) {
    check(
      b.action === "withdraw" && target.status === "waiting",
      "Not waiting.",
    );
    target.status = "passed";
    target.email = "";
    await save();
    return { message: "Removed from the waiting list." };
  }
  const owner = "quantity" in target;
  const o = owner ? target : getOrder(s, target.order);
  if (owner && o.state !== "issued") {
    if (b.action === "decline" && o.state === "offered") {
      expire(s, o);
      await save();
      return {};
    }
    if (b.action === "accept" && o.state === "offered") {
      check(
        o.expires! > now + 31 * 60000,
        "Too little time left for Stripe Checkout. Contact the organizer.",
      );
      o.state = "held";
      await save();
      return { url: await checkout(env, o.id), id: o.id, token };
    }
    if (
      b.action === "reviewPay" &&
      env.ticketReview &&
      o.state === "held" &&
      o.expires! > now
    ) {
      paid(s, o, `pi_review_${o.id}`);
      await save();
      return {};
    }
    check(
      o.state === "held" && ["refresh", "decline"].includes(String(b.action)),
      "Order unavailable.",
    );
    await reconcile(env, o.id, b.action === "decline");
    return {};
  }
  check(o.state === "issued", "Order not confirmed.");
  const group = ["attendee", "sponsor"].includes(o.role);
  if (owner && b.action === "bulk") {
    check(
      group && Array.isArray(b.emails) && b.emails.length,
      "Enter recipient emails.",
    );
    const addresses = b.emails.map(email);
    check(
      new Set(addresses).size === addresses.length,
      "Remove duplicate addresses.",
    );
    const open = s.seats.filter(
      (t) => t.order === o.id && t.status === "open" && !t.resale,
    );
    check(open.length >= addresses.length, "Not enough open seats.");
    addresses.forEach((a, i) => invite(snapshot, open[i]!, a));
    await save();
    return {};
  }
  const t = owner ? getSeat(s, b.id) : target;
  check(t.order === o.id && b.ref === t.ref, "Seat changed. Reload.", 409);
  if (b.action === "register" && !owner) {
    register(snapshot, t, o, b);
    await save();
    return { news: t.email, message: "Registration saved." };
  }
  if (b.action === "eraseDiet" && !owner) {
    delete t.diet;
    t.edited = true;
    await save();
    return { message: "Dietary details removed." };
  }
  check(group, "Contact the organizer for changes.");
  editable(snapshot, t);
  if (owner && b.action === "resale") {
    check(
      o.unit && view.wait && view.available === 0 && now < c.start,
      "Resale only after sellout.",
    );
    t.resale = true;
    notify(
      s,
      t.email,
      "The original buyer requested resale. Contact the organizer with questions.",
    );
    audit(s, "Buyer authorized resale", t.id);
  } else if (b.action === "self" && owner && t.status === "open") {
    invite(snapshot, t, o.email);
    await save();
    return { token: await grant(env, s, t) };
  } else if (b.action === "invite" && (owner || t.status === "confirmed")) {
    invite(snapshot, t, email(b.email));
  } else if (b.action === "resend" && owner && t.status === "invited") {
    queue(s, t, "Invitation reminder", "Confirm your place here.");
  } else throw new TicketError("Action unavailable.");
  await save();
  return {};
}
export async function handleTickets(
  req: Request,
  env: TicketEnv,
  ctx: ExecutionContext,
) {
  const path = new URL(req.url).pathname;
  try {
    if (path.endsWith("/tickets/") && req.method === "GET")
      return ticketHtml(env, path.startsWith("/admin/"));
    if (req.method !== "POST") return json({ error: "POST required." }, 405);
    if (path === "/api/tickets/webhook") {
      await webhook(req, env);
      ctx.waitUntil(deliver(env));
      return json({ received: true });
    }
    const denied = requireAdminAction(req, "tickets");
    if (denied) return denied;
    const admin = path === "/api/admin/tickets";
    check(admin || path === "/api/tickets", "Unknown route.", 404);
    const b = await readJsonWithinLimit(req, admin ? 240000 : 16000);
    if (b instanceof Response) return b;
    check(isRecord(b), "Invalid request.");
    if (!admin && b.action !== "view")
      await limit(
        env,
        `ip:${req.headers.get("cf-connecting-ip") ?? "local"}`,
        env.ticketReview ? 2000 : 150,
      );
    if (!admin && typeof b.token === "string" && b.token && b.action !== "view")
      await limit(env, `grant:${b.token}`, 80);
    const snapshot = await loadTickets(env);
    const result = admin
      ? await adminAction(env, snapshot, b)
      : await publicAction(env, req, snapshot, b);
    if (b.action !== "view" && b.action !== "notes" && b.action !== "preview")
      ctx.waitUntil(deliver(env));
    if (
      "news" in result &&
      typeof result.news === "string" &&
      b.news === true &&
      !env.ticketReview
    )
      ctx.waitUntil(
        requestNewsConfirmation(req, sharedEnvironment(env), result.news),
      );
    return json(result);
  } catch (e) {
    return failure(e);
  }
}
export async function assignNative(
  env: Env,
  id: string,
  name: string,
  proof: string,
  rosterRevision: number,
  revision: number,
  actor: RegistrationActor,
) {
  try {
    await limit(env, `desk:${actor.id}`, 300);
    const snapshot = await loadTickets(env),
      t = getSeat(snapshot.s, id);
    editable(snapshot, t);
    check(
      ["open", "invited"].includes(t.status) &&
        t.proof === proof.trim().toUpperCase(),
      "Check the private desk code.",
      403,
    );
    t.status = "confirmed";
    t.name = text(name);
    t.nonce = uid();
    t.proof = uid();
    audit(snapshot.s, "Assigned at desk", id);
    await snapshot.save({
      id,
      revision,
      rosterRevision,
      actor: actor.id,
      session: actor.sessionHash,
    });
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
export async function maintainTickets(env: TicketEnv, now = Date.now()) {
  const { s, save } = await loadTickets(env),
    c = s.settings;
  if (!c.start) return;
  await env.INTERESTS.prepare("DELETE FROM ticket_limits WHERE window<?")
    .bind(Math.floor(now / 3600000) - 1)
    .run();
  // Start one cron interval early so even non-hour event times meet the deadline.
  if (now >= c.start + 30 * day - 3600000) {
    for (const o of s.orders)
      if (o.financial && o.email) {
        o.financial.refunds = s.seats
          .filter((t) => t.order === o.id && t.refund)
          .map((t) => ({
            seat: t.id,
            amount: o.unit,
            state: t.refund!,
            reference: t.refundId ?? "",
          }));
      }
    s.mail = [];
    s.waiting = [];
    s.seats = [];
    s.orders = s.orders.filter((o) => !!o.payment);
    for (const o of s.orders) {
      o.email = "";
      o.nonce = "";
      o.request = "";
      delete o.url;
    }
    await save(undefined, true);
    return;
  }
  for (const t of s.seats)
    if (t.answers)
      t.answers = t.answers.filter(
        (a) => now < c.start + a.question.days * day - 3600000,
      );
  if (now >= c.start + 7 * day - 3600000) {
    c.diet = false;
    for (const t of s.seats) delete t.diet;
  }
  if (now >= c.resaleEnd)
    s.waiting = s.waiting.filter((w) => w.status === "offered");
  for (const o of s.orders) {
    if (
      now >= c.start - 7 * day &&
      now < c.start &&
      !o.reminded &&
      o.state === "issued" &&
      s.seats.some(
        (t) => t.order === o.id && ["open", "invited"].includes(t.status),
      )
    ) {
      queue(
        s,
        o,
        "Unassigned tickets",
        "Some places still need confirmation. Your seats stay reserved. Please review them before the event.",
      );
      o.reminded = true;
    }
  }
  for (const m of s.mail)
    if (m.status === "sending" && now - m.attempt > 600000)
      m.status = "unknown";
  if (!env.ticketReview)
    s.mail = s.mail.filter((m) => m.status !== "sent" || m.created > now - day);
  await save();
  const candidates = s.orders
    .filter(
      (o) =>
        o.role === "attendee" &&
        (o.state === "held" ||
          (o.state === "offered" && o.expires! <= now) ||
          (o.state === "issued" && (!o.lastCheck || o.lastCheck < now - day))),
    )
    .sort((a, b) => (a.lastCheck ?? 0) - (b.lastCheck ?? 0));
  for (const o of candidates.slice(0, 12)) {
    try {
      await reconcile(env, o.id);
    } catch {
      console.warn("ticket_reconciliation_pending");
    }
  }
  await deliver(env);
}
