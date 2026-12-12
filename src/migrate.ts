// Saved settings, layout, workspaces, notes and the rack layout used to live
// under "racktty.*" keys in localStorage. Move them to "vormux.*" once, the
// first time this version runs. This file must be imported before anything
// that reads those keys.

const OLD = "racktty.";
const NEW = "vormux.";

/** Rename every old key in `store`; a value already saved under the new name wins. */
export function migrateKeys(store: Storage): number {
  const old: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(OLD)) old.push(key);
  }
  for (const key of old) {
    const to = NEW + key.slice(OLD.length);
    const value = store.getItem(key);
    if (value !== null && store.getItem(to) === null) store.setItem(to, value);
    store.removeItem(key);
  }
  return old.length;
}

try {
  if (typeof localStorage !== "undefined") migrateKeys(localStorage);
} catch {
  // Storage is unavailable; the app starts with defaults.
}
