import { openDB, type IDBPDatabase } from "idb";

const DB_NAME = "one_brim_recon";
const DB_VERSION = 1;

export interface FileMeta {
  id: string;
  name: string;
  type: string; // FileType
  size: number;
  rowCount: number;
  uploadedAt: number;
}

export type ReconDB = IDBPDatabase;

let dbPromise: Promise<ReconDB> | null = null;

export function getDB(): Promise<ReconDB> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // File metadata
        if (!db.objectStoreNames.contains("file_meta")) {
          db.createObjectStore("file_meta", { keyPath: "id" });
        }

        // JEP
        if (!db.objectStoreNames.contains("jep_open")) {
          const s = db.createObjectStore("jep_open", { autoIncrement: true });
          s.createIndex("ba_ccy_bl", ["ba", "crcy", "refKey3"]);
        }
        if (!db.objectStoreNames.contains("jep_cleared")) {
          const s = db.createObjectStore("jep_cleared", { autoIncrement: true });
          s.createIndex("ba_ccy_bl", ["ba", "crcy", "refKey3"]);
        }

        // ONP
        if (!db.objectStoreNames.contains("onp_open")) {
          const s = db.createObjectStore("onp_open", { autoIncrement: true });
          s.createIndex("ba_ccy_bl", ["ba", "chargeCcy", "blSrcNo"]);
        }
        if (!db.objectStoreNames.contains("onp_closed")) {
          const s = db.createObjectStore("onp_closed", { autoIncrement: true });
          s.createIndex("ba_ccy_bl", ["ba", "chargeCcy", "blSrcNo"]);
        }

        // GL exports
        if (!db.objectStoreNames.contains("gl_onp")) {
          db.createObjectStore("gl_onp", { autoIncrement: true });
        }
        if (!db.objectStoreNames.contains("gl_jep")) {
          db.createObjectStore("gl_jep", { autoIncrement: true });
        }

        // Bank statements
        if (!db.objectStoreNames.contains("bank_stmts")) {
          db.createObjectStore("bank_stmts", { autoIncrement: true });
        }

        // BKAV
        if (!db.objectStoreNames.contains("bkav")) {
          db.createObjectStore("bkav", { autoIncrement: true });
        }

        // DFKKINVDOC_I
        if (!db.objectStoreNames.contains("dfkk_inv")) {
          db.createObjectStore("dfkk_inv", { autoIncrement: true });
        }

        // Billable Items
        if (!db.objectStoreNames.contains("billable_items")) {
          db.createObjectStore("billable_items", { autoIncrement: true });
        }

        // TW
        if (!db.objectStoreNames.contains("tw_user")) {
          db.createObjectStore("tw_user", { autoIncrement: true });
        }
        if (!db.objectStoreNames.contains("tw_sap")) {
          db.createObjectStore("tw_sap", { autoIncrement: true });
        }

        // GHQ/BRIM comparison
        if (!db.objectStoreNames.contains("ghq_brim")) {
          db.createObjectStore("ghq_brim", { autoIncrement: true });
        }

        // ZFICA Billing
        if (!db.objectStoreNames.contains("zfica_billing")) {
          db.createObjectStore("zfica_billing", { autoIncrement: true });
        }

        // Recon results cache
        if (!db.objectStoreNames.contains("recon_results")) {
          db.createObjectStore("recon_results", { keyPath: "module" });
        }

        // Config
        if (!db.objectStoreNames.contains("config")) {
          db.createObjectStore("config", { keyPath: "key" });
        }
      },
    });
  }
  return dbPromise;
}

export async function clearStore(storeName: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(storeName, "readwrite");
  await tx.store.clear();
  await tx.done;
}

export async function bulkPut(
  storeName: string,
  rows: Record<string, unknown>[],
  chunkSize = 2000
): Promise<number> {
  const db = await getDB();
  let written = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const tx = db.transaction(storeName, "readwrite");
    for (const row of chunk) {
      tx.store.add(row);
    }
    await tx.done;
    written += chunk.length;
  }

  return written;
}

export async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await getDB();
  return db.getAll(storeName) as Promise<T[]>;
}

export async function getFileMeta(): Promise<FileMeta[]> {
  const db = await getDB();
  return db.getAll("file_meta");
}

export async function putFileMeta(meta: FileMeta): Promise<void> {
  const db = await getDB();
  await db.put("file_meta", meta);
}

export async function deleteFileMeta(id: string): Promise<void> {
  const db = await getDB();
  await db.delete("file_meta", id);
}
