// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * storage.js: the app's saved data on this device (localStorage).
 *
 * UI edge. Every key starts with "wss:v1:" (the vidanj.github.io origin is
 * shared with other apps, so nothing here may touch their keys). Values are
 * JSON. Reading never throws: unreadable values come back as null, and when
 * localStorage is unavailable (some private modes) an in-memory store stands
 * in, so the app still runs; it just forgets on reload.
 *
 * What the values mean, their schema versions and upgrades are
 * core/userdata.js's job; this module only stores them.
 *
 * Browsers may clear a site's storage when space runs low unless it is
 * marked persistent. requestPersistence asks for that (Chrome decides
 * silently, usually yes for an installed app; Firefox asks the person), so
 * main.js calls it at the first save of gear or saved items, when keeping
 * the data matters, rather than at launch.
 *
 * Entry points:
 *   createStorage(backend?) -> {get, set, remove, clearAll, persistent}
 *   loadSettings(storage) / saveSettings(storage, settings)
 *   isPersisted() / requestPersistence() -> Promise<boolean | null>   null: the browser cannot tell
 *
 * Design: DOCS/PLAN.md §4 (Storage), § Risks (the browser clears stored
 * data), DOCS/IMPLEMENTATION.md "Shared origin", M4a.
 */

import { readSettings, settingsToStore } from "../core/userdata.js";

export const PREFIX = "wss:v1:";
const APP_PREFIX = "wss:";

/**
 * @typedef {object} StorageBackend
 * @property {(key: string) => string | null} getItem
 * @property {(key: string, value: string) => void} setItem
 * @property {(key: string) => void} removeItem
 * @property {(index: number) => string | null} key
 * @property {number} length
 */

/** @returns {{backend: StorageBackend, persistent: boolean}} */
function pickBackend() {
  try {
    const probe = `${PREFIX}probe`;
    globalThis.localStorage.setItem(probe, "1");
    globalThis.localStorage.removeItem(probe);
    return { backend: globalThis.localStorage, persistent: true };
  } catch {
    const memory = new Map();
    return {
      persistent: false,
      backend: {
        getItem: (k) => (memory.has(k) ? memory.get(k) : null),
        setItem: (k, v) => void memory.set(k, String(v)),
        removeItem: (k) => void memory.delete(k),
        key: (i) => [...memory.keys()][i] ?? null,
        get length() {
          return memory.size;
        },
      },
    };
  }
}

/** @param {StorageBackend} [injected] */
export function createStorage(injected) {
  const { backend, persistent } = injected ? { backend: injected, persistent: true } : pickBackend();
  return {
    persistent,
    /** @param {string} key @returns {unknown} */
    get(key) {
      try {
        const raw = backend.getItem(PREFIX + key);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    /** @param {string} key @param {unknown} value @returns {boolean} false when it could not be saved */
    set(key, value) {
      try {
        backend.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    /** @param {string} key */
    remove(key) {
      try {
        backend.removeItem(PREFIX + key);
      } catch {
        // nothing to do: the value is already unreachable
      }
    },
    /** Deletes every key this app ever saved (all "wss:" versions), nothing else. */
    clearAll() {
      const keys = [];
      for (let i = 0; i < backend.length; i += 1) {
        const key = backend.key(i);
        if (key?.startsWith(APP_PREFIX)) keys.push(key);
      }
      for (const key of keys) backend.removeItem(key);
    },
  };
}

/** @typedef {ReturnType<typeof createStorage>} Storage */

/** @param {Storage} storage */
export function loadSettings(storage) {
  return readSettings(storage.get("settings"));
}

/**
 * @param {Storage} storage
 * @param {import('../core/userdata.js').Settings} settings
 */
export function saveSettings(storage, settings) {
  return storage.set("settings", settingsToStore(settings));
}

/** @returns {Promise<boolean | null>} whether storage is marked persistent; null when unknown */
export async function isPersisted() {
  try {
    return typeof navigator.storage?.persisted === "function" ? await navigator.storage.persisted() : null;
  } catch {
    return null;
  }
}

/** @returns {Promise<boolean | null>} whether the browser granted persistence; null when it cannot */
export async function requestPersistence() {
  try {
    return typeof navigator.storage?.persist === "function" ? await navigator.storage.persist() : null;
  } catch {
    return null;
  }
}
