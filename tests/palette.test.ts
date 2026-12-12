import { test } from "node:test";
import assert from "node:assert/strict";
import { type Command, filterCommands, fuzzyScore } from "../src/palette.ts";

const cmd = (group: string, title: string, detail = ""): Command => ({ group, title, detail, run: () => {} });

test("letters must be close together", () => {
  assert.ok(fuzzyScore("db1", "db-01") > 0);
  assert.ok(fuzzyScore("splt", "split below") > 0);
  // s-p-l-i-t are all in here, but scattered.
  assert.equal(fuzzyScore("split", "theme rosé pine dawn light"), -1);
  assert.equal(fuzzyScore("xyz", "db-01"), -1);
});

test("every word of the query must match", () => {
  assert.ok(fuzzyScore("rose dawn", "Rosé Pine Dawn") > 0);
  assert.equal(fuzzyScore("rose nord", "rose pine dawn"), -1);
});

test("title matches come before detail matches, exact starts first", () => {
  const list = [cmd("Host", "web-01", "root@192.0.2.30"), cmd("Theme", "Nord", "dark"), cmd("Host", "nas", "198.51.100.40 · rack north")];
  assert.deepEqual(filterCommands(list, "nor").map((c) => c.title), ["Nord", "nas"]);
  assert.deepEqual(filterCommands(list, "192").map((c) => c.title), ["web-01"]);
  assert.equal(filterCommands(list, "").length, 3);
});
