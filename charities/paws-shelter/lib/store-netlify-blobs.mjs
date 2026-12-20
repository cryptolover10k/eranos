// Netlify Blobs adapter (desk-template's 20-minute path for real charities).
// Code-complete but NOT tested against live Netlify Blobs (phase 2, local
// only). Uses conditional writes (onlyIfMatch etag / onlyIfNew) and retries
// on contention, mirroring the KV adapter's compare-and-set.
export class NetlifyBlobsStore {
  constructor({ name = "eranos-desk", key = "state.json" } = {}) {
    this.name = name;
    this.key = key;
    this.storePromise = null;
  }
  async #store() {
    if (!this.storePromise) {
      this.storePromise = import("@netlify/blobs").then(({ getStore }) => getStore(this.name));
    }
    return this.storePromise;
  }
  async read() {
    const store = await this.#store();
    const raw = await store.get(this.key, { type: "text" });
    return raw ? JSON.parse(raw).state : null;
  }
  async transact(fn) {
    const store = await this.#store();
    for (let attempt = 0; attempt < 25; attempt++) {
      const meta = await store.getMetadata(this.key).catch(() => null);
      const raw = meta ? await store.get(this.key, { type: "text" }) : null;
      const doc = raw ? JSON.parse(raw) : { version: 0, state: null };
      const { state, result } = await fn(doc.state ? structuredClone(doc.state) : null);
      const next = JSON.stringify({ version: doc.version + 1, state });
      const opts = meta?.etag ? { onlyIfMatch: meta.etag } : { onlyIfNew: true };
      const written = await store.set(this.key, next, opts);
      if (written?.modified !== false) return result;
    }
    throw new Error("Blobs contention: could not commit desk state after 25 attempts");
  }
}
