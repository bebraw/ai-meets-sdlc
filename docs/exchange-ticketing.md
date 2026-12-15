# Exchange ticketing

## Local review

Use Node 24, `npm ci` and `npm run tickets:review`. Open the two URLs printed
by the command. Sign in as `events-admin` with `events-password`. The catering
review key is `review-catering`. Stop with Ctrl+C to discard the database.
Use fictional addresses only. The test Worker on loopback simulates checkout,
refunds and ticket email. **Mail & log** opens private links in the fixture.
The news checkbox does not send a confirmation in this mode.

- Buy three places for €270. Simulate payment, use one yourself and invite
  two guests. Open an invitation through Mail & log; confirm and transfer it.
  The original link should stop working. Try the individual desk code on a
  remaining unassigned seat in Attendees.
- Under **Sponsors**, add a package, set its benefits, included seats and
  package limit, then grant it to a company. Change the tier name or seats,
  or hide it. Check the original grant in Orders and the updated offer on
  the public page. Every tier draws from the same 16 places.
- Under **Grants**, try a Webropol CSV with headers `Name;Email;Ticket code;Diet`.
  Preview before confirming. Reimport to check duplicate handling. Under
  **Questions & food**, compare the aggregate download with restricted review.
- Buy the remaining paid inventory in one order (the fixture allows 137).
  Join the waiting list with another address. Request resale from the original
  buyer link. From Orders offer the seat, open the email and pay €100. Approve
  the original refund. Check that the retained seats still cost €90 each.

The fixture uses 09:00 Helsinki on 6 April 2027 or a future date if necessary,
an illustrative VAT rate and a 90-minute offer. These are review settings.
Use `npm test` and then `npm run tickets:browser-check` for automated checks.

## Provisioning and operation

Follow [event administration](event-administration.md) for a new empty event
with dedicated D1 and R2 bindings. Apply migration 0045. Set `ticketing: true`
on the `exchange` entry in `EVENT_WORKSPACES`. This enables the link from
`/exchange/`, `/events/exchange/tickets/` and `/events/exchange/admin/tickets/`.
Use an empty attendee roster: ticket rows are authoritative and the attendee
document is a projection for registration, badges and communications.

Configure the site's encryption key, public origin, email binding, shared
newsletter, Turnstile keys and permitted hostnames. Set `STRIPE_SECRET_KEY`,
`STRIPE_ACCOUNT_ID`, `STRIPE_WEBHOOK_SECRET` and a strong `TICKET_CATERING_KEY`
available only to designated catering staff. Point Stripe at
`/events/exchange/api/tickets/webhook` for checkout session completion and
expiry, refund creation/updates and charge refund/dispute events. Use Stripe
test mode first. Configure the active inclusive Finnish tax rate in Stripe.
Set its `txr_…` ID and basis points, opening, closing, transfer cutoff (event
start), order limit and resale timing in Settings. Confirm the start before
granting tickets. Allow at least 31 minutes before the event for Checkout.

Verify the seller, classification and rate with the accountant. In Stripe
test mode check the receipt, credit document and actual report coverage for
one, two and three seats, a partial refund and a resale. Manual tax rates
may not appear in Stripe Tax reports. Confirm any paid invoice requirement
and report workflow before opening sales. Check delivery, expired sessions,
duplicate events and missed redirects against the actual provider.

The hourly job handles reminders, cleanup, payment reconciliation and queued
email. Orders also supports manual reconciliation. Never release a hold on
the basis of elapsed time. For an unresolved creation or refund, compare the
order metadata and payment in Stripe before intervening. Check Mail & log
for unknown sends; confirm delivery before retrying. Review unprocessed
refunds before the operational retention deadline.

Document controller roles, legal bases, processor transfers and university
authorization before importing. Keep dietary collection off until approved.
Disabling it removes stored dietary responses. Invitations expire within
30 days; recovery emails issue fresh links. Completed email payloads are
pruned after a day. The hourly job starts deletion up to one hour early for
the 7-day dietary and 30-day operational deadlines. Payment references,
amounts and refund records remain for accounting. Native events skip legacy
R2 attendee and mailing snapshots. Restrict D1 recovery access, record the
provider recovery window, and run maintenance before reopening a restored
database. Delete organizer downloads, print files and external catering
copies by the corresponding deadline.
