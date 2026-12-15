import { ticketFixture } from "../test/helpers/ticket-fixture.mjs";
const fixture = await ticketFixture();
console.log(`Local Exchange review · disposable data only
Tickets: ${fixture.base}/tickets/
Organizer: ${fixture.base}/admin/tickets/
Username: events-admin   Password: events-password
Catering key: review-catering
Use Mail & log for private links. Ctrl+C discards this session.`);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await fixture.dispose();
    process.exit(0);
  });
