import { projectError } from './projectCheck';
/** 優先使用 IndexedDB，寫入失敗時以 localStorage 備援。 */
const DB_NAME = 'webtrafficcad';
const STORE = 'autosave';
const KEY = 'current';
const LS_KEY = 'webtrafficcad.autosave';

export interface AutosaveRecord {
  savedAt: string;
  project: any;
  omittedBackground?: boolean;
}
export type SaveResult = 'saved' | 'partial' | 'failed';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeDb(record: AutosaveRecord | null) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      if (record) store.put(record, KEY);
      else store.delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveAutosave(project: any): Promise<SaveResult> {
  const record: AutosaveRecord = { savedAt: new Date().toISOString(), project };
  try {
    await writeDb(record);
    return 'saved';
  } catch {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(record));
      return 'saved';
    } catch {
      if (!project.bgImage) return 'failed';
      try {
        const slim = { ...record, omittedBackground: true, project: { ...project, bgImage: null } };
        localStorage.setItem(LS_KEY, JSON.stringify(slim));
        return 'partial';
      } catch {
        return 'failed';
      }
    }
  }
}

export function latestAutosave(...records: unknown[]): AutosaveRecord | null {
  let newest: AutosaveRecord | null = null;
  for (const candidate of records) {
    const rec = candidate as AutosaveRecord | null;
    if (projectError(rec?.project) || typeof rec?.savedAt !== 'string' ||
        !Number.isFinite(Date.parse(rec.savedAt))) continue;
    if (!newest || Date.parse(rec.savedAt) > Date.parse(newest.savedAt)) newest = rec;
  }
  return newest;
}

export async function loadAutosave(): Promise<AutosaveRecord | null> {
  let primary: AutosaveRecord | null = null;
  try {
    const db = await openDb();
    try {
      primary = await new Promise<AutosaveRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(KEY);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB 可能被瀏覽器停用。
  }
  try {
    const raw = localStorage.getItem(LS_KEY);
    return latestAutosave(primary, raw && JSON.parse(raw));
  } catch {
    return latestAutosave(primary);
  }
}

export async function clearAutosave(): Promise<void> {
  try { await writeDb(null); } catch { /* 瀏覽器可能封鎖 IndexedDB */ }
  try { localStorage.removeItem(LS_KEY); } catch { /* 瀏覽器可能封鎖 localStorage */ }
}
