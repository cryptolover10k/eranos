// Staff rota board (spec §9.3F): Booked / Attended / Signed columns.
const $ = (s) => document.querySelector(s);
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
async function api(path, body) {
  const res = await fetch(`../api/staff/${path}`, body ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  } : {});
  return { status: res.status, out: await res.json().catch(() => ({})) };
}

async function load() {
  const config = await (await fetch("../charity.config.json")).json();
  document.querySelectorAll("[data-charity-name]").forEach((n) => (n.textContent = config.name));
  if (!config.sample) document.querySelectorAll(".tag.sample").forEach((n) => n.remove());
  const key = await fetch("../.well-known/eranos-signing-key.json").then((r) => r.ok ? r.json() : null).catch(() => null);
  if (key?.keys?.[0]) $("#fingerprint").textContent = `${key.keys[0].kid} · ${key.keys[0].x.slice(0, 12)}…`;
  const { status, out } = await api("state");
  if (status === 401) return;
  $("#login").hidden = true;
  $("#board").hidden = false;
  render(out);
}

function render(state) {
  const shiftById = Object.fromEntries(state.shifts.map((s) => [s.id, s]));
  const cols = [["Booked", "booked"], ["Attended", "attended"], ["Signed", "signed"]];
  const rota = $("#rota");
  rota.replaceChildren();
  for (const [label, status] of cols) {
    const bookings = state.bookings.filter((b) => b.status === status);
    const col = el("div", "", "col");
    const head = el("h3", `${label} `);
    head.append(el("span", String(bookings.length), "tag"));
    col.append(head);
    for (const b of bookings) {
      const card = el("div", "", "card");
      const shift = shiftById[b.shiftId];
      card.append(el("strong", b.name), el("p", shift ? `${shift.title} · ${new Date(shift.start).toLocaleString("en-GB")}` : b.shiftId),
        el("p", b.id, "mono"));
      if (status === "booked") {
        const btn = el("button", "Mark attended");
        btn.addEventListener("click", async () => { await api("mark", { bookingId: b.id, status: "attended" }); load(); });
        const noShow = el("button", "No-show");
        noShow.addEventListener("click", async () => { await api("mark", { bookingId: b.id, status: "no_show" }); load(); });
        card.append(btn, noShow);
      } else if (status === "attended") {
        const btn = el("button", "Sign record", "primary");
        btn.addEventListener("click", async () => {
          if (!confirm(`Sign ${b.name}'s record for ${shift?.title}?`)) return;
          const { out } = await api("sign", { bookingId: b.id });
          $("#board-status").textContent = out.ok ? `Record ${out.envelope.record.record_id} signed.` : out.reason;
          load();
        });
        card.append(btn);
      } else {
        card.append(el("span", "Record issued", "tag"));
      }
      col.append(card);
    }
    rota.append(col);
  }
  const coming = $("#coming-up");
  coming.replaceChildren();
  for (const s of state.shifts.filter((s) => s.status === "open" || s.status === "full")) {
    coming.append(el("p", `${new Date(s.start).toLocaleString("en-GB")} — ${s.title} · ${s.filled} of ${s.spots} filled`));
  }
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { status, out } = await api("login", { passcode: new FormData(e.target).get("passcode") });
  if (status !== 200) { e.target.querySelector("[role=status]").textContent = out.reason; return; }
  load();
});
$("#post-shift").addEventListener("click", () => { $("#shift-form").hidden = false; });
$("#shift-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  await api("shifts", {
    id: `shift-${Date.now()}`, title: d.get("title"), description: d.get("description"),
    start: new Date(d.get("start")).toISOString(), end: new Date(d.get("end")).toISOString(),
    spots: Number(d.get("spots")),
  });
  e.target.hidden = true;
  load();
});
load();
