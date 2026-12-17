import assert from "node:assert/strict";
import { test } from "node:test";
import { fmtBytes, fmtDuration, parseDurationInput } from "./format";
import { rateLimit } from "./ratelimit";

test("parseDurationInput accepte les combinaisons et refuse le reste", () => {
  assert.equal(parseDurationInput("1h30min"), 5_400_000);
  assert.equal(parseDurationInput("2j"), 172_800_000);
  assert.equal(parseDurationInput(" 10 m "), 600_000);
  assert.equal(parseDurationInput("10"), null);
  assert.equal(parseDurationInput("1h abc"), null);
  assert.equal(parseDurationInput(""), null);
});

test("fmtDuration garde les deux plus grandes unités", () => {
  assert.equal(fmtDuration(90_061_000), "1 j 1 h");
  assert.equal(fmtDuration(61_000), "1 min 1 s");
  assert.equal(fmtDuration(500), "—");
});

test("fmtBytes choisit l'unité adaptée", () => {
  assert.equal(fmtBytes(512), "512 o");
  assert.equal(fmtBytes(1536), "1.5 Ko");
  assert.equal(fmtBytes(null), "—");
});

test("rateLimit bloque au-delà de la limite puis se réinitialise", () => {
  const key = `t-${Math.random()}`;
  assert.equal(rateLimit(key, 2, 1000, 0), true);
  assert.equal(rateLimit(key, 2, 1000, 10), true);
  assert.equal(rateLimit(key, 2, 1000, 20), false);
  assert.equal(rateLimit(key, 2, 1000, 1001), true);
});
