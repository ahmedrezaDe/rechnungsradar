/** Local persistence. Everything stays in this browser; nothing is sent anywhere. */
const DB = "rechnungsradar";
const STORE = "kv";

let mem: Map<string, unknown> | null = null;
export let persistent = true;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no indexedDB"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

function fallback(): Map<string, unknown> {
  persistent = false;
  return (mem ??= new Map());
}

export async function load<T>(key: string): Promise<T | undefined> {
  if (mem) return mem.get(key) as T | undefined;
  try {
    return (await tx("readonly", (s) => s.get(key))) as T | undefined;
  } catch {
    return fallback().get(key) as T | undefined;
  }
}

export async function save(key: string, value: unknown): Promise<void> {
  if (mem) { mem.set(key, value); return; }
  try {
    await tx("readwrite", (s) => s.put(value, key));
  } catch {
    fallback().set(key, value);
  }
}

export async function wipe(): Promise<void> {
  mem = null;
  try {
    await tx("readwrite", (s) => s.clear());
  } catch {
    fallback().clear();
  }
}
