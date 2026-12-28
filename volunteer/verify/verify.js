// Standalone public verifier (spec §3.3, §9.3E). No sidebar, no assistant,
// no account. Record arrives in the URL fragment or by paste/file import.
import { charityByOrigin } from "../lib/charities.mjs";
import { envelopeFromFragment, parseEnvelopes, verifyRecord } from "../lib/verify.mjs";
import { SAMPLE_ENVELOPE } from "../lib/sample-record.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function reveal(box) {
  // On a phone the result box sits below the fold; without this a tap
  // looks like nothing happened.
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  box.focus({ preventScroll: true });
}

async function show(envelopes) {
  const box = document.querySelector("#verify-result");
  box.tabIndex = -1;
  box.innerHTML = `<div class="result-box cant_check"><p>Checking…</p></div>`;
  reveal(box);
  const parts = [];
  for (const env of envelopes) {
    let v;
    try {
      v = await verifyRecord(env, (url, opts) => {
      // On loopback, sample charities serve their key from the dev origin.
      const charity = charityByOrigin(env.record.charity_origin);
      const local = ["localhost", "127.0.0.1", "::1"].includes(location.hostname);
        return fetch(charity && local
          ? `${charity.devOrigin}/.well-known/eranos-signing-key.json` : url, opts);
      });
    } catch {
      v = { status: "cant_check",
        reason: "Something went wrong while checking, so this record can't be checked right now. Try again." };
    }
    const r = env.record || {};
    parts.push(`<div class="result-box ${v.status}">
      <h3>${v.headline ? esc(v.headline)
        : v.status === "cant_check" ? "Can't check"
        : v.status === "unknown_key" ? "✕ Not genuine (unknown key)" : "✕ Not genuine"}</h3>
      <p>${esc(v.reason)}</p>
      <p>${esc(r.volunteer_name)} · ${esc(r.shift_title)} · ${r.hours} hours · ${esc(r.date)}</p>
      <p class="mono">key from ${esc(r.charity_origin)}${v.fingerprint ? ` · fingerprint ${esc(v.fingerprint)}` : ""} · record ${esc(r.record_id)}</p>
    </div>`);
  }
  box.innerHTML = parts.join("") ||
    `<div class="result-box cant_check"><p>No signed records found in that text.</p></div>`;
  reveal(box);
}

function showError(html) {
  const box = document.querySelector("#verify-result");
  box.tabIndex = -1;
  box.innerHTML = html;
  reveal(box);
}

document.querySelector("#check-record").addEventListener("click", () => {
  try { show(parseEnvelopes(document.querySelector("#paste-record").value)); }
  catch { showError(`<div class="result-box not_genuine"><p>That is not JSON, so it is not a signed record.</p></div>`); }
});
document.querySelector("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try { show(parseEnvelopes(await file.text())); }
  catch { showError(`<div class="result-box not_genuine"><p>That file is not a passport export.</p></div>`); }
});

const fromFragment = envelopeFromFragment(location.hash);
if (fromFragment) {
  document.querySelector("#paste-record").value = JSON.stringify(fromFragment, null, 2);
  show([fromFragment]);
}

document.querySelector("#try-sample").addEventListener("click", () => {
  document.querySelector("#paste-record").value = JSON.stringify(SAMPLE_ENVELOPE, null, 2);
  show([structuredClone(SAMPLE_ENVELOPE)]);
});
document.querySelector("#try-sample-tampered").addEventListener("click", () => {
  const tampered = structuredClone(SAMPLE_ENVELOPE);
  tampered.record.hours += 1;
  document.querySelector("#paste-record").value = JSON.stringify(tampered, null, 2);
  show([tampered]);
});
