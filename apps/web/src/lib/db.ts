/**
 * Общая база приложения в браузере.
 *
 * Версия одна на всё: если разные модули открывают базу с разными
 * версиями, IndexedDB отдаёт VersionError и данные молча перестают
 * сохраняться. Поэтому схема и версия живут здесь.
 */

export const DB_NAME = 'panel';
export const DB_VERSION = 5;
export const STORE_PROJECTS = 'projects';
export const STORE_KNOWLEDGE = 'knowledge';
/** Код живых страниц из чата (проекты агента): id → html. */
export const STORE_LIVE = 'live';
/** Чаты областей (проект, черновик, облачный проект): scope → { chats, activeId }. */
export const STORE_CHATS = 'chats';
/** Файлы хранилища: экспортные данные и загрузки — id → StoredFile. */
export const STORE_FILES = 'files';

export function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) db.createObjectStore(STORE_PROJECTS);
      if (!db.objectStoreNames.contains(STORE_KNOWLEDGE)) db.createObjectStore(STORE_KNOWLEDGE);
      if (!db.objectStoreNames.contains(STORE_LIVE)) db.createObjectStore(STORE_LIVE);
      if (!db.objectStoreNames.contains(STORE_CHATS)) db.createObjectStore(STORE_CHATS);
      if (!db.objectStoreNames.contains(STORE_FILES)) db.createObjectStore(STORE_FILES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('База занята другой вкладкой'));
  });
}

/** Читает значение по ключу из хранилища. */
export function dbGet<T>(store: string, key: string): Promise<T | undefined> {
  return openLocalDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

/** Пишет значение по ключу в хранилище. */
export function dbPut(store: string, key: string, value: unknown): Promise<void> {
  return openLocalDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

/** Ключи хранилища — нужны, чтобы найти проекты, потерявшиеся в списке. */
export function dbKeys(store: string): Promise<string[]> {
  return openLocalDb().then(
    (db) =>
      new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAllKeys();
        req.onsuccess = () => resolve(req.result.map((k) => String(k)));
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

/** Все значения хранилища (для списков: файлы, проекты). */
export function dbGetAll<T>(store: string): Promise<T[]> {
  return openLocalDb().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve((req.result as T[]) ?? []);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
      })
  );
}

/** Удаляет значение по ключу из хранилища. */
export function dbDel(store: string, key: string): Promise<void> {
  return openLocalDb().then(
    (d) =>
      new Promise<void>((resolve, reject) => {
        const tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => { d.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      })
  );
}
