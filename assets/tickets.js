// Event-scoped public and organizer views. All user data is inserted as text.
const { event, mode } = document.body.dataset;
const admin = mode === "admin";
const root = `/events/${event}`;
const endpoint = `${root}/api/${admin ? "admin/" : ""}tickets`;
const app = document.querySelector("#app"),
  status = document.querySelector("#status");
const fragment = location.hash.slice(1);
const returned = new URLSearchParams(location.search).get("return");
const storage = `tickets:${event}:`;
let token =
  admin || fragment === "privacy"
    ? ""
    : fragment ||
      (returned && sessionStorage.getItem(storage + returned)) ||
      "";
if (fragment === "privacy") document.querySelector("#privacy").open = true;
if (fragment || returned) history.replaceState(null, "", location.pathname);
let data,
  tab = "Orders",
  busy = false,
  backToOrder = "",
  checkReturn = !!returned;
const node = (tag, ...children) => {
  const el = document.createElement(tag);
  el.append(
    ...children.filter((c) => c !== undefined && c !== null && c !== false),
  );
  return el;
};
const cls = (name, ...items) => {
  const el = node("div", ...items);
  el.className = name;
  return el;
};
const row = (...items) => cls("row", ...items),
  grid = (...items) => cls("grid", ...items);
const h = (label) => node("h2", label),
  p = (label) => node("p", label);
const panel = (title, ...items) => node("section", h(title), ...items);
const details = (title, ...items) =>
  node("details", node("summary", title), ...items);
const link = (label, href) => {
  const a = node("a", label);
  a.href = href;
  return a;
};
function field(label, name, value = "", type = "text", required = true) {
  const el = node(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") el.type = type;
  el.name = name;
  el.required = required;
  el.value = value ?? "";
  if (type === "number") el.min = 1;
  if (type === "textarea") el.rows = 4;
  return node("label", label, el);
}
function select(label, name, options, value) {
  const el = node("select");
  el.name = name;
  for (const item of options) {
    const [key, title] = Array.isArray(item) ? item : [item, item];
    el.add(new Option(title, key, false, key === value));
  }
  return node("label", label, el);
}
function tick(label, name, checked = false, value = "yes") {
  const el = node("input");
  el.type = "checkbox";
  el.name = name;
  el.checked = checked;
  el.value = value;
  const wrap = node("label", el, label);
  wrap.className = "check";
  return wrap;
}
const news = () =>
  tick(
    "Email me SDLCAI news and future event announcements. Confirm separately by email; unsubscribe anytime.",
    "news",
  );
const date = (n) =>
  new Date(n).toLocaleString("en-GB", {
    timeZone: "Europe/Helsinki",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " Helsinki";
const lines = (v) =>
  v
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
function say(value) {
  status.textContent = value;
  if (value) status.focus();
}
async function run(fn) {
  if (busy) return;
  busy = true;
  say("");
  try {
    await fn();
  } catch (e) {
    say(e.message);
    if (window.turnstile)
      for (const id of challenges) window.turnstile.reset(id);
  } finally {
    busy = false;
  }
}
function button(title, fn, secondary = true) {
  const el = node("button", title);
  el.type = "button";
  if (secondary) el.className = "secondary";
  el.onclick = () => run(fn);
  return el;
}
function form(title, fields, submit) {
  const send = node("button", title);
  const f = node("form", ...fields, send);
  f.onsubmit = (e) => {
    e.preventDefault();
    const values = new FormData(f);
    run(async () => {
      send.disabled = true;
      try {
        await submit(Object.fromEntries(values), values, f);
      } finally {
        send.disabled = false;
      }
    });
  };
  return f;
}
async function api(action, body = {}) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-admin-action": "tickets",
    },
    body: JSON.stringify({ action, token, revision: data?.version, ...body }),
  });
  if (!res.headers.get("content-type")?.includes("json"))
    throw Error("Session unavailable. Sign in or reload.");
  const value = await res.json();
  if (!res.ok)
    throw Error(value.error || "Please check the form and try again.");
  return value;
}
async function change(action, body = {}, note = "Saved.") {
  const value = await api(action, body);
  if (action === "invite" && data.ticket) {
    token = backToOrder;
    backToOrder = "";
  }
  if (action === "self") backToOrder = token;
  if (value.token) token = value.token;
  if (value.url) {
    sessionStorage.setItem(storage + value.id, token);
    location.assign(value.url);
    return;
  }
  await load();
  say(value.message || note);
}
const act = (label, action, body = {}, confirmText = "") =>
  button(label, () =>
    !confirmText || confirm(confirmText) ? change(action, body) : null,
  );
