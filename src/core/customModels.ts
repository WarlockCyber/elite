// Хранение пользовательских моделей (IndexedDB) и выбор корабля игрока.
// Модели лежат отдельно от сейва игры; при старте страницы (игры, каталога,
// редактора) они подгружаются в реестр models.ts через registerCustomModel.

import {
  getCustomModels,
  hasModel,
  registerCustomModel,
  unregisterCustomModel,
  type ModelDef,
} from './models';
import { nextCustomModelId, setNextCustomModelId } from './modelImport';

const DB_NAME = 'elite3web_models_v1';
const STORE = 'models';
const FALLBACK_KEY = 'elite3web_models_fallback_v1';
const PLAYER_SHIP_KEY = 'elite3web_player_ship_v1';
const DEFAULT_PLAYER_SHIP_ID = 9; // Cobra Mk III

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined';
}

function hasLocalStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function readFallback(): ModelDef[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as ModelDef[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeFallback(list: ModelDef[]): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(list));
  } catch {
    // переполнение localStorage — молча игнорируем (модель останется в памяти)
  }
}

/** Все сохранённые пользовательские модели. */
export async function listStoredModels(): Promise<ModelDef[]> {
  if (!hasIndexedDb()) return readFallback();
  const db = await openDb();
  if (!db) return readFallback();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as ModelDef[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut(model: ModelDef): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(model);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(id: number): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/** Сохранить модель в хранилище и зарегистрировать в реестре. */
export async function saveCustomModel(model: ModelDef): Promise<void> {
  registerCustomModel(model);
  if (model.id >= 1000) setNextCustomModelId(Math.max(nextCustomModelId(), model.id + 1));
  const ok = await idbPut(model);
  if (!ok) {
    const list = readFallback().filter((m) => m.id !== model.id);
    list.push(model);
    writeFallback(list);
  }
}

/** Удалить модель из хранилища и реестра. */
export async function deleteCustomModel(id: number): Promise<void> {
  unregisterCustomModel(id);
  const ok = await idbDelete(id);
  if (!ok) {
    writeFallback(readFallback().filter((m) => m.id !== id));
  }
  if (getSelectedPlayerShipModelId() === id) {
    setSelectedPlayerShipModelId(null);
  }
}

/** Подгрузить сохранённые модели в реестр. Возвращает true, если что-то загружено. */
export async function initCustomModels(): Promise<boolean> {
  const list = await listStoredModels();
  let maxId = 0;
  for (const model of list) {
    if (!model || !Number.isInteger(model.id) || !Array.isArray(model.vertices) || !Array.isArray(model.faces)) continue;
    registerCustomModel(model);
    maxId = Math.max(maxId, model.id);
  }
  if (maxId >= 1000) setNextCustomModelId(maxId + 1);
  return getCustomModels().length > 0;
}

/** Выбранный корабль игрока (id модели) или Cobra Mk III по умолчанию. */
export function getSelectedPlayerShipModelId(): number {
  if (!hasLocalStorage()) return DEFAULT_PLAYER_SHIP_ID;
  try {
    const raw = localStorage.getItem(PLAYER_SHIP_KEY);
    const id = raw === null ? NaN : Number(raw);
    if (Number.isFinite(id) && hasModel(id)) return id;
  } catch {
    // ignore
  }
  return DEFAULT_PLAYER_SHIP_ID;
}

/** Выбрать корабль игрока (null — вернуть Cobra Mk III). */
export function setSelectedPlayerShipModelId(id: number | null): void {
  if (!hasLocalStorage()) return;
  try {
    if (id === null || !hasModel(id)) localStorage.removeItem(PLAYER_SHIP_KEY);
    else localStorage.setItem(PLAYER_SHIP_KEY, String(id));
  } catch {
    // ignore
  }
}

export { DEFAULT_PLAYER_SHIP_ID };
