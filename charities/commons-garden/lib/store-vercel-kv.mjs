// Vercel KV / Upstash Redis adapter (REST API, no SDK dependency).
// Code-complete but NOT tested against a live KV store (phase 2, local only).
// Atomicity: the state document carries a version; transact() does a
// compare-and-set with a Lua script and retries on contention, so two
// simultaneous sign-ups cannot both take the last spot.
const CAS = `
local cur = redis.call('GET', KEYS[1])
local curVer = 0
if cur then curVer = tonumber(cjson.decode(cur).version or 0) end
if curVer ~= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;

export class VercelKvStore {
  constructor({ url, token, key }) {
    if (!url || !token) throw new Error("KV_REST_API_URL and KV_REST_API_TOKEN are required");
    this.url = url.replace(/\/$/, "");
    this.token = token;
    this.key = key;
  }
  async #cmd(...args) {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`KV request failed: ${res.status}`);
    return (await res.json()).result;
  }
  async read() {
    const raw = await this.#cmd("GET", this.key);
    return raw ? JSON.parse(raw).state : null;
  }
  async transact(fn) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const raw = await this.#cmd("GET", this.key);
      const doc = raw ? JSON.parse(raw) : { version: 0, state: null };
      const { state, result } = await fn(doc.state ? structuredClone(doc.state) : null);
      const next = JSON.stringify({ version: doc.version + 1, state });
      const ok = await this.#cmd("EVAL", CAS, 1, this.key, String(doc.version), next);
      if (ok === 1) return result;
    }
    throw new Error("KV contention: could not commit desk state after 25 attempts");
  }
}
