// Remembers the (non-extractable) data key on this device when "stay signed in"
// is on. A non-extractable CryptoKey stored in IndexedDB can be used to decrypt,
// but no script can read the key's bytes out of it.

const DB = 'koth';
const STORE = 'keys';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    }).finally(() => db.close());
  } catch {
    return undefined; // private browsing etc.: just don't remember
  }
}

export const keystore = {
  get: (userId: string) => run<CryptoKey>('readonly', (s) => s.get(userId)),
  put: (userId: string, key: CryptoKey) => run('readwrite', (s) => s.put(key, userId)),
  clear: () => run('readwrite', (s) => s.clear()),
};
