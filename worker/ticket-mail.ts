import { currentEvent, eventLink } from "./event-workspaces.ts";
import {
  mailHtml,
  mailOrigin,
  signMailToken,
  verifyMailToken,
} from "./mail-utils.ts";
import {
  check,
  day,
  loadTickets,
  uid,
  type State,
  type TicketEnv,
  type Letter,
  type Order,
  type Seat,
  type Waiting,
} from "./ticket-store.ts";

type Target = Order | Seat | Waiting;
export const origin = (env: TicketEnv) =>
  env.ticketReview?.origin ?? mailOrigin(env);
export const ticketPage = (env: TicketEnv) =>
  origin(env) + eventLink("/tickets/", env);
export function findTarget(s: State, id: unknown) {
  return (
    s.orders.find((o) => o.id === id) ??
    s.seats.find((t) => t.id === id) ??
    s.waiting.find((w) => w.id === id)
  );
}
export async function grant(env: TicketEnv, s: State, t: Target) {
  return signMailToken(
    {
      id: t.id,
      n: t.nonce,
      until: Math.min(Date.now() + 30 * day, s.settings.start + 30 * day),
    },
    env,
    "tickets",
  );
}
export async function resolveGrant(env: TicketEnv, s: State, token: string) {
  const data = await verifyMailToken(token, env, "tickets");
  const t = findTarget(s, data?.id);
  check(
    t && data && t.nonce === data.n && Number(data.until) > Date.now(),
    "Link expired or replaced. Request a new email.",
    403,
  );
  return t;
}
export function queue(s: State, t: Target, subject: string, text: string) {
  if (!t.email) return;
  s.mail.push({
    id: uid(),
    to: t.email,
    subject,
    target: t.id,
    nonce: t.nonce,
    text,
    created: Date.now(),
    status: "queued",
    attempt: 0,
  });
}
export function notify(s: State, email: string, text: string) {
  if (email)
    s.mail.push({
      id: uid(),
      to: email,
      subject: "Ticket update",
      target: "",
      nonce: "",
      text,
      created: Date.now(),
      status: "queued",
      attempt: 0,
    });
}
export async function message(env: TicketEnv, s: State, m: Letter) {
  const t = findTarget(s, m.target);
  if (m.target && (!t || t.nonce !== m.nonce || t.email !== m.to)) return null;
  if (
    m.subject === "Unassigned tickets" &&
    !s.seats.some(
      (seat) =>
        seat.order === m.target && ["open", "invited"].includes(seat.status),
    )
  )
    return null;
  if (
    m.subject === "A place is available" &&
    t &&
    "state" in t &&
    t.state !== "offered"
  )
    return null;
  const link = t ? `${ticketPage(env)}#${await grant(env, s, t)}` : "";
  const text = `${currentEvent(env).label}\n\n${m.text}\n\n${link}\n\nKeep private links to yourself. For corrections, access or deletion contact info@sdlcai.org. Privacy: ${ticketPage(env)}#privacy`;
  return {
    to: m.to,
    subject: `${currentEvent(env).label} · ${m.subject}`,
    text,
    link,
  };
}
export async function deliver(env: TicketEnv) {
  if (env.ticketReview) return;
  const { s, save } = await loadTickets(env);
  const batch = s.mail.filter((m) => m.status === "queued").slice(0, 30);
  if (!batch.length) return;
  for (const m of batch) {
    m.status = "sending";
    m.attempt = Date.now();
  }
  await save();
  const results = new Map<string, Letter["status"]>();
  for (const m of batch) {
    try {
      const content = await message(env, s, m);
      if (content)
        await env.EMAIL.send({
          from: { email: "info@sdlcai.org", name: "SDLCAI" },
          to: m.to,
          replyTo: "info@sdlcai.org",
          subject: content.subject,
          text: content.text,
          html: mailHtml(content.text),
        });
      results.set(m.id, "sent");
    } catch {
      results.set(m.id, "unknown");
    }
  }
  const fresh = await loadTickets(env);
  for (const m of fresh.s.mail) {
    const status = results.get(m.id);
    if (status && m.status === "sending") m.status = status;
  }
  await fresh.save();
}
