// Run with: npm test   (Node's built-in test runner; Node strips the types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { beat, QUIET_MS, STUCK_MS, type BeatInputs } from "../src/beat.ts";

const T = 100_000;
function at(over: Partial<BeatInputs>): BeatInputs {
  return {
    alive: true,
    integrated: true,
    phase: "running",
    inputMode: "line",
    altScreen: false,
    lastOutputAt: T,
    commandStartedAt: T,
    now: T,
    ...over,
  };
}

test("no session is ended", () => {
  assert.equal(beat(at({ alive: false })), "ended");
});

test("at the prompt is idle, even while typing echoes", () => {
  assert.equal(beat(at({ phase: "prompt", inputMode: "raw" })), "idle");
});

test("a running command escalates with silence", () => {
  assert.equal(beat(at({ now: T + 200 })), "active");
  assert.equal(beat(at({ now: T + 2000 })), "busy");
  assert.equal(beat(at({ now: T + QUIET_MS })), "quiet");
  assert.equal(beat(at({ now: T + STUCK_MS })), "stuck");
});

test("new output resets the silence", () => {
  assert.equal(beat(at({ lastOutputAt: T + STUCK_MS, now: T + STUCK_MS + 2000 })), "busy");
});

test("a password prompt is waiting, with or without markers", () => {
  assert.equal(beat(at({ inputMode: "password", now: T + STUCK_MS })), "waiting");
  assert.equal(beat(at({ integrated: false, phase: "unknown", inputMode: "password" })), "waiting");
});

test("raw mode and full-screen programs never go amber or red", () => {
  assert.equal(beat(at({ inputMode: "raw", now: T + STUCK_MS })), "passive");
  assert.equal(beat(at({ altScreen: true, now: T + STUCK_MS })), "passive");
  assert.equal(beat(at({ inputMode: "raw", now: T + 100 })), "active");
});

test("without shell markers it is output-only", () => {
  const ssh = { integrated: false, phase: "unknown" as const, inputMode: "raw" as const };
  assert.equal(beat(at({ ...ssh, now: T + 100 })), "active");
  assert.equal(beat(at({ ...ssh, now: T + STUCK_MS })), "passive");
});
