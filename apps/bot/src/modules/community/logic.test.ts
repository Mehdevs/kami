import assert from "node:assert/strict";
import { test } from "node:test";
import {
  detectUsedInvite,
  drawWinners,
  emojiKey,
  inviteTotal,
  isEmoji,
  levelFromXp,
  levelProgress,
  parsePrizeFlags,
  randomXp,
  renderCounter,
  rewardPlan,
  totalXpForLevel,
  xpForLevel,
} from "./logic";

test("formule de niveaux", () => {
  assert.equal(xpForLevel(0), 100);
  assert.equal(xpForLevel(1), 155);
  assert.equal(totalXpForLevel(0), 0);
  assert.equal(totalXpForLevel(2), 255);
  assert.equal(levelFromXp(0), 0);
  assert.equal(levelFromXp(99), 0);
  assert.equal(levelFromXp(100), 1);
  assert.equal(levelFromXp(254), 1);
  assert.equal(levelFromXp(255), 2);
  for (let l = 0; l < 50; l++) assert.equal(levelFromXp(totalXpForLevel(l)), l);
  const p = levelProgress(150);
  assert.deepEqual([p.level, p.current, p.needed], [1, 50, 155]);
  assert.equal(randomXp(25, 15, () => 0), 15);
  assert.equal(randomXp(15, 25, () => 0.9999), 25);
});

test("invitations : total et détection", () => {
  assert.equal(inviteTotal({ normal: 10, left: 3, fake: 2, bonus: 1 }), 8);
  const snap = (code: string, uses: number, maxUses = 0) => ({ code, uses, maxUses });
  const before = new Map([["a", snap("a", 1)], ["b", snap("b", 5)]]);
  assert.equal(detectUsedInvite(before, new Map([["a", snap("a", 1)], ["b", snap("b", 6)]])), "b");
  assert.equal(detectUsedInvite(before, new Map([["a", snap("a", 2)], ["b", snap("b", 6)]])), null);
  const once = new Map([["x", snap("x", 0, 1)], ["a", snap("a", 1)]]);
  assert.equal(detectUsedInvite(once, new Map([["a", snap("a", 1)]])), "x");
  assert.equal(detectUsedInvite(new Map([["a", snap("a", 1)]]), new Map([["a", snap("a", 1)]]), [snap("y", 4, 5)]), "y");
  assert.equal(detectUsedInvite(new Map(), new Map()), null);
});

test("tirage des gagnants", () => {
  const pool = ["a", "b", "c", "d", "e"];
  const w = drawWinners(pool, 3);
  assert.equal(w.length, 3);
  assert.equal(new Set(w).size, 3);
  assert.ok(w.every((x) => pool.includes(x)));
  assert.deepEqual(drawWinners(pool, 10).sort(), [...pool].sort());
  assert.deepEqual(drawWinners([], 2), []);
  assert.deepEqual(drawWinners(pool, 0), []);
});

test("compteurs, récompenses, emojis, prix", () => {
  assert.equal(renderCounter("👥 Membres : {count}", 1234), "👥 Membres : 1 234");
  assert.equal(renderCounter("Bots", 3), "Bots 3");
  const rules = [{ threshold: 5, roleId: "r5" }, { threshold: 1, roleId: "r1" }, { threshold: 10, roleId: "r10" }];
  assert.deepEqual(rewardPlan(rules, 6, true), { keep: ["r1", "r5"], remove: ["r10"] });
  assert.deepEqual(rewardPlan(rules, 6, false), { keep: ["r5"], remove: ["r1", "r10"] });
  assert.deepEqual(rewardPlan(rules, 0, true), { keep: [], remove: ["r1", "r5", "r10"] });
  assert.ok(isEmoji("👍"));
  assert.ok(isEmoji("<:kitsune:123456789012345678>"));
  assert.ok(isEmoji("❤️"));
  assert.ok(!isEmoji("abc"));
  assert.equal(emojiKey("<a:x:123456789012345678>"), "123456789012345678");
  assert.equal(emojiKey("❤️"), "❤");
  const f = parsePrizeFlags("Nitro classic --role <@&123456789012345678> --level 5 --invites 2 --age 7 <#223456789012345678>");
  assert.deepEqual(f, { prize: "Nitro classic", roleId: "123456789012345678", minLevel: 5, minInvites: 2, minAccountAgeDays: 7, channelId: "223456789012345678" });
  assert.deepEqual(parsePrizeFlags("Un super lot"), { prize: "Un super lot" });
});
