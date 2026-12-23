/** Saves plain data in the browser, in IndexedDB. */
const NAME = 'creature-racing-lab';
const STORES = ['creatures', 'training', 'meta'] as const;
export type StoreName = (typeof STORES)[number];

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      for (const store of STORES) request.result.createObjectStore(store);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(store, mode);
    const request = work(transaction.objectStore(store));
    // Wait for the whole transaction, so "saved" really means saved.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = transaction.onerror = () => reject(transaction.error);
  });
}

/** Used when the browser refuses to save, as some do in private windows. It lasts until the page closes. */
const memory = new Map(STORES.map((store) => [store, new Map<string, unknown>()]));

/** Whether creatures are still there after the page closes. */
export const canSave = (): Promise<boolean> => open().then(() => true, () => false);

export const db = {
  get: async <T>(store: StoreName, key: string) => (await canSave())
    ? run<T | undefined>(store, 'readonly', (s) => s.get(key))
    : structuredClone(memory.get(store)!.get(key)) as T | undefined,
  all: async <T>(store: StoreName) => (await canSave())
    ? run<T[]>(store, 'readonly', (s) => s.getAll())
    : structuredClone([...memory.get(store)!.values()]) as T[],
  put: async (store: StoreName, key: string, value: unknown) => {
    if (await canSave()) await run(store, 'readwrite', (s) => s.put(value, key));
    else memory.get(store)!.set(key, structuredClone(value));
  },
  remove: async (store: StoreName, key: string) => {
    if (await canSave()) await run(store, 'readwrite', (s) => s.delete(key));
    else memory.get(store)!.delete(key);
  },
};
