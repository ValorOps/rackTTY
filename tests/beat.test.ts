// Run with: npm test   (Node's built-in test runner; Node strips the types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { beat, looksLikeSecretPrompt, QUIET_MS, STUCK_MS, type BeatInputs } from "../src/beat.ts";

const T = 100_000;
function at(over: Partial<BeatInputs>): BeatInputs {
  return {
    alive: true,
    integrated: true,
    phase: "running",
    inputMode: "line",
    altScreen: false,
    remote: false,
    interactive: false,
    secretPrompt: false,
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

test("over SSH with integration, ssh's raw mode doesn't hide a stuck command", () => {
  const remote = { remote: true, inputMode: "raw" as const };
  assert.equal(beat(at({ ...remote, now: T + STUCK_MS })), "stuck");
  assert.equal(beat(at({ ...remote, phase: "prompt", now: T + STUCK_MS })), "idle");
  // Full-screen and interactive programs stay output-only.
  assert.equal(beat(at({ ...remote, altScreen: true, now: T + STUCK_MS })), "passive");
  assert.equal(beat(at({ ...remote, interactive: true, now: T + STUCK_MS })), "passive");
});

test("a remote password prompt is waiting, not stuck", () => {
  assert.equal(beat(at({ remote: true, inputMode: "raw", secretPrompt: true, now: T + STUCK_MS })), "waiting");
  // Only while a command runs: a prompt line that ends in "password:" isn't one.
  assert.equal(beat(at({ phase: "prompt", secretPrompt: true })), "idle");
});

test("recognizes secret prompts", () => {
  for (const p of ["Password: ", "[sudo] password for dillan: ", "Enter passphrase for key '/root/.ssh/id_ed25519': ", "Enter PIN: "]) {
    assert.equal(looksLikeSecretPrompt(p), true, p);
  }
  for (const p of ["$ ", "Changing password succeeded.", "root@pve:~# echo password: done", "Spinning: 50%"]) {
    assert.equal(looksLikeSecretPrompt(p), false, p);
  }
});
