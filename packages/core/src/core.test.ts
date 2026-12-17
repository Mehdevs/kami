import assert from "node:assert/strict";
import { test } from "node:test";
import { hmac, randomToken, safeEqual } from "./crypto";
import { formatDuration, parseDuration } from "./duration";
import { canActOn, computeLevel, hasGiveawayPerm, PermLevel } from "./perms";
import { applySecurLevel, defaultSettings, deepMerge, parseSettings, setPath } from "./settings";
import { jaccard, renderTemplate } from "./text";

test("parseDuration gère les unités et combinaisons", () => {
  assert.equal(parseDuration("10s"), 10_000);
  assert.equal(parseDuration("1h30m"), 5_400_000);
  assert.equal(parseDuration("7d"), 604_800_000);
  assert.equal(parseDuration("2j"), 172_800_000);
  assert.equal(parseDuration("1mo"), 2_592_000_000);
  assert.equal(parseDuration("abc"), null);
  assert.equal(parseDuration("10"), null);
  assert.equal(parseDuration("10x"), null);
  assert.equal(parseDuration("raison 1h"), null);
  assert.equal(formatDuration(5_400_000), "1 h 30 min");
});

test("niveaux de permission", () => {
  const base = { userId: "1", isGuildOwner: false, creatorIds: ["9"], botOwnerIds: new Set<string>(), rolePerms: [] as const };
  assert.equal(computeLevel(base), PermLevel.Public);
  assert.equal(computeLevel({ ...base, rolePerms: ["mods", "admin"] }), PermLevel.Admin);
  assert.equal(computeLevel({ ...base, rolePerms: ["giveaway"] }), PermLevel.Public);
  assert.equal(computeLevel({ ...base, isGuildOwner: true }), PermLevel.BotOwner);
  assert.equal(computeLevel({ ...base, botOwnerIds: new Set(["1"]) }), PermLevel.BotOwner);
  assert.equal(computeLevel({ ...base, userId: "9" }), PermLevel.Creator);
  assert.equal(hasGiveawayPerm(PermLevel.Public, ["giveaway"]), true);
  assert.equal(hasGiveawayPerm(PermLevel.Admin, []), false);
  assert.equal(canActOn(PermLevel.Admin, PermLevel.Admin), false);
  assert.equal(canActOn(PermLevel.Creator, PermLevel.Creator), true);
});

test("réglages : valeurs par défaut imbriquées et sections invalides", () => {
  const s = defaultSettings();
  assert.equal(s.general.prefix, "+");
  assert.equal(s.logs.channels.messages, null);
  assert.equal(s.antiraid.modules.antiban.limit, 3);
  assert.equal(s.antiraid.modules.antiban.enabled, false);
  const issues: { section: string }[] = [];
  const parsed = parseSettings({ general: { prefix: "" }, logs: { retentionDays: 30 } }, issues as never);
  assert.equal(parsed.general.prefix, "+");
  assert.equal(parsed.logs.retentionDays, 30);
  assert.equal(issues.length, 1);
});

test("secur on/max/off", () => {
  const on = applySecurLevel(defaultSettings().antiraid, "on");
  assert.equal(on.modules.antiban.enabled, true);
  assert.equal(on.modules.antilink.enabled, false);
  const max = applySecurLevel(on, "max");
  assert.equal(max.modules.antilink.enabled, true);
  assert.equal(max.modules.antiban.punishment, "ban");
  assert.equal(applySecurLevel(max, "off").modules.antiban.enabled, false);
});

test("deepMerge / setPath", () => {
  assert.deepEqual(deepMerge({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: 3 }, d: [2] }), { a: { b: 3, c: 2 }, d: [2] });
  assert.deepEqual(setPath({ a: { b: 1 } }, "a.c", 5), { a: { b: 1, c: 5 } });
});

test("hmac, jetons aléatoires et comparaison à temps constant", () => {
  assert.equal(hmac("secret", "a"), hmac("secret", "a"));
  assert.notEqual(hmac("secret", "a"), hmac("autre", "a"));
  assert.throws(() => hmac("", "a"));
  assert.match(randomToken(), /^[A-Za-z0-9_-]{24}$/);
  assert.notEqual(randomToken(), randomToken());
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
});

test("templates et similarité", () => {
  assert.equal(renderTemplate("Salut {user.mention} ({missing})", { "user.mention": "<@1>" }), "Salut <@1> ({missing})");
  assert.ok(jaccard("Crash au lancement du jeu sur Windows", "Le jeu crash au lancement (Windows 11)") > 0.4);
  assert.ok(jaccard("Crash au lancement", "Texture manquante sur l'arbre") < 0.2);
});
