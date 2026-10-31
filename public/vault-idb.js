// Private vault storage in IndexedDB: one header record and one encrypted
// payload record. Every change is a single transaction that first checks the
// version it expects, so two tabs can't overwrite each other silently and an
// interrupted write leaves the previous version in place.

const DB = "jvn-private";
const STORE = "vault";

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function idbBackend(idb = globalThis.indexedDB) {
  let dbp = null;
  const db = () => {
    if (!idb) return Promise.reject(new Error("IndexedDB unavailable"));
    dbp ??= new Promise((resolve, reject) => {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => {
        const d = r.result;
        // Another tab deleting the database: let it.
        d.onversionchange = () => {
          d.close();
          dbp = null;
        };
        resolve(d);
      };
      r.onerror = () => {
        dbp = null;
        reject(r.error);
      };
      r.onblocked = () => reject(new Error("IndexedDB blocked"));
    });
    return dbp;
  };

  // Run fn(store) inside one transaction and resolve when it commits.
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode, { durability: "strict" });
      const s = t.objectStore(STORE);
      let out;
      Promise.resolve(fn(s, t)).then((v) => (out = v), (e) => (t.abort(), reject(e)));
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => (t.error ? reject(t.error) : resolve(out));
    });
  }

  // Compare-and-set inside one transaction, using request callbacks only so the
  // transaction can't auto-commit between the read and the write.
  const cas = (key, ok, writes) =>
    tx("readwrite", (s, t) => new Promise((resolve) => {
      const g = s.get(key);
      g.onsuccess = () => {
        if (!ok(g.result)) {
          resolve(false);
          return;
        }
        for (const [k, v] of writes) s.put(v, k);
        resolve(true);
      };
      g.onerror = () => (t.abort(), resolve(false));
    }));

  return {
    async read() {
      return tx("readonly", async (s) => {
        const [header, payload] = await Promise.all([req(s.get("header")), req(s.get("payload"))]);
        return { header: header ?? null, payload: payload ?? null };
      });
    },
    create: (h, p) => cas("header", (cur) => !cur, [["header", h], ["payload", p]]),
    casPayload: (expected, p) => cas("payload", (cur) => (cur?.seq ?? 0) === expected, [["payload", p]]),
    casHeader: (expected, h) => cas("header", (cur) => !!cur && cur.hseq === expected, [["header", h]]),
    clear: () => tx("readwrite", (s) => req(s.clear())),
  };
}
