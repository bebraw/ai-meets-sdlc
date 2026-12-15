import { classifyDiet, dietCategories } from "../toolkit/blocks/diets.mts";
import {
  detectAttendeeMapping,
  importAttendeeCsv,
  prepareAttendeeCsv,
} from "../site/scripts/attendee-model.ts";
import { isLikelyEmail, sha256Hex } from "./form-utils.ts";
import {
  audit,
  check,
  code,
  day,
  remaining,
  uid,
  type Settings,
  type Order,
  type Seat,
  type Role,
  type State,
  type Snapshot,
  type Pool,
  type Waiting,
} from "./ticket-store.ts";
import { queue, notify } from "./ticket-mail.ts";
export type Body = Record<string, unknown>;
export const roles: Role[] = [
  "attendee",
  "sponsor",
  "student",
  "speaker",
  "organizer",
  "volunteer",
];
export function text(v: unknown, max = 120, optional = false) {
  check(
    typeof v === "string" &&
      v.length <= max &&
      (optional || v.trim()) &&
      !/[\x00-\x08\r\x0b\x0c\x0e-\x1f]/u.test(v),
    "Check the required fields and their lengths.",
  );
  return v.trim().normalize("NFC");
}
export function email(v: unknown) {
  const a = text(v, 254).toLowerCase();
  check(
    isLikelyEmail(a) && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/u.test(a),
    "Enter a valid email address.",
  );
  return a;
}
export function num(v: unknown, max = 210, min = 1) {
  const n = Number(v);
  check(
    Number.isSafeInteger(n) && n >= min && n <= max,
    `Enter a whole number between ${min} and ${max}.`,
  );
  return n;
}
function list(v: unknown) {
  check(Array.isArray(v) && v.length <= 40, "Check the option list.");
  return [...new Set(v.map((o) => text(o, 80)))];
}
export function configure(s: State, b: Body) {
  const c = s.settings;
  const start = num(b.start, 9e12),
    open = num(b.open, 9e12),
    close = num(b.close, 9e12),
    resaleEnd = num(b.resaleEnd, 9e12);
  check(
    open < close && close <= start && resaleEnd <= start && resaleEnd > open,
    "Check opening, closing and event times.",
  );
  check(
    !c.start || c.start === start || (!s.orders.length && !s.waiting.length),
    "Event time is fixed after the first booking.",
  );
  const vatRate = text(b.vatRate, 100);
  check(
    /^txr_[a-zA-Z0-9]+$/u.test(vatRate),
    "Use an inclusive Finnish Stripe tax rate ID.",
  );
  Object.assign(c, {
    start,
    open,
    close,
    resaleEnd,
    max: num(b.max),
    offerMinutes: num(b.offerMinutes, 1440, 35),
    vatRate,
    vatBps: num(b.vatBps, 10000),
  });
  audit(s, "Schedule and tax settings updated", "settings");
}
export function updateCatalog(s: State, b: Body) {
  const c = s.settings;
  if (b.action === "tier") {
    const existing = c.tiers.find((t) => t.id === b.id);
    check(existing || !b.id, "Unknown sponsor tier.");
    const name = text(b.name, 70),
      limit = num(b.limit),
      seats = num(b.seats);
    check(
      !c.tiers.some(
        (t) => t !== existing && t.name.toLowerCase() === name.toLowerCase(),
      ),
      "That tier name is in use.",
    );
    check(
      limit >=
        s.orders.filter((o) => o.tier?.id === existing?.id && o.tier).length,
      "Limit is below granted packages.",
    );
    const tier = {
      id: existing?.id ?? uid(),
      name,
      limit,
      seats,
      benefits: text(b.benefits, 800, true),
      active: b.active === true,
    };
    if (existing) Object.assign(existing, tier);
    else c.tiers.push(tier);
    audit(s, "Sponsor tier updated", tier.id);
  } else if (b.action === "question") {
    const existing = c.questions.find((q) => q.id === b.id);
    const role = b.role as Role | "all";
    check(
      (role === "all" || roles.includes(role)) && (existing || !b.id),
      "Check question and ticket type.",
    );
    const q = {
      days: num(b.days ?? 30, 30),
      aggregate: b.aggregate === true,
      id: existing?.id ?? uid(),
      role,
      prompt: text(b.prompt, 160),
      purpose: text(b.purpose, 240),
      options: list(b.options),
      active: b.active === true,
    };
    check(q.options.length >= 2 && q.options.length <= 20, "Add 2–20 choices.");
    if (existing) Object.assign(existing, q);
    else {
      check(c.questions.length < 12, "Maximum 12 questions.");
      c.questions.push(q);
    }
    c.version++;
    audit(s, "Question updated", q.id);
  } else if (b.action === "diet") {
    const options = list(b.options);
    check(
      options.length && !options.includes("None"),
      "Provide options; None is built in.",
    );
    c.options = options;
    c.notice = text(b.notice, 750);
    c.diet = b.active === true;
    c.version++;
    if (!c.diet) for (const t of s.seats) delete t.diet;
    audit(s, "Dietary settings updated", "settings");
  } else {
    const k = b.pool as Pool;
    check(
      ["sponsor", "student", "speaker", "team"].includes(k),
      "Select a protected pool.",
    );
    const amount = num(b.quantity);
    check(
      remaining(s, k) >= amount,
      "Only uncommitted places can be released.",
    );
    c.limits[k] -= amount;
    c.limits.attendee += amount;
    audit(s, `Released ${amount} ${k} places`, "settings");
  }
}
export function createOrder(
  s: State,
  role: Role,
  address: string,
  quantity: number,
  request: string,
) {
  const unit = role === "attendee" ? (quantity >= 3 ? 9000 : 10000) : 0;
  const bps = s.settings.vatBps;
  const o: Order = {
    id: uid(),
    request,
    ref: code(),
    email: address,
    role,
    quantity,
    unit,
    bps,
    rate: s.settings.vatRate,
    vat: Math.round((unit * quantity * bps) / (10000 + bps)),
    created: Date.now(),
    nonce: uid(),
    state: "held",
  };
  if (unit)
    o.financial = {
      currency: "eur",
      gross: unit * quantity,
      net: unit * quantity - o.vat,
      rounding: "nearest-cent",
      refunds: [],
    };
  s.orders.push(o);
  return o;
}
export function issue(
  s: State,
  o: Order,
  person?: { name: string; company: string },
) {
  check(o.state === "held", "Order already processed.", 409);
  o.state = "issued";
  delete o.url;
  const seats: Seat[] = [];
  for (let i = 0; i < o.quantity; i++) {
    const t: Seat = {
      id: uid(),
      order: o.id,
      ref: code(),
      nonce: uid(),
      proof: code(),
      name: person?.name ?? "",
      email: person ? o.email : "",
      company: person?.company ?? "",
      status: person ? "confirmed" : "open",
      changed: Date.now(),
    };
    seats.push(t);
    s.seats.push(t);
  }
  if (person)
    queue(
      s,
      seats[0]!,
      "Registration confirmed",
      `${o.role === "student" ? "Your university supplied your Webropol registration. " : ""}Your place is confirmed. Review your details and ticket here.`,
    );
  else
    queue(
      s,
      o,
      "Manage your tickets",
      `Your ${o.quantity} place(s) are reserved. Use one yourself or invite your guests. Order ${o.ref}.`,
    );
  audit(s, `Issued ${o.quantity} ${o.role}`, o.id);
  return seats;
}
export function manual(s: State, b: Body) {
  const role = b.role as Role;
  check(
    ["organizer", "volunteer", "speaker", "sponsor"].includes(role),
    "Choose a free role.",
  );
  const address = email(b.email);
  const tier = s.settings.tiers.find((t) => t.id === b.tier);
  if (role === "sponsor") {
    check(
      tier?.active &&
        s.orders.filter((o) => o.tier?.id === tier.id).length < tier.limit,
      "Tier unavailable.",
    );
    const sponsor = text(b.company);
    check(
      !s.orders.some((o) => o.sponsor?.toLowerCase() === sponsor.toLowerCase()),
      "Sponsor already has an allocation.",
    );
    const o = createOrder(s, role, address, tier.seats, uid());
    o.tier = { ...tier };
    o.sponsor = sponsor;
    issue(s, o);
  } else {
    check(
      !s.seats.some((t) => t.email === address && t.status !== "cancelled"),
      "A registration already uses this address.",
    );
    issue(s, createOrder(s, role, address, 1, uid()), {
      name: text(b.name),
      company: text(b.company, 120, true),
    });
  }
}
export async function students(s: State, b: Body) {
  const csv = text(
    typeof b.csv === "string" ? b.csv.replace(/\r\n?/g, "\n") : null,
    180000,
  );
  const { records } = prepareAttendeeCsv(csv);
  const mapping = detectAttendeeMapping(records[0]!.cells);
  const rows = importAttendeeCsv(records, mapping, "attendee", "webropol");
  const seen = new Set<string>();
  const preview = [];
  for (const row of rows) {
    const address = email(row.email);
    const source = await sha256Hex(`webropol:${row.ticketCode || address}`);
    check(!seen.has(source), "Duplicate university reference.");
    seen.add(source);
    const existing = s.seats.find((t) => t.source === source);
    check(
      !existing || existing.email === address,
      "Changed email: review the existing student before importing.",
    );
    if (row.status === "cancelled") {
      preview.push({
        name: row.name,
        email: address,
        result: "Skipped cancellation — review manually",
      });
      continue;
    }
    check(
      !s.seats.some(
        (t) =>
          t !== existing && t.email === address && t.status !== "cancelled",
      ),
      "An address already has a seat.",
    );
    preview.push({
      name: row.name,
      email: address,
      result: !existing
        ? "New"
        : existing.status === "cancelled"
          ? "Previously cancelled — review manually"
          : existing.name !== row.name || existing.company !== row.company
            ? "Changed details — existing registration retained"
            : "Already registered",
    });
    if (existing) continue;
    const t = issue(s, createOrder(s, "student", address, 1, uid()), row)[0]!;
    t.source = source;
    if (row.diet && s.settings.diet && b.covered === true) {
      const d = classifyDiet(row.diet);
      t.diet = {
        choices:
          d.response === "none"
            ? ["None"]
            : dietCategories
                .filter((c) => d.categories.includes(c.id))
                .map((c) => c.label),
        note: d.needsReview ? row.diet : "",
        notice: "Webropol · organizer verified coverage",
        version: s.settings.version,
        time: Date.now(),
      };
    }
  }
  check(remaining(s, "student") >= 0, "Import exceeds student quota.");
  return {
    preview,
    columns: Object.entries(mapping)
      .filter(([, i]) => i >= 0)
      .map(([field, i]) => `${field}: ${records[0]!.cells[i]}`),
    left: remaining(s, "student"),
  };
}
export function editable(snapshot: Snapshot, t: Seat) {
  check(
    !snapshot.arrived.has(t.id) &&
      !["locked", "cancelled"].includes(t.status) &&
      !t.refund &&
      !t.resale,
    "Ticket used, locked or cancelled.",
    409,
  );
}
export function invite(snapshot: Snapshot, t: Seat, address: string) {
  editable(snapshot, t);
  const { s } = snapshot;
  const confirmed = t.status === "confirmed";
  check(Date.now() < s.settings.start, "Transfers have closed.");
  if (t.email && t.email !== address)
    notify(
      s,
      t.email,
      "Your previous ticket or invitation has been replaced. Contact the organizer if unexpected.",
    );
  if (confirmed) check(address !== t.email, "Choose a different recipient.");
  delete t.answers;
  delete t.diet;
  Object.assign(t, {
    email: address,
    name: "",
    company: "",
    nonce: uid(),
    proof: code(),
    ref: code(),
    status: "invited",
    changed: Date.now(),
  });
  queue(
    s,
    t,
    "Confirm your place",
    "The order contact or previous holder invited you. Confirm your name and registration details.",
  );
  audit(s, confirmed ? "Transferred" : "Invited", t.id);
}
export function questions(c: Settings, role: Role) {
  return c.questions.filter(
    (q) =>
      q.active &&
      Date.now() < c.start + q.days * day - 3600000 &&
      (q.role === "all" || q.role === role),
  );
}
export function register(snapshot: Snapshot, t: Seat, o: Order, b: Body) {
  const { s } = snapshot,
    c = s.settings;
  check(
    !["locked", "cancelled"].includes(t.status) && !t.refund,
    "Ticket unavailable.",
  );
  check(b.version === c.version, "Questions changed. Reload.", 409);
  const first = t.status !== "confirmed";
  if (first) editable(snapshot, t);
  const name = text(b.name),
    company = text(b.company, 120, true);
  if (snapshot.arrived.has(t.id) || Date.now() >= c.start)
    check(
      !first && t.name === name && t.company === company,
      "Contact the desk to change your name.",
    );
  check(t.email, "A ticket invitation is required.");
  const choices = list(b.choices ?? []),
    note = text(b.note ?? "", 400, true);
  if (choices.length || note) {
    check(
      c.diet && b.consent === true && Date.now() < c.start + 7 * day,
      "Please give separate consent or clear dietary information.",
    );
    check(
      choices.every(
        (v) =>
          c.options.includes(v) || v === "None" || t.diet?.choices.includes(v),
      ) &&
        (!choices.includes("None") || (choices.length === 1 && !note)),
      "Check dietary choices.",
    );
    t.diet = {
      choices,
      note,
      notice: c.notice,
      time: Date.now(),
      version: c.version,
    };
  } else delete t.diet;
  const values = b.answers as Record<string, unknown> | undefined;
  t.answers = questions(c, o.role).flatMap((question) => {
    const value = values?.[question.id];
    if (!value) return [];
    check(
      typeof value === "string" && question.options.includes(value),
      "Unknown response.",
    );
    return [{ question, value }];
  });
  Object.assign(t, {
    name,
    company,
    status: "confirmed",
    edited: true,
    changed: Date.now(),
  });
  if (first)
    queue(
      s,
      t,
      "Registration confirmed",
      `Your ticket ${t.ref} is confirmed. View your ticket or update your details.`,
    );
  audit(s, first ? "Confirmed" : "Updated registration", t.id);
}
export function offer(snapshot: Snapshot, t: Seat) {
  const { s } = snapshot;
  check(
    t.resale &&
      Date.now() + s.settings.offerMinutes * 60000 <= s.settings.resaleEnd,
    "No request or too late for a full offer.",
  );
  check(
    !snapshot.arrived.has(t.id) &&
      t.status !== "locked" &&
      !t.refund &&
      soldOut(s),
    "Seat unavailable or event not sold out.",
  );
  const w = s.waiting
    .filter((w) => w.status === "waiting")
    .sort((a, b) => a.position - b.position)[0];
  check(w, "Waiting list empty.");
  const o = createOrder(s, "attendee", w.email, 1, uid());
  w.status = "offered";
  t.status = "locked";
  o.state = "offered";
  o.wait = w.id;
  o.replaces = t.id;
  o.expires = Date.now() + s.settings.offerMinutes * 60000;
  queue(
    s,
    o,
    "A place is available",
    `Buy one seat for €100 including VAT before ${new Date(o.expires).toLocaleString("en-GB", { timeZone: "Europe/Helsinki" })} Helsinki time.`,
  );
  audit(s, "Offered resale", o.id);
}
export function expire(s: State, o: Order) {
  check(o.state === "held" || o.state === "offered", "Cannot expire order.");
  o.state = "expired";
  delete o.url;
  if (o.replaces) {
    const t = s.seats.find((t) => t.id === o.replaces)!;
    t.status = t.name ? "confirmed" : t.email ? "invited" : "open";
    const w = s.waiting.find((w) => w.id === o.wait)!;
    w.status = "passed";
  }
  audit(s, "Expired", o.id);
}
export function paid(s: State, o: Order, payment: string) {
  if (o.state === "issued") return;
  check(o.state === "held", "Review payment.", 409);
  if (o.replaces) {
    const t = s.seats.find((t) => t.id === o.replaces)!;
    check(t.status === "locked", "Resale needs review.", 409);
    t.status = "cancelled";
    t.refund = "due";
    t.refundReason = "Resale";
    t.nonce = uid();
    delete t.diet;
    delete t.answers;
    notify(
      s,
      t.email,
      "The resale completed. Your previous ticket is no longer valid.",
    );
    const original = s.orders.find((p) => p.id === t.order)!;
    queue(
      s,
      original,
      "Resale completed",
      `Your seat was resold. The organizer will refund €${original.unit / 100} to the original payment method.`,
    );
    s.waiting.find((w) => w.id === o.wait)!.status = "sold";
  }
  o.payment = payment;
  issue(s, o);
}
export function join(s: State, address: string) {
  check(
    soldOut(s) && Date.now() < s.settings.resaleEnd,
    "Waiting list closed.",
  );
  if (
    s.waiting.some(
      (w) => w.email === address && ["waiting", "offered"].includes(w.status),
    )
  )
    return;
  check(s.waiting.length < 500, "Waiting list full.");
  const w: Waiting = {
    id: uid(),
    email: address,
    nonce: uid(),
    created: Date.now(),
    position: s.waiting.length + 1,
    status: "waiting",
  };
  s.waiting.push(w);
  queue(
    s,
    w,
    "Waiting list",
    "You joined the waiting list. Use this link to withdraw.",
  );
}
export function soldOut(s: State) {
  return (
    remaining(s, "attendee") === 0 &&
    !s.orders.some(
      (o) => o.role === "attendee" && !o.replaces && o.state === "held",
    )
  );
}