let challenges = [];
function security() {
  const el = cls("challenge");
  if (data.siteKey)
    queueMicrotask(async () => {
      if (!window.turnstile) {
        await new Promise((resolve) => {
          let script = document.querySelector("#challenge-script");
          if (!script) {
            script = node("script");
            script.id = "challenge-script";
            script.src =
              "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            document.head.append(script);
          }
          script.addEventListener("load", resolve);
        });
      }
      if (el.isConnected)
        challenges.push(
          window.turnstile.render(el, {
            sitekey: data.siteKey,
            action: "tickets",
            size: "flexible",
          }),
        );
    });
  return el;
}
function storefront() {
  app.append(
    node("h1", "Join us"),
    p(data.start ? date(data.start) : "Registration will open soon."),
  );
  if (data.sale && data.available) {
    const quantity = field("Number of attendees", "quantity", 1, "number"),
      input = quantity.lastChild;
    input.max = Math.min(data.available, data.max);
    const price = cls("price"),
      description = p("");
    input.oninput = () => {
      const n = Number(input.value);
      price.textContent = `€${n * (n >= 3 ? 90 : 100)}`;
      description.textContent =
        n >= 3
          ? `Group price · €90 each · save €${n * 10}`
          : "€100 each · 10% off all seats when you buy 3 or more.";
    };
    input.oninput();
    const id = crypto.randomUUID();
    app.append(
      panel(
        "Attendee tickets",
        p(`${data.available} available · Prices include Finnish VAT.`),
        form(
          "Continue to checkout",
          [
            grid(quantity, price),
            description,
            field("Buyer email", "email", "", "email"),
            p(
              "Assign names after payment. Transfer until the event starts. No routine refunds; organizer-assisted resale may be possible after sellout.",
            ),
            news(),
            security(),
          ],
          (v) =>
            change("buy", {
              request: id,
              email: v.email,
              quantity: v.quantity,
              challenge: v["cf-turnstile-response"],
              news: !!v.news,
            }),
        ),
      ),
    );
  } else if (!data.available && data.wait) {
    app.append(
      panel(
        "Sold out",
        p(
          "Join the waiting list for a €100 resale seat. We invite in signup order. No payment now.",
        ),
        form(
          "Join waiting list",
          [field("Email", "email", "", "email"), security()],
          (v) =>
            change("join", {
              email: v.email,
              challenge: v["cf-turnstile-response"],
            }),
        ),
      ),
    );
  } else if (data.start)
    app.append(
      p(
        data.sale && !data.available
          ? "All remaining seats are in checkout. Please check back shortly."
          : Date.now() < data.open
            ? `Sales open ${date(data.open)}.`
            : "Sales are closed.",
      ),
    );
  if (data.start)
    app.append(
      details(
        "Already have a ticket? Recover your links",
        form(
          "Email my links",
          [field("Your email", "email", "", "email"), security()],
          (v) =>
            change("recover", {
              email: v.email,
              challenge: v["cf-turnstile-response"],
            }),
        ),
      ),
    );
  if (data.tiers.length)
    app.append(
      panel(
        "Sponsor opportunities",
        ...data.tiers.map((t) =>
          node(
            "section",
            node("h3", t.name),
            p(
              `${t.seats} seats · ${t.available ? "Available" : "Fully allocated"}`,
            ),
            node("pre", t.benefits),
          ),
        ),
        link("Ask about sponsorship", "mailto:info@sdlcai.org"),
      ),
    );
}
function invite(t, confirmed) {
  return form(
    confirmed ? "Transfer ticket" : "Send invitation",
    [
      field(
        confirmed ? "Replacement email" : "Invitee email",
        "email",
        "",
        "email",
      ),
    ],
    (v) => {
      if (
        !confirmed ||
        confirm(
          "Transfer this place? The current ticket and its private links will stop working.",
        )
      )
        return change(
          "invite",
          { id: t.id, ref: t.ref, email: v.email },
          "Invitation queued.",
        );
    },
  );
}
function orderPage(o) {
  app.append(
    node("h1", o.role === "sponsor" ? "Sponsor seats" : "Your order"),
    p(
      `${o.ref} · ${o.email} · ${o.quantity} seat(s) · €${(o.unit * o.quantity) / 100}`,
    ),
  );
  if (o.state === "expired") return app.append(p("This checkout has expired."));
  if (o.state === "offered")
    return app.append(
      panel(
        "A place is available",
        p(
          `Offer expires ${date(o.expires)}. Allow 31 minutes before expiry to start Checkout.`,
        ),
        row(act("Accept and pay €100", "accept"), act("Decline", "decline")),
      ),
    );
  if (o.state === "held") {
    app.append(
      panel(
        "Payment pending",
        p(
          "Seats are reserved while we verify payment. Check your email before starting a new purchase.",
        ),
        row(
          data.review
            ? act("Simulate successful Stripe payment", "reviewPay")
            : o.url && link("Resume Stripe Checkout", o.url),
          act("Check payment", "refresh"),
          act(
            "Cancel checkout",
            "decline",
            {},
            "Release this unpaid reservation?",
          ),
        ),
      ),
    );
    if (!data.review && checkReturn) {
      checkReturn = false;
      awaitPayment();
    }
    return;
  }
  const open = o.seats.filter((t) => t.status === "open" && !t.resale);
  app.append(
    h(
      `${o.seats.filter((t) => t.status === "confirmed").length} of ${o.seats.filter((t) => t.status !== "cancelled").length} confirmed`,
    ),
    p(
      "Come back from your order email at any time. Unassigned places stay reserved.",
    ),
    link("Finish later", `${root}/tickets/`),
  );
  if (
    open.length &&
    Date.now() < data.start &&
    !o.seats.some((t) => t.email === o.email && t.status !== "cancelled")
  )
    app.append(
      act("Use one myself", "self", { id: open[0].id, ref: open[0].ref }),
    );
  if (open.length > 1 && Date.now() < data.start)
    app.append(
      details(
        "Invite several people",
        form(
          "Send invitations",
          [field("One email per line", "addresses", "", "textarea")],
          (v) =>
            change(
              "bulk",
              { emails: lines(v.addresses) },
              "Invitations queued.",
            ),
        ),
      ),
    );
  for (const [i, t] of o.seats.entries()) {
    const id = { id: t.id, ref: t.ref };
    const card = panel(
      `Seat ${i + 1} · ${t.used ? "Checked in" : t.status}`,
      p(`${t.ref} ${t.name} ${t.email}`),
    );
    app.append(card);
    if (t.refund || t.resale)
      card.append(p(t.refund ? `Refund: ${t.refund}` : "Resale requested"));
    if (
      t.used ||
      t.refund ||
      t.resale ||
      ["locked", "cancelled"].includes(t.status)
    )
      continue;
    if (t.proof)
      card.append(
        details(
          "Desk fallback",
          p(
            `Private desk code: ${t.proof}. Only share with the person using this seat.`,
          ),
        ),
      );
    if (Date.now() >= data.start) continue;
    if (t.deliveryProblem)
      card.append(
        p(
          "Delivery could not be confirmed. Verify the address before resending.",
        ),
      );
    if (t.status === "open") card.append(invite(t, false));
    if (t.status === "invited")
      card.append(
        act("Resend invitation", "resend", id),
        details("Replace invitation", invite(t, false)),
      );
    if (t.status === "confirmed")
      card.append(details("Transfer", invite(t, true)));
    if (o.unit && !data.available && data.wait)
      card.append(
        act(
          "Request resale",
          "resale",
          id,
          "Authorize the organizer to resell this ticket? The ticket will be locked during offers. You receive the original amount only after a replacement pays.",
        ),
      );
  }
}
function awaitPayment() {
  run(() => change("refresh", {}, "Payment checked."));
}
function ticketPage(t) {
  if (backToOrder)
    app.append(
      button("Back to my order", () => {
        token = backToOrder;
        backToOrder = "";
        return load();
      }),
    );
  app.append(
    node("h1", t.status === "confirmed" ? "Your ticket" : "Confirm your place"),
    p(`${t.role} · ${t.email} · ${date(data.start)}`),
  );
  if (t.locked)
    return app.append(p("This seat is under review. Contact the organizer."));
  const proof = panel(t.ref, p(`Private desk code: ${t.proof}`));
  proof.classList.add("highlight");
  app.append(proof);
  const questions = t.questions.map((q) =>
    select(
      `${q.prompt} · ${q.purpose} · ${q.aggregate ? "Organizer totals" : "Private"} · deleted within ${q.days} days of the event`,
      q.id,
      ["", ...q.options],
      t.answers?.find((a) => a.question.id === q.id)?.value,
    ),
  );
  const fields = [
    field("Full name", "name", t.name),
    field("Company (optional)", "company", t.company, "text", false),
    ...questions,
  ];
  if (t.diet)
    fields.push(
      panel(
        "Catering · optional",
        p("Food is not yet guaranteed. Choose all that apply or skip."),
        grid(
          ...[
            "None",
            ...new Set(
              [...t.options, ...(t.choices ?? [])].filter((x) => x !== "None"),
            ),
          ].map((x) => tick(x, "choice", t.choices?.includes(x), x)),
        ),
        field(
          "Exception only (no diagnosis)",
          "note",
          t.note,
          "textarea",
          false,
        ),
        tick(t.notice, "consent", !!t.choices),
      ),
    );
  fields.push(news());
  app.append(
    form(
      t.status === "confirmed" ? "Save details" : "Confirm registration",
      fields,
      (v, fd) =>
        change("register", {
          ref: t.ref,
          name: v.name,
          company: v.company,
          choices: fd.getAll("choice"),
          note: v.note,
          consent: !!v.consent,
          news: !!v.news,
          version: t.version,
          answers: Object.fromEntries(t.questions.map((q) => [q.id, v[q.id]])),
        }),
    ),
  );
  if (t.choices)
    app.append(
      act("Withdraw dietary consent and delete answers", "eraseDiet", {
        ref: t.ref,
      }),
    );
  if (
    t.status === "confirmed" &&
    !t.used &&
    Date.now() < data.start &&
    ["attendee", "sponsor"].includes(t.role)
  )
    app.append(details("Give my place to someone else", invite(t, true)));
}
async function load() {
  const next = await api("view");
  for (const id of challenges) window.turnstile?.remove(id);
  challenges = [];
  data = next;
  app.replaceChildren();
  if (admin) return dashboard();
  if (data.order) return orderPage(data.order);
  if (data.ticket) return ticketPage(data.ticket);
  if (data.waiting)
    return app.append(
      panel(
        "Waiting list",
        p(data.waiting),
        data.waiting === "waiting" && act("Withdraw", "withdraw"),
      ),
    );
  storefront();
}
const number = (label, key, value) => field(label, key, value, "number");
const multiline = (label, key, values) =>
  field(label, key, values.join("\n"), "textarea");
