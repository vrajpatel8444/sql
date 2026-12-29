import { EditorTab, HistoryItem, SavedScript, StoredProcMeta } from '../types/sql';

const DB_NAME = 'ssms22_browser_store';
const DB_VERSION = 1;

interface PersistedWorkspace {
  tabs: Omit<EditorTab, 'lastResult'>[];
  activeTabId: string;
  activeDatabase: string;
}

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('databases')) {
        db.createObjectStore('databases');
      }
      if (!db.objectStoreNames.contains('procs')) {
        db.createObjectStore('procs');
      }
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

async function idbSet<T>(store: string, key: string, value: T): Promise<void> {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

async function idbDelete(store: string, key: string): Promise<void> {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = tx.objectStore(store).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore
  }
}

async function idbKeys(store: string): Promise<string[]> {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAllKeys();
      req.onsuccess = () => resolve((req.result as string[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveDatabaseBinary(name: string, bytes: Uint8Array): Promise<void> {
  await idbSet('databases', name, bytes);
}

export async function loadDatabaseBinary(name: string): Promise<Uint8Array | undefined> {
  return idbGet<Uint8Array>('databases', name);
}

export async function deleteDatabaseBinary(name: string): Promise<void> {
  await idbDelete('databases', name);
  await idbDelete('procs', name);
}

export async function listSavedDatabaseNames(): Promise<string[]> {
  return idbKeys('databases');
}

export async function saveDatabaseProcs(name: string, procs: StoredProcMeta[]): Promise<void> {
  await idbSet('procs', name, procs);
}

export async function loadDatabaseProcs(name: string): Promise<StoredProcMeta[]> {
  return (await idbGet<StoredProcMeta[]>('procs', name)) || [];
}

export async function saveWorkspace(ws: PersistedWorkspace): Promise<void> {
  await idbSet('state', 'workspace', ws);
}

export async function loadWorkspace(): Promise<PersistedWorkspace | undefined> {
  return idbGet<PersistedWorkspace>('state', 'workspace');
}

export async function saveSavedScripts(scripts: SavedScript[]): Promise<void> {
  await idbSet('state', 'savedScripts', scripts);
}

export async function loadSavedScripts(): Promise<SavedScript[]> {
  return (await idbGet<SavedScript[]>('state', 'savedScripts')) || [];
}

export async function saveQueryHistory(history: HistoryItem[]): Promise<void> {
  await idbSet('state', 'queryHistory', history.slice(0, 100));
}

export async function loadQueryHistory(): Promise<HistoryItem[]> {
  return (await idbGet<HistoryItem[]>('state', 'queryHistory')) || [];
}

export async function clearAllPersistedData(): Promise<void> {
  try {
    const db = await openIDB();
    for (const storeName of ['databases', 'procs', 'state']) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Ignore
  }
}
