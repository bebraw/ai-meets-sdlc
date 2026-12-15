import { currentEvent } from "./event-workspaces.ts";
import { escapeHtml } from "./speaker-workspace-utils.ts";
import type { TicketEnv } from "./ticket-store.ts";
export function ticketHtml(env: TicketEnv, admin: boolean) {
  const e = currentEvent(env),
    label = escapeHtml(e.label);
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${label} · Tickets</title><link rel="stylesheet" href="/assets/tickets.css">
  <script type="module" src="/assets/tickets.js"></script></head>
  <body data-event="${e.id}" data-mode="${admin ? "admin" : "public"}"><header><a href="/">SDLCAI</a><span>${label}</span>
  ${admin ? `<a href="/admin/events/">Events</a><a href="/admin/events/${e.id}/">Event desk</a><a href="/admin/events/${e.id}/attendees/">Attendees</a>` : `<a href="/events/${e.id}/tickets/">Tickets</a>`}</header>
  ${env.ticketReview ? `<aside>Local review · simulated payments and email · no real charges</aside>` : ""}
  <main><div id="status" role="status" tabindex="-1"></div><div id="app">Loading tickets…</div>
  <details id="privacy"><summary>Registration &amp; privacy</summary>
  <p>SDLCAI / Toska Osuuskunta uses your contact and registration details to administer admission, deliver tickets and send event information. We receive invitations from buyers, sponsors, organizers and university registrations through Webropol. Order contacts see assignment status, name and address, never private answers. We use Stripe for payment and Cloudflare for hosting and transactional email.</p>
  <p>Dietary answers are optional. Designated organizers use them to plan catering and share aggregate requirements. Withdraw consent from your ticket at any time. We remove those answers within 7 days after the event, and attendee profiles within 30 days. Financial records have separate statutory retention. Marketing requires separate confirmation. Unsubscribe in any newsletter.</p>
  <p>Contact <a href="mailto:info@sdlcai.org">info@sdlcai.org</a> for access, correction, erasure or other rights. <a href="/privacy-policy/">Privacy policy</a></p></details></main></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private,no-store",
        "referrer-policy": "no-referrer",
        "x-robots-tag": "noindex",
        "content-security-policy":
          "default-src 'self'; frame-ancestors 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; base-uri 'none'; object-src 'none'; form-action 'self'",
      },
    },
  );
}
