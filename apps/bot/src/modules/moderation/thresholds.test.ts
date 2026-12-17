import assert from "node:assert/strict";
import { test } from "node:test";
import { thresholdFor, warnWindowStart } from "./thresholds";

const T = [
  { count: 3, action: "timeout" as const, duration: "1h" },
  { count: 5, action: "kick" as const, duration: null },
  { count: 5, action: "ban" as const, duration: null },
];

test("paliers de warns", () => {
  assert.equal(thresholdFor(1, T), null);
  assert.deepEqual(thresholdFor(3, T), T[0]);
  assert.equal(thresholdFor(4, T), null);
  assert.equal(thresholdFor(5, T)?.action, "ban");
  assert.equal(thresholdFor(6, T), null);
  assert.equal(thresholdFor(3, []), null);
});

test("fenêtre d'expiration des warns", () => {
  assert.equal(warnWindowStart(0, 1_000_000), 0);
  assert.equal(warnWindowStart(1, 100_000_000), 100_000_000 - 86_400_000);
});
