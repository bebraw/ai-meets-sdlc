import { currentEvent } from "./event-workspaces.ts";
import {
  decryptTextWithKey,
  encryptTextWithKey,
  importAesKey,
} from "./form-utils.ts";
import {
  parseAttendeeRoster,
  type AttendeeRecord,
} from "../site/scripts/attendee-model.ts";
import { dietCategories } from "../toolkit/blocks/diets.mts";

export type TicketEnv = Env & {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_ACCOUNT_ID?: string;
  TICKET_CATERING_KEY?: string;
  // Only the isolated test entrypoint sets this object.
  ticketReview?: { origin: string };
};
export const day = 86400000;
export const uid = (): string => crypto.randomUUID();
export const code = () => uid().replaceAll("-", "").slice(0, 12).toUpperCase();
export class TicketError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function check(
  value: unknown,
  message: string,
  status = 400,
): asserts value {
  if (!value) throw new TicketError(message, status);
}
export type Role =
  "attendee" | "sponsor" | "speaker" | "organizer" | "volunteer" | "student";
export type Pool = Exclude<Role, "organizer" | "volunteer"> | "team";
export const pool = (role: Role): Pool =>
  role === "organizer" || role === "volunteer" ? "team" : role;
export type Tier = {
  id: string;
  name: string;
  benefits: string;
  seats: number;
  limit: number;
  active: boolean;
};
export type Question = {
  days: number;
  aggregate: boolean;
  id: string;
  prompt: string;
  purpose: string;
  options: string[];
  role: Role | "all";
  active: boolean;
};
export type Settings = {
  id: "settings";
  start: number;
  open: number;
  close: number;
  resaleEnd: number;
  max: number;
  offerMinutes: number;
  vatRate: string;
  vatBps: number;
  limits: Record<Pool, number>;
  tiers: Tier[];
  questions: Question[];
  diet: boolean;
  options: string[];
  notice: string;
  version: number;
};
export type Order = {
  id: string;
  ref: string;
  role: Role;
  email: string;
  quantity: number;
  unit: number;
  vat: number;
  rate: string;
  bps: number;
  created: number;
  nonce: string;
  request: string;
  state: "held" | "issued" | "expired" | "review" | "offered";
  session?: string;
  payment?: string;
  expires?: number;
  url?: string;
  reminded?: boolean;
  tier?: Tier;
  sponsor?: string;
  replaces?: string;
  wait?: string;
  flag?: string;
  refunded?: number;
  account?: string;
  lastCheck?: number;
  financial?: {
    gross: number;
    net: number;
    currency: "eur";
    rounding: "nearest-cent";
    refunds: {
      seat: string;
      amount: number;
      state: string;
      reference: string;
    }[];
  };
};
export type Seat = {
  id: string;
  order: string;
  ref: string;
  nonce: string;
  proof: string;
  email: string;
  name: string;
  company: string;
  source?: string;
  status: "open" | "invited" | "confirmed" | "cancelled" | "locked";
  diet?: {
    choices: string[];
    note: string;
    notice: string;
    time: number;
    version: number;
  };
  answers?: { question: Question; value: string }[];
  edited?: boolean;
  resale?: boolean;
  refund?: "due" | "pending" | "done" | "failed";
  refundId?: string;
  refundReason?: string;
  refundAttempt?: string;
  changed: number;
  refundStarted?: number;
};
export type Waiting = {
  id: string;
  email: string;
  nonce: string;
  created: number;
  position: number;
  status: "waiting" | "offered" | "sold" | "passed";
};
export type Letter = {
  id: string;
  to: string;
  subject: string;
  target: string;
  nonce: string;
  text: string;
  created: number;
  status: "queued" | "sending" | "sent" | "failed" | "unknown";
  attempt: number;
};
export type Entry = {
  id: string;
  action: string;
  time: number;
  target: string;
};
export interface State {
  settings: Settings;
  orders: Order[];
  seats: Seat[];
  waiting: Waiting[];
  mail: Letter[];
  history: Entry[];
}
const groups = ["orders", "seats", "waiting", "mail", "history"] as const;
function defaults(): Settings {
  return {
    id: "settings",
    start: 0,
    open: 0,
    close: 0,
    resaleEnd: 0,
    max: 10,
    offerMinutes: 60,
    vatRate: "",
    vatBps: 0,
    limits: { attendee: 137, student: 30, team: 10, speaker: 17, sponsor: 16 },
    tiers: [],
    questions: [],
    diet: false,
    options: [
      ...dietCategories.map((d) => d.label),
      "Peanut allergy",
      "Tree nut allergy",
      "Egg allergy",
      "Avoid cross-contact",
    ],
    notice:
      "I explicitly consent to SDLCAI using these optional dietary details to plan possible event catering. I can withdraw on this page. Answers are deleted within seven days after the event or sooner if catering is ruled out.",
    version: 1,
  };
}
export function remaining(s: State, group: Pool) {
  return (
    s.settings.limits[group] -
    s.orders.reduce((n, o) => {
      if (pool(o.role) !== group || o.state === "expired") return n;
      if (o.state === "issued")
        return (
          n +
          s.seats.filter((t) => t.order === o.id && t.status !== "cancelled")
            .length
        );
      return n + (o.replaces ? 0 : o.quantity);
    }, 0)
  );
}
export function audit(s: State, action: string, target: string) {
  s.history.push({ id: uid(), time: Date.now(), action, target });
}
function projection(s: State): AttendeeRecord[] {
  const people: AttendeeRecord[] = [];
  for (const seat of s.seats) {
    if (seat.status === "cancelled") continue;
    const o = s.orders.find((o) => o.id === seat.order)!;
    const assigned = seat.status === "confirmed" || !!seat.name;
    people.push({
      id: seat.id,
      source: "native",
      sourceKey: `ticket:${seat.ref.toLowerCase()}`,
      name: assigned ? seat.name : "",
      email: assigned ? seat.email : "",
      company: assigned ? seat.company : "",
      ticketCode: seat.ref,
      orderCode: o.ref,
      status: seat.status === "locked" ? "cancelled" : "active",
      unassigned: !assigned,
      badge: assigned,
      type:
        o.role === "sponsor"
          ? "sponsor"
          : pool(o.role) === "team"
            ? "organizer"
            : "attendee",
    });
  }
  return parseAttendeeRoster(people);
}
type Stored = { id: string; kind: string; ciphertext: string; iv: string };
export async function loadTickets(env: TicketEnv) {
  const db = env.INTERESTS;
  check(
    currentEvent(env).ticketing && currentEvent(env).id !== "2026",
    "Ticketing unavailable.",
    404,
  );
  const [, head, rows, roster, arrivals] = await db.batch<
    Record<string, string | number>
  >([
    db.prepare("INSERT OR IGNORE INTO ticket_revision(id,version) VALUES(1,0)"),
    db.prepare("SELECT version,arrivals FROM ticket_revision"),
    db.prepare("SELECT * FROM ticket_records ORDER BY rowid"),
    db.prepare("SELECT revision,ciphertext,iv FROM attendee_roster WHERE id=1"),
    db.prepare(
      "SELECT attendee_id FROM attendee_arrivals WHERE arrived_at IS NOT NULL",
    ),
  ]);
  const version = Number(head!.results[0]!.version);
  const before = roster!.results[0]!;
  const arrived = new Set(arrivals!.results.map((r) => String(r.attendee_id)));
  const key = await importAesKey(env.EMAIL_ENCRYPTION_KEY);
  const s: State = {
    settings: defaults(),
    orders: [],
    seats: [],
    waiting: [],
    mail: [],
    history: [],
  };
  const old = new Map<string, string>();
  const records = rows!.results as unknown as Stored[];
  const raw = await Promise.all(
    records.map((r) => decryptTextWithKey(r.ciphertext, r.iv, key)),
  );
  for (const [i, r] of records.entries()) {
    const text = raw[i]!;
    old.set(r.id, text);
    if (r.kind === "settings") s.settings = JSON.parse(text);
    else s[r.kind as (typeof groups)[number]].push(JSON.parse(text));
  }
  const rosterText = before.ciphertext
    ? await decryptTextWithKey(
        String(before.ciphertext),
        String(before.iv),
        key,
      )
    : "[]";
  check(
    !parseAttendeeRoster(JSON.parse(rosterText)).some(
      (p) => p.source !== "native",
    ),
    "Use an empty event dataset for ticketing.",
    409,
  );
  async function save(
    desk?: {
      id: string;
      actor: string;
      session: string | null;
      revision: number;
      rosterRevision: number;
    },
    purge = false,
  ) {
    for (const k of Object.keys(s.settings.limits) as Pool[])
      check(remaining(s, k) >= 0, `Not enough ${k} places.`, 409);
    const next = JSON.stringify(projection(s));
    const changed: Stored[] = [];
    async function add(kind: string, row: { id: string }) {
      const text = JSON.stringify(row);
      if (old.get(row.id) !== text)
        changed.push({
          id: row.id,
          kind,
          ...(await encryptTextWithKey(text, key)),
        });
      old.delete(row.id);
    }
    await add("settings", s.settings);
    for (const kind of groups) for (const row of s[kind]) await add(kind, row);
    const now = new Date().toISOString();
    // Deliberately fail the CHECK constraint on a stale snapshot. D1 rolls back
    // the whole batch, including the roster, delivery intents and audit events.
    const writes = [
      db
        .prepare(
          `UPDATE ticket_revision SET version=CASE WHEN version=? AND arrivals=?
      AND (SELECT revision FROM attendee_roster WHERE id=1)=? THEN version+1 ELSE -1 END WHERE id=1`,
        )
        .bind(version, head!.results[0]!.arrivals, before.revision),
    ];
    if (old.size)
      writes.push(
        db
          .prepare(
            "DELETE FROM ticket_records WHERE id IN (SELECT value FROM json_each(?))",
          )
          .bind(JSON.stringify([...old.keys()])),
      );
    for (let i = 0; i < changed.length; i += 40)
      writes.push(
        db
          .prepare(
            `INSERT INTO ticket_records(id,kind,ciphertext,iv)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.kind'),json_extract(value,'$.ciphertext'),json_extract(value,'$.iv') FROM json_each(?) WHERE true
      ON CONFLICT(id) DO UPDATE SET ciphertext=excluded.ciphertext, iv=excluded.iv`,
          )
          .bind(JSON.stringify(changed.slice(i, i + 40))),
      );
    if (next !== rosterText) {
      const sealed = await encryptTextWithKey(next, key);
      writes.push(
        db
          .prepare(
            "UPDATE attendee_roster SET ciphertext=?,iv=?,revision=revision+1,updated_at=? WHERE id=1",
          )
          .bind(sealed.ciphertext, sealed.iv, now),
      );
    }
    if (purge) {
      for (const sql of [
        "UPDATE badge_workspace SET ciphertext=NULL,iv=NULL,revision=revision+1 WHERE ciphertext IS NOT NULL",
        "DELETE FROM attendee_message_deliveries",
        "DELETE FROM attendee_message_preferences",
        "DELETE FROM attendee_message_campaigns",
        "UPDATE attendee_message_draft SET subject='',text_body='',revision=revision+1 WHERE subject<>'' OR text_body<>''",
        "DELETE FROM registration_staff_sessions",
        "DELETE FROM attendee_arrivals",
        "DELETE FROM attendee_arrival_events",
      ])
        writes.push(db.prepare(sql));
    }
    if (desk) {
      check(
        desk.rosterRevision === before.revision && !arrived.has(desk.id),
        "Reload the desk.",
        409,
      );
      writes.push(
        db
          .prepare(
            `UPDATE ticket_revision SET version=-1 WHERE
        COALESCE((SELECT revision FROM attendee_arrivals WHERE attendee_id=?),0)<>? OR
        (? IS NOT NULL AND NOT EXISTS(SELECT 1 FROM registration_staff_sessions s JOIN registration_access_grants g ON g.id=s.grant_id WHERE s.token_hash=? AND s.expires_at>? AND g.revoked_at IS NULL))`,
          )
          .bind(desk.id, desk.revision, desk.session, desk.session, now),
      );
      writes.push(
        db
          .prepare(
            `INSERT INTO attendee_arrivals(attendee_id,arrived_at,arrived_by,revision) VALUES(?,?,?,1)
        ON CONFLICT(attendee_id) DO UPDATE SET arrived_at=excluded.arrived_at,arrived_by=excluded.arrived_by,revision=attendee_arrivals.revision+1`,
          )
          .bind(desk.id, now, desk.actor),
      );
    }
    try {
      await db.batch(writes);
    } catch (e) {
      if (String(e).includes("CHECK constraint"))
        throw new TicketError(
          "Another change was saved first. Reload and retry.",
          409,
        );
      throw e;
    }
  }
  return { s, save, version, arrived };
}
export type Snapshot = Awaited<ReturnType<typeof loadTickets>>;
