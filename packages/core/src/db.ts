import type { AppData, Base, Folder, Note } from "./types.js";

export type Collection = "bases" | "folders" | "notes" | "attachments";
export interface StorageAdapter {
  loadAll(): Promise<AppData>;
  getAllItems<T>(store: Collection): Promise<T[]>;
  putItem<T extends { id: string }>(store: Collection, value: T): Promise<void>;
  bulkPut<T extends { id: string }>(store: Collection, values: T[]): Promise<void>;
  deleteItem(store: Collection, id: string): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta<T>(key: string, value: T): Promise<void>;
  isMemoryMode?(): boolean;
  close?(): void;
}

export function createMemoryStorage(): StorageAdapter {
  return createIndexedDBStorage("", true);
}

export function createIndexedDBStorage(name = "mozhi-db", inMemory = false): StorageAdapter {
  const DB_VERSION = 2;
  const STORES = ["bases", "folders", "notes", "meta", "attachments"] as const;
  type StoreName = (typeof STORES)[number];

  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const memory: Record<StoreName, Map<string, unknown>> = {
    bases: new Map(),
    folders: new Map(),
    notes: new Map(),
    meta: new Map(),
    attachments: new Map(),
  };
  let useMemory = false;

  function openDB(): Promise<IDBDatabase | null> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (inMemory || typeof indexedDB === "undefined") {
        useMemory = true;
        resolve(null);
        return;
      }
      let settled = false;
      const finish = (db: IDBDatabase | null) => {
        if (settled) return;
        settled = true;
        if (!db) useMemory = true;
        resolve(db);
      };
      try {
        const req = indexedDB.open(name, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of STORES) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: name === "meta" ? "key" : "id" });
            }
          }
        };
        req.onsuccess = () => {
          if (settled) req.result.close();
          else finish(req.result);
        };
        req.onerror = () => finish(null);
        req.onblocked = () => finish(null);
        setTimeout(() => finish(null), 3000);
      } catch {
        finish(null);
      }
    });
    return dbPromise;
  }

  function tx<T>(
    store: StoreName,
    mode: IDBTransactionMode,
    run: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | undefined> {
    return openDB().then(
      (db) =>
        new Promise<T | undefined>((resolve, reject) => {
          if (!db) {
            resolve(undefined);
            return;
          }
          try {
            const t = db.transaction(store, mode);
            const req = run(t.objectStore(store));
            t.oncomplete = () => resolve(req.result);
            t.onabort = () => reject(t.error ?? new Error("写入已取消"));
            t.onerror = () => reject(t.error);
          } catch (err) {
            reject(err);
          }
        }),
    );
  }

  async function loadAll(): Promise<AppData> {
    await openDB();
    if (useMemory) {
      return {
        bases: [...memory.bases.values()] as Base[],
        folders: [...memory.folders.values()] as Folder[],
        notes: [...memory.notes.values()] as Note[],
      };
    }
    const [bases, folders, notes] = await Promise.all([
      tx<Base[]>("bases", "readonly", (s) => s.getAll() as IDBRequest<Base[]>),
      tx<Folder[]>("folders", "readonly", (s) => s.getAll() as IDBRequest<Folder[]>),
      tx<Note[]>("notes", "readonly", (s) => s.getAll() as IDBRequest<Note[]>),
    ]);
    return { bases: bases ?? [], folders: folders ?? [], notes: notes ?? [] };
  }

  async function getAllItems<T>(store: Exclude<StoreName, "meta">): Promise<T[]> {
    await openDB();
    if (useMemory) return [...memory[store].values()] as T[];
    const rows = await tx<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
    return rows ?? [];
  }

  async function putItem<T extends { id: string }>(
    store: Exclude<StoreName, "meta">,
    value: T,
  ): Promise<void> {
    await openDB();
    if (useMemory) {
      memory[store].set(value.id, value);
      return;
    }
    await tx(store, "readwrite", (s) => s.put(value));
  }

  async function bulkPut<T extends { id: string }>(
    store: Exclude<StoreName, "meta">,
    values: T[],
  ): Promise<void> {
    await openDB();
    if (useMemory) {
      for (const v of values) memory[store].set(v.id, v);
      return;
    }
    const db = await openDB();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      try {
        const t = db.transaction(store, "readwrite");
        const s = t.objectStore(store);
        for (const v of values) s.put(v);
        t.oncomplete = () => resolve();
        t.onabort = () => reject(t.error ?? new Error("写入已取消"));
        t.onerror = () => reject(t.error);
      } catch (err) {
        reject(err);
      }
    });
  }

  async function deleteItem(
    store: Exclude<StoreName, "meta">,
    id: string,
  ): Promise<void> {
    await openDB();
    if (useMemory) {
      memory[store].delete(id);
      return;
    }
    await tx(store, "readwrite", (s) => s.delete(id));
  }

  async function getMeta<T>(key: string): Promise<T | undefined> {
    await openDB();
    if (useMemory) return memory.meta.get(key) as T | undefined;
    const row = await tx<{ key: string; value: T } | undefined>(
      "meta",
      "readonly",
      (s) => s.get(key) as IDBRequest<{ key: string; value: T } | undefined>,
    );
    return row?.value;
  }

  async function setMeta<T>(key: string, value: T): Promise<void> {
    await openDB();
    if (useMemory) {
      memory.meta.set(key, { key, value });
      return;
    }
    await tx("meta", "readwrite", (s) => s.put({ key, value }));
  }

  function isMemoryMode(): boolean {
    return useMemory;
  }
  return { loadAll, getAllItems, putItem, bulkPut, deleteItem, getMeta, setMeta, isMemoryMode,
    close() { void dbPromise?.then(db => db?.close()); dbPromise = null; },
  };
}

export function uid(prefix = "id"): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}