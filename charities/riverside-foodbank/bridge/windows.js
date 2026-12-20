// Bridge write windows: sign-up and collect run in a window on THIS
// charity's origin. The visitor types name/phone (or booking code) here,
// never in the calling site's chat. Booking codes and signed envelopes go
// back as sly_data, which no model sees (DECISIONS conflict 5).

async function config() {
  return (await fetch(new URL("../charity.config.json", import.meta.url))).json();
}
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
async function shell(title, introText) {
  const cfg = await config();
  document.title = title;
  for (const href of ["../styles.css", "../skin.css"]) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(href, import.meta.url).href;
    document.head.append(link);
  }
  document.body.replaceChildren();
  const main = el("main");
  main.style.maxWidth = "620px";
  main.append(
    el("p", cfg.sample ? "Sample charity" : "Volunteer desk", "eyebrow"),
    el("h1", title),
    el("p", introText),
  );
  document.body.append(main);
  return { cfg, main };
}
function callerHost(context) {
  try { return new URL(context?.callerOrigin).host; } catch { return "another site"; }
}

export class SignUpWindow {
  static async definition() {
    const cfg = await config();
    return {
      name: "sign_up",
      description: "Sign the visitor up for one shift at this charity. A window opens on this charity's site, where the visitor checks the shift and types their own name and phone, so never ask for them. Returns only whether they are booked and the shift summary; the booking code goes back privately and no agent sees it. Call list_open_shifts first for the shift id.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: [cfg.volunteerOrigin, cfg.devVolunteerOrigin].filter(Boolean),
      confirmsInWindow: true,
      slyData: { writes: ["booking_code"] },
      inputSchema: {
        type: "object", additionalProperties: false, required: ["shiftId"],
        properties: {
          shiftId: { type: "string", maxLength: 120, description: "Shift id from list_open_shifts." },
        },
      },
      execute: SignUpWindow.run,
    };
  }
  static async run(args, context) {
    // Read-only check first: shift open with places left (spec §5.3).
    const list = await (await fetch(new URL("../api/shifts", import.meta.url))).json().catch(() => null);
    const shift = list?.shifts?.find((s) => s.id === args.shiftId);
    if (!shift) return { ok: false, reason: "That shift is not open on this desk." };
    if (shift.placesLeft < 1) return { ok: false, reason: "That shift is full." };
    return new Promise((resolve) => SignUpWindow.show(shift, context, resolve));
  }
  static async show(shift, context, resolve) {
    const cfg = await config();
    const { main } = await shell(
      `Sign up with ${cfg.name}`,
      `The assistant on ${callerHost(context)} asked us to sign you up. Type your details here, not in the chat. Its assistant gets only the shift summary; your booking code is shown to you privately.`,
    );
    const panel = el("section", "", "panel");
    panel.append(
      el("h2", shift.title),
      el("p", `${new Date(shift.start).toLocaleString("en-GB")} · ${shift.address} · ${shift.placesLeft} places left`),
    );
    const form = el("form");
    form.innerHTML = `
      <label>Your name <input name="name" required maxlength="80" autocomplete="name"></label>
      <label>Mobile phone <input name="phone" required maxlength="24" autocomplete="tel"></label>
      <p><button class="primary" type="submit">Send my sign-up</button>
      <button type="button" data-cancel>Cancel</button></p>
      <p role="status"></p>`;
    panel.append(form);
    main.append(panel);
    const requestId = crypto.randomUUID();
    let done = false;
    form.querySelector("[data-cancel]").addEventListener("click", () => {
      if (done) return;
      done = true;
      resolve({ ok: false, reason: "The visitor cancelled in the charity window. Nothing was booked." });
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (done) return;
      const data = new FormData(form);
      const status = form.querySelector("[role=status]");
      let out;
      try {
        const res = await fetch(new URL("../api/sign-up", import.meta.url), {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ shiftId: shift.id, name: data.get("name"), phone: data.get("phone"), requestId }),
        });
        out = await res.json();
      } catch {
        status.textContent = "Outcome unknown — check with the charity before trying again.";
        return; // never auto-retry an unknown write
      }
      if (!out.ok) { status.textContent = out.reason; return; }
      done = true;
      panel.replaceChildren(
        el("h2", "You're on the rota"),
        el("p", `Booking code ${out.bookingId}. Keep it to collect your signed hours record. This window closes now.`),
      );
      resolve({
        ok: true,
        status: "booked",
        shiftTitle: out.shiftTitle,
        start: out.start,
        where: out.where,
        note: "Booked. The visitor typed their details in this charity's window. Their chat shows the booking code privately; never ask for it.",
        sly_data: { booking_code: out.bookingId },
      });
    });
  }
}

export class CollectWindow {
  static async definition() {
    const cfg = await config();
    return {
      name: "collect_records",
      description: "Collect the visitor's signed hours records from this charity. A window opens on this charity's site, where the visitor types their booking code and phone digits, so never ask for them. Returns only how many records were collected; the signed records go back privately and no agent sees them.",
      effect: "write",
      availability: "bridge",
      callerOrigins: [cfg.volunteerOrigin, cfg.devVolunteerOrigin].filter(Boolean),
      confirmsInWindow: true,
      slyData: { writes: ["signed_records"] },
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: CollectWindow.run,
    };
  }
  static run(_args, context) {
    return new Promise((resolve) => CollectWindow.show(context, resolve));
  }
  static async show(context, resolve) {
    const cfg = await config();
    const { main } = await shell(
      `Collect your hours from ${cfg.name}`,
      `The assistant on ${callerHost(context)} asked us for your signed records. Type your booking code here, not in the chat. The records go back privately; no agent sees them.`,
    );
    const panel = el("section", "", "panel");
    const form = el("form");
    form.innerHTML = `
      <label>Booking code <input name="bookingCode" required class="mono"></label>
      <label>Last 4 digits of your phone <input name="phoneLast4" required maxlength="4" inputmode="numeric"></label>
      <p><button class="primary" type="submit">Collect my signed record</button>
      <button type="button" data-cancel>Cancel</button></p>
      <p role="status"></p>`;
    panel.append(form);
    main.append(panel);
    let done = false;
    form.querySelector("[data-cancel]").addEventListener("click", () => {
      if (done) return;
      done = true;
      resolve({ ok: false, reason: "The visitor cancelled in the charity window." });
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (done) return;
      const data = new FormData(form);
      const status = form.querySelector("[role=status]");
      let out;
      try {
        const res = await fetch(new URL("../api/collect", import.meta.url), {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ bookingCode: data.get("bookingCode"), phoneLast4: data.get("phoneLast4") }),
        });
        out = await res.json();
      } catch {
        status.textContent = "Could not reach the desk. Nothing was collected.";
        return;
      }
      if (!out.ok) { status.textContent = out.reason; return; }
      done = true;
      panel.replaceChildren(el("h2", out.records.length ? "Record collected" : "No signed record yet"),
        el("p", out.records.length ? "Your signed record goes back to your Hours passport. This window closes now." : "The charity signs your record after your shift."));
      resolve({
        ok: true,
        recordsCollected: out.records.length,
        note: "Signed records returned privately to the visitor's passport; no agent sees them.",
        sly_data: { signed_records: out.records },
      });
    });
  }
}
