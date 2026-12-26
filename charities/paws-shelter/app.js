// Charity page logic. The assistant's actions (site-actions.js) and the
// page's own buttons call the same operations here.
export const App = { config: null, page: null };

async function loadConfig() {
  if (!App.config) App.config = await (await fetch("charity.config.json")).json();
  return App.config;
}

class DeskPage {
  async listShifts(args = {}) {
    const q = new URLSearchParams();
    if (args.from) q.set("from", args.from);
    if (args.to) q.set("to", args.to);
    if (args.skills?.length) q.set("skills", args.skills.join(","));
    const res = await fetch(`api/shifts?${q}`);
    if (!res.ok) return { ok: false, reason: "The desk could not list shifts just now." };
    return res.json();
  }
  async deskInfo() {
    const res = await fetch("api/desk-info");
    return res.ok ? res.json() : { ok: false, reason: "Desk information unavailable." };
  }
}
App.page = new DeskPage();

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function fmtDate(iso) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString("en-GB", { weekday: "short" }),
    date: d.getDate(),
    when: d.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
  };
}

async function render() {
  const config = await loadConfig();
  document.title = location.pathname.endsWith("volunteer.html")
    ? `Volunteer shifts — ${config.name}` : `${config.name} — Volunteer`;
  document.querySelectorAll("[data-charity-name]").forEach((n) => (n.textContent = config.name));
  document.querySelectorAll("[data-tagline]").forEach((n) => (n.textContent = config.tagline));
  document.querySelectorAll("[data-about]").forEach((n) => (n.textContent = config.about));
  document.querySelectorAll("[data-address]").forEach((n) => (n.textContent = config.address));
  document.querySelectorAll("[data-origin]").forEach((n) => (n.textContent = new URL(config.origin).host));
  if (!config.sample) document.querySelectorAll(".tag.sample").forEach((n) => n.remove());

  const list = document.querySelector("#shift-list");
  if (!list) return;
  const out = await App.page.listShifts();
  list.replaceChildren();
  if (!out.ok || !out.shifts.length) {
    list.append(el("p", "Nothing open just now. Please check back soon."));
    return;
  }
  for (const shift of out.shifts) {
    const f = fmtDate(shift.start);
    const ticket = el("article", "", "ticket");
    const stub = el("div", "", "stub");
    stub.append(el("div", f.day, "day"), el("div", String(f.date), "date"), el("div", shift.start.slice(11, 16)));
    const body = el("div", "", "body");
    body.append(el("h3", shift.title), el("p", shift.description), el("p", `${f.when} · ${shift.address} · ${shift.placesLeft} of ${shift.spots} places left`, "meta"));
    if (shift.requirements?.length) {
      const ul = el("ul");
      for (const r of shift.requirements) ul.append(el("li", r.label));
      body.append(ul);
    }
    const btn = el("button", "Sign me up", "primary");
    btn.addEventListener("click", () => showSignUp(shift));
    body.append(btn);
    ticket.append(stub, body);
    list.append(ticket);
  }
}

function showSignUp(shift) {
  const box = document.querySelector("#signup-box");
  if (!box) return;
  box.hidden = false;
  box.replaceChildren(el("h2", `Sign up: ${shift.title}`));
  const form = el("form");
  form.innerHTML = `
    <label>Your name <input name="name" required maxlength="80" autocomplete="name"></label>
    <label>Mobile phone <input name="phone" required maxlength="24" autocomplete="tel"></label>
    <p class="meta">Your name and phone go to this charity only, on this page.</p>
    <button class="primary" type="submit">Send my sign-up</button>
    <p role="status"></p>`;
  const requestId = crypto.randomUUID();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = form.querySelector("[role=status]");
    const data = new FormData(form);
    const res = await fetch("api/sign-up", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ shiftId: shift.id, name: data.get("name"), phone: data.get("phone"), requestId }),
    });
    const out = await res.json().catch(() => ({}));
    status.textContent = out.ok
      ? `You're on the rota. Booking code ${out.bookingId} — keep it to collect your signed hours record.`
      : (out.reason || "Sign-up did not go through. Nothing was booked.");
    if (out.ok) render();
  });
  box.append(form);
  box.scrollIntoView({ behavior: "smooth" });
}

function wireCollect() {
  const form = document.querySelector("#collect-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const status = form.querySelector("[role=status]");
    const res = await fetch("api/collect", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ bookingCode: data.get("bookingCode"), phoneLast4: data.get("phoneLast4") }),
    });
    const out = await res.json().catch(() => ({}));
    status.textContent = out.ok
      ? (out.records.length ? `Signed record ready:\n${JSON.stringify(out.records[0])}` : "No signed record yet. The charity signs it after your shift.")
      : (out.reason || "Could not collect records.");
  });
}

render().catch(() => {
  const list = document.querySelector("#shift-list");
  if (list) list.textContent = "Shifts could not load. The page still works; please try again.";
});
wireCollect();
