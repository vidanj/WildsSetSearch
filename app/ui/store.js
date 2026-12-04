// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * store.js: a tiny shared state with change notifications.
 *
 * UI edge. Holds what several screens share for the whole session: the
 * search form and the current search's progress and results. Screens are
 * rebuilt on every navigation, so they subscribe with bindToStore, which
 * drops the subscription as soon as the screen's element leaves the page.
 *
 * Entry points:
 *   createStore(initial) -> {get(), update(changes), subscribe(listener)}
 *   bindToStore(element, store, render)
 *
 * Design: DOCS/IMPLEMENTATION.md M3b.
 */

/**
 * @template {object} S
 * @param {S} initial
 */
export function createStore(initial) {
  let state = initial;
  /** @type {Set<(state: S) => void>} */
  const listeners = new Set();
  return {
    get: () => state,
    /** @param {Partial<S>} changes */
    update(changes) {
      state = { ...state, ...changes };
      for (const listener of [...listeners]) listener(state);
    },
    /** @param {(state: S) => void} listener @returns {() => void} */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Calls render(state) on every change while `element` is on the page.
 * @template {object} S
 * @param {Element} element
 * @param {ReturnType<typeof createStore<S>>} store
 * @param {(state: S) => void} render
 */
export function bindToStore(element, store, render) {
  const unsubscribe = store.subscribe((state) => {
    if (!element.isConnected) {
      unsubscribe();
      return;
    }
    render(state);
  });
}
