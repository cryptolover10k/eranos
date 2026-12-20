// Storage adapter for one charity desk.
//
// The whole desk state is one small JSON document:
//   { shifts, bookings, records, revokedKeys, collectAttempts, meta }
// Every adapter implements:
//   async read()            -> state | null
//   async transact(fn)      -> fn(state|null) returns {state, result};
//                              the new state is persisted atomically and
//                              result is returned. fn must be pure-ish: it
//                              may run more than once on contention (KV /
//                              Blobs adapters), so no side effects inside.
// Local file + memory adapters serialise with a mutex, which makes sign-up
// idempotency and spot counts atomic in dev and tests.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class MemoryStore {
  #state = null;
  #queue = Promise.resolve();
  async read() {
    return this.#state ? structuredClone(this.#state) : null;
  }
  transact(fn) {
    const run = async () => {
      const { state, result } = await fn(this.#state ? structuredClone(this.#state) : null);
      this.#state = structuredClone(state);
      return result;
    };
    const p = this.#queue.then(run, run);
    this.#queue = p.catch(() => {});
    return p;
  }
}

export class FileStore {
  #queue = Promise.resolve();
  constructor(path) {
    this.path = path;
  }
  async read() {
    try {
      return JSON.parse(await readFile(this.path, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  }
  transact(fn) {
    const run = async () => {
      const current = await this.read();
      const { state, result } = await fn(current);
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(state, null, 2));
      await rename(tmp, this.path);
      return result;
    };
    const p = this.#queue.then(run, run);
    this.#queue = p.catch(() => {});
    return p;
  }
}

// Pick an adapter from the environment. Order: explicit ERANOS_STORE,
// then Vercel KV, then Netlify Blobs, then a local file (dev only).
export async function storeFromEnv(env = process.env, config = {}) {
  const kind = env.ERANOS_STORE || (env.KV_REST_API_URL ? "vercel-kv" : env.NETLIFY ? "netlify-blobs" : "file");
  if (kind === "vercel-kv") {
    const { VercelKvStore } = await import("./store-vercel-kv.mjs");
    return new VercelKvStore({
      url: env.KV_REST_API_URL,
      token: env.KV_REST_API_TOKEN,
      key: env.ERANOS_STORE_KEY || `eranos-desk:${config.slug || "charity"}`,
    });
  }
  if (kind === "netlify-blobs") {
    const { NetlifyBlobsStore } = await import("./store-netlify-blobs.mjs");
    return new NetlifyBlobsStore({ name: env.ERANOS_BLOBS_STORE || "eranos-desk", key: "state.json" });
  }
  if (kind === "memory") return new MemoryStore();
  return new FileStore(env.ERANOS_STORE_FILE || new URL("../.local-state.json", import.meta.url).pathname);
}
