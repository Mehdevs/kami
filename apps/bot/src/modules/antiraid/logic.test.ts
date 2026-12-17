import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLink, parseLimitArg, SlidingWindow } from "./logic";

test("fenêtre glissante", () => {
  const w = new SlidingWindow();
  assert.equal(w.hit("k", 1000, 1, "a", 0), 1);
  assert.equal(w.hit("k", 1000, 1, "b", 500), 2);
  assert.equal(w.hit("k", 1000, 1, "c", 1200), 2);
  assert.deepEqual(w.refs("k"), ["b", "c"]);
  assert.equal(w.hit("k", 1000, 3, undefined, 1300), 5);
  w.reset("k");
  assert.equal(w.hit("k", 1000, 1, undefined, 1400), 1);
  w.gc(10, 5000);
  assert.equal(w.size(), 0);
});

test("parseLimitArg", () => {
  assert.deepEqual(parseLimitArg("on"), { enabled: true });
  assert.deepEqual(parseLimitArg("OFF"), { enabled: false });
  assert.deepEqual(parseLimitArg("3/10s"), { enabled: true, limit: 3, windowSec: 10 });
  assert.deepEqual(parseLimitArg("5/2m"), { enabled: true, limit: 5, windowSec: 120 });
  assert.deepEqual(parseLimitArg("4/30"), { enabled: true, limit: 4, windowSec: 30 });
  assert.deepEqual(parseLimitArg("6"), { enabled: true, limit: 6 });
  assert.equal(parseLimitArg("0/10s"), null);
  assert.equal(parseLimitArg("3/abc"), null);
  assert.equal(parseLimitArg("3/2h"), null);
  assert.equal(parseLimitArg("bonjour"), null);
});

test("detectLink", () => {
  assert.equal(detectLink("rejoins discord.gg/abc", "invites"), true);
  assert.equal(detectLink("https://discord.com/invite/xyz", "invites"), true);
  assert.equal(detectLink("https://github.com/x", "invites"), false);
  assert.equal(detectLink("https://github.com/x", "all"), true);
  assert.equal(detectLink("https://github.com/x", "all", ["github.com"]), false);
  assert.equal(detectLink("voir www.docs.github.com/a", "all", ["github.com"]), false);
  assert.equal(detectLink("https://evilgithub.com", "all", ["github.com"]), true);
  assert.equal(detectLink("pas de lien ici", "all"), false);
});