function tierForm(t = {}) {
  return form(
    t.id ? "Save changes" : "Add tier",
    [
      field("Tier name", "name", t.name),
      field(
        "Benefits and commercial terms",
        "benefits",
        t.benefits,
        "textarea",
        false,
      ),
      grid(
        number("Seats per sponsor", "seats", t.seats ?? 2),
        number("Package limit", "limit", t.limit ?? 1),
      ),
      tick("Available to new sponsors", "active", t.active ?? true),
    ],
    (v) => change("tier", { ...v, id: t.id, active: !!v.active }),
  );
}
function sponsors() {
  const c = data.settings;
  app.append(
    p(
      "Tiers share the sponsor quota. Changes apply to new allocations only. Disable a tier to stop offering it.",
    ),
    panel("New sponsor tier", tierForm()),
  );
  const choices = [];
  for (const t of c.tiers) {
    const granted = data.orders.filter((o) => o.tierId === t.id).length;
    app.append(
      details(
        `${t.name} · ${granted}/${t.limit} granted · ${t.seats} seats each · ${t.active ? "Active" : "Hidden"}`,
        tierForm(t),
      ),
    );
    if (
      t.active &&
      granted < t.limit &&
      data.counts.find((x) => x.pool === "sponsor").left >= t.seats
    )
      choices.push([t.id, `${t.name} · ${t.seats} seats`]);
  }
  if (choices.length)
    app.append(
      panel(
        "Grant sponsor allocation",
        form(
          "Grant and email order link",
          [
            select("Tier", "tier", choices),
            field("Sponsor company", "company"),
            field("Contact email", "email", "", "email"),
          ],
          (v) => change("manual", { ...v, role: "sponsor" }),
        ),
      ),
    );
}
function grants() {
  const preview = cls("stack");
  app.append(
    panel(
      "Add a team member",
      form(
        "Grant and send confirmation",
        [
          select("Role", "role", ["speaker", "organizer", "volunteer"]),
          field("Full name", "name"),
          field("Email", "email", "", "email"),
          field("Company", "company", "", "text", false),
        ],
        (v) => change("manual", v),
      ),
    ),
    panel(
      "University · Webropol",
      p(
        "Upload a UTF-8 CSV with the university’s name and email columns. Ticket reference is preferred. Existing registrations stay intact.",
      ),
      form(
        "Preview import",
        [
          field("CSV file", "file", "", "file"),
          tick(
            "Confirmed authority to share this list and send student confirmations.",
            "authorized",
          ),
          tick(
            "University notice and legal basis cover sharing dietary answers for this event.",
            "covered",
          ),
        ],
        async (v, fd, f) => {
          const csv = await v.file.text();
          const body = {
            csv,
            authorized: !!v.authorized,
            covered: !!v.covered,
          };
          const {
            preview: items,
            digest,
            columns,
            left,
          } = await api("preview", body);
          f.oninput = () => preview.replaceChildren();
          preview.replaceChildren(
            h(`${items.filter((r) => r.result === "New").length} new students`),
            p(
              `Detected columns: ${columns.join(" · ")}. ${left} student places left after import.`,
            ),
            ...items.map((r) => p(`${r.result} · ${r.name} · ${r.email}`)),
            act(
              "Import and send confirmations",
              "import",
              { ...body, digest },
              "Confirm the reviewed students?",
            ),
          );
        },
      ),
      preview,
    ),
  );
}
function questionForm(q = {}) {
  return form(
    "Save question",
    [
      field("Question", "prompt", q.prompt),
      field("Purpose shown to respondent", "purpose", q.purpose),
      select(
        "Audience",
        "role",
        [
          "all",
          "attendee",
          "sponsor",
          "student",
          "organizer",
          "volunteer",
          "speaker",
        ],
        q.role,
      ),
      multiline("Choices · one per line", "options", q.options ?? []),
      number("Days to retain after event (1–30)", "days", q.days ?? 30),
      tick(
        "Show aggregate counts to organizers",
        "aggregate",
        q.aggregate ?? true,
      ),
      tick("Active", "active", q.active ?? true),
    ],
    (v) =>
      change("question", {
        ...v,
        id: q.id,
        options: lines(v.options),
        aggregate: !!v.aggregate,
        active: !!v.active,
      }),
  );
}
function catering() {
  const c = data.settings;
  const notes = cls("stack");
  app.append(
    panel(
      "Catering summary",
      node("pre", data.summary),
      button("Download aggregate summary", () => {
        const url = URL.createObjectURL(
          new Blob([data.summary], { type: "text/plain" }),
        );
        const a = link("Download", url);
        a.download = `${event}-catering.txt`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }),
      details(
        "Restricted review",
        form(
          "Review privately",
          [field("Catering access key", "key", "", "password")],
          async (v) => {
            const result = await api("notes", v);
            notes.replaceChildren(
              ...result.notes.map((t) =>
                p(`${t.ref} · ${t.choices.join(", ")} · ${t.note}`),
              ),
              button("Hide answers", () => notes.replaceChildren()),
            );
          },
        ),
        notes,
      ),
    ),
    details(
      "Dietary options and consent",
      form(
        "Save catering settings",
        [
          tick("Ask about dietary needs", "active", c.diet),
          multiline("Structured choices · one per line", "options", c.options),
          field("Consent text", "notice", c.notice, "textarea"),
        ],
        (v) => {
          if (
            c.diet &&
            !v.active &&
            !confirm("Turning this off deletes all dietary answers. Continue?")
          )
            return;
          return change("diet", {
            active: !!v.active,
            options: lines(v.options),
            notice: v.notice,
          });
        },
      ),
    ),
    h("Registration questions"),
    ...data.answerTotals.map(p),
    p(
      "Use optional, non-sensitive choices. For dietary information use the dedicated consent form.",
    ),
    ...c.questions.map((q) => details(q.prompt, questionForm(q))),
    details("New question", questionForm()),
  );
}
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Helsinki",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const local = (n) => (n ? clock.format(n).replace(" ", "T") : "");
function timestamp(value) {
  const matches = [2, 3]
    .map((offset) => Date.parse(`${value}:00+0${offset}:00`))
    .filter((n) => local(n) === value);
  if (matches.length !== 1)
    throw Error("Choose a Helsinki time outside the daylight saving change.");
  return matches[0];
}
function settings() {
  const c = data.settings;
  const times = [
    ["start", "Event start / transfer cutoff"],
    ["open", "Sales open"],
    ["close", "Sales close"],
    ["resaleEnd", "Resale closes"],
  ];
  app.append(
    panel(
      "Sales · Helsinki time",
      p(
        "No programme required. Confirm the start time before granting tickets. The start locks after the first order.",
      ),
      form(
        "Save sales settings",
        [
          grid(
            ...times.map(([key, label]) =>
              field(label, key, local(c[key]), "datetime-local"),
            ),
          ),
          grid(
            number("Max per order", "max", c.max),
            number("Offer length (minutes)", "offerMinutes", c.offerMinutes),
          ),
          grid(
            field("Stripe inclusive tax rate ID", "vatRate", c.vatRate),
            number(
              "VAT basis points (e.g. 2550 = 25.5%)",
              "vatBps",
              c.vatBps || "",
            ),
          ),
        ],
        (v) =>
          change("configure", {
            ...v,
            ...Object.fromEntries(
              times.map(([key]) => [key, timestamp(v[key])]),
            ),
          }),
      ),
    ),
    panel(
      "Release uncommitted places",
      form(
        "Move to paid inventory",
        [
          select("Pool", "pool", ["sponsor", "student", "team", "speaker"]),
          number("Quantity", "quantity", 1),
        ],
        (v) =>
          confirm("Release these places to paying attendees?") &&
          change("release", v),
      ),
    ),
  );
}
function orders() {
  const search = field(
    "Find an order, company, name or ticket",
    "search",
    "",
    "search",
    false,
  );
  const results = cls("stack");
  app.append(
    p(
      `${data.waiting} people waiting · ${data.orders.length} orders and grants`,
    ),
    search,
    results,
  );
  function draw() {
    const query = search.lastChild.value.trim().toLowerCase();
    results.replaceChildren();
    for (const o of data.orders.slice().reverse()) {
      if (!JSON.stringify(o).toLowerCase().includes(query)) continue;
      const card = details(
        `${o.ref} · ${o.sponsor || o.email} · ${o.tier || o.role} × ${o.quantity} · ${o.state}${o.flag ? " · Review" : ""}${o.seats.some((t) => t.resale || t.refund) ? " · Resale / refund" : ""}`,
        p(
          `${o.email} · €${(o.unit * o.quantity) / 100} · ${o.payment || o.session || "No payment reference"}`,
        ),
      );
      if (o.flag) card.append(p(o.flag));
      if (o.role === "attendee" && o.state !== "expired")
        card.append(
          row(
            act("Reconcile", "reconcile", { id: o.id }),
            ["held", "offered"].includes(o.state) &&
              act(
                "Expire reservation",
                "expire",
                { id: o.id },
                "Expire if unpaid?",
              ),
          ),
        );
      for (const t of o.seats) {
        const id = { id: t.id };
        const seat = node(
          "section",
          node("h3", `${t.ref} · ${t.used ? "Checked in" : t.status}`),
          p(
            `${t.name} ${t.email} ${t.refund ? `Refund ${t.refund} · ${t.refundReason}` : ""}`,
          ),
        );
        if (t.email && t.status !== "cancelled")
          seat.append(act("Send ticket link", "resend", id));
        if (!t.used && t.status !== "cancelled" && !t.refund) {
          if (t.resale && t.status !== "locked")
            seat.append(
              row(
                act(
                  "Offer to next person",
                  "offer",
                  id,
                  "Lock this seat and invite the next person?",
                ),
                act("Close resale request", "releaseRequest", id),
              ),
            );
          else if (!o.unit)
            seat.append(
              act(
                "Cancel free seat",
                "cancelFree",
                id,
                "Cancel this admission?",
              ),
            );
          else if (!t.resale)
            seat.append(
              details(
                "Exceptional refund",
                form(
                  `Refund €${o.unit / 100}`,
                  [field("Reason", "reason")],
                  (v) =>
                    confirm(
                      "Refund original payer and invalidate this seat?",
                    ) && change("refund", { ...id, ...v }),
                ),
              ),
            );
        }
        if (t.refund && t.refund !== "done")
          seat.append(
            act(
              `Process refund €${o.unit / 100}`,
              "refund",
              id,
              "Confirm refund to original payer?",
            ),
          );
        card.append(seat);
      }
      results.append(card);
    }
    if (!results.children.length) results.append(p("No matching orders."));
  }
  search.lastChild.oninput = draw;
  draw();
}
function delivery() {
  app.append(
    h("Email and activity"),
    act("Run maintenance", "maintenance"),
    ...data.mailbox.map((m) =>
      details(
        `${m.subject} · ${m.to}`,
        m.link && link("Open private link", m.link),
        node("pre", m.text),
      ),
    ),
    ...data.delivery.map((m) =>
      row(
        p(`${m.to} · ${m.subject} · ${m.status}`),
        ["unknown", "failed"].includes(m.status) &&
          act(
            "Retry",
            "retry",
            { id: m.id },
            "The original email may have arrived. Send again?",
          ),
      ),
    ),
    ...data.history.map((a) => p(`${date(a.time)} · ${a.action}`)),
  );
}
function dashboard() {
  const tabs = {
    Orders: orders,
    Sponsors: sponsors,
    Grants: grants,
    "Questions & food": catering,
    Settings: settings,
    "Mail & log": delivery,
  };
  app.append(
    node("h1", "Ticket desk"),
    row(
      link("Open ticket page ↗", `${root}/tickets/`),
      button("Refresh", load),
    ),
    cls(
      "counts",
      ...data.counts.map((c) =>
        node("div", node("strong", `${c.left}/${c.limit}`), `${c.pool} left`),
      ),
    ),
  );
  if (!data.settings.start) {
    app.append(p("Set event hours and VAT before taking registrations."));
    if (tab === "Orders") tab = "Settings";
  }
  app.append(
    row(
      ...Object.keys(tabs).map((label) => {
        const el = button(label, () => {
          tab = label;
          app.replaceChildren();
          dashboard();
        });
        el.setAttribute("aria-pressed", String(tab === label));
        return el;
      }),
    ),
  );
  tabs[tab]();
}
load().catch((e) => {
  say(e.message);
  app.replaceChildren(link("Return to tickets", `${root}/tickets/`));
});
