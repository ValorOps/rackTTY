import assert from "node:assert/strict";
import { test } from "node:test";
import { migrateKeys } from "../src/migrate.ts";

function store(init: Record<string, string>): Storage {
  const map = new Map(Object.entries(init));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as Storage;
}

const dump = (s: Storage) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => [s.key(i)!, s.getItem(s.key(i)!)]));

test("old racktty keys move to vormux keys", () => {
  const s = store({ "racktty.settings": "{\"fontSize\":15}", "racktty.notes": "{\"h1\":\"x\"}", "racktty.rack": "{}", other: "kept" });
  assert.equal(migrateKeys(s), 3);
  assert.deepEqual(dump(s), { other: "kept", "vormux.settings": "{\"fontSize\":15}", "vormux.notes": "{\"h1\":\"x\"}", "vormux.rack": "{}" });
  // Running again changes nothing.
  assert.equal(migrateKeys(s), 0);
});

test("a value already saved under the new name wins", () => {
  const s = store({ "racktty.settings": "old", "vormux.settings": "new" });
  migrateKeys(s);
  assert.deepEqual(dump(s), { "vormux.settings": "new" });
});
