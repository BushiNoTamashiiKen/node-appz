import assert from "node:assert/strict";
import test from "node:test";
import {
  assertVideoHost,
  cleanSettings,
  currentWeekKey,
  isDue,
  isoWeekKey,
  parseScript,
  reelCaption,
  safeError,
} from "../src/lib/pure.ts";

test("iso week of known dates", () => {
  assert.equal(isoWeekKey(2020, 1, 1), "2020-W01");
  assert.equal(isoWeekKey(2020, 12, 31), "2020-W53");
});

test("Sunday 18:00 in Berlin is the weekly slot", () => {
  const schedule = { weekday: 0, hour: 18, timezone: "Europe/Berlin" };
  assert.equal(isDue(new Date("2026-12-13T16:30:00Z"), schedule), false);
  assert.equal(isDue(new Date("2026-12-13T17:05:00Z"), schedule), true);
  assert.equal(isDue(new Date("2026-12-14T17:05:00Z"), schedule), false);
  assert.equal(currentWeekKey(new Date("2026-12-13T17:05:00Z"), "Europe/Berlin"), "2026-W50");
});

test("caption keeps the title and the send line", () => {
  assert.equal(reelCaption("I said be normal", "tag whoever this is about."), "I said be normal\n\ntag whoever this is about.");
  assert.equal(reelCaption("same", "same"), "same");
});

test("script parser reads fenced json", () => {
  const script = parseScript('```json\n{"prompt":"A cardboard city grows across a conference table.","line":"he tried","caption":"tag them."}\n```');
  assert.equal(script.line, "he tried");
  assert.match(script.prompt, /cardboard/);
});

test("video hosts stay on x.ai", () => {
  assert.equal(assertVideoHost("https://vidgen.x.ai/clip.mp4").hostname, "vidgen.x.ai");
  assert.throws(() => assertVideoHost("https://example.com/clip.mp4"));
  assert.throws(() => assertVideoHost("http://vidgen.x.ai/clip.mp4"));
});

test("settings stay inside the schedule", () => {
  const clean = cleanSettings({ lane: "nope", weekday: 9, hour: 18, timezone: "Europe/Berlin", enabled: true });
  assert.equal(clean.lane, "grok");
  assert.equal(clean.weekday, 0);
  assert.equal(clean.hour, 18);
});

test("errors do not keep a bearer token", () => {
  assert.equal(safeError(new Error("nope Bearer abcdefghij")), "nope Bearer [redacted]");
});
