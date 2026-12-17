import assert from "node:assert/strict";
import { test } from "node:test";
import { formatVoice } from "../../render/stats";
import { dayBuckets, voiceMinutes } from "./collect";

test("dayBuckets : 7 jours consécutifs, aujourd'hui en dernier", () => {
  const now = new Date(2026, 10, 1, 15, 30).getTime();
  const b = dayBuckets(now);
  assert.equal(b.length, 7);
  assert.equal(b.at(-1)!.label, "auj.");
  assert.ok(b.at(-1)!.start <= now && now < b.at(-1)!.end);
  for (let i = 1; i < b.length; i++) assert.equal(b[i]!.start, b[i - 1]!.end);
  assert.equal(new Date(b[0]!.start).getDate(), 26);
});

test("voiceMinutes : borne au début de la fenêtre et compte les sessions ouvertes", () => {
  const since = 1_000_000;
  const now = since + 3_600_000;
  const m = voiceMinutes(
    [
      { joinedAt: since - 600_000, leftAt: since + 600_000, durationMs: null },
      { joinedAt: since + 1_200_000, leftAt: null, durationMs: null },
    ],
    since,
    now,
  );
  assert.equal(m, 10 + 40);
});

test("formatVoice", () => {
  assert.equal(formatVoice(45), "45 min");
  assert.equal(formatVoice(90), "1,5 h");
  assert.equal(formatVoice(120), "2 h");
  assert.equal(formatVoice(6100), "102 h");
});
