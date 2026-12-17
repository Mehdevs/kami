import { OverwriteType } from "discord.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BackupData,
  backupSummary,
  channelCreationOrder,
  generateBackupId,
  parseBackup,
  resolveOverwrites,
  roleCreationOrder,
  serializeBackup,
} from "./backup/format";
import { emojiCdnUrl, parseCustomEmoji, resolveEmojiSource, sanitizeEmojiName } from "./emoji";

const ID = "123456789012345678";

function sample(): BackupData {
  return {
    version: 1,
    kind: "server",
    createdAt: 1,
    source: { guildId: ID, guildName: "Test" },
    guild: {
      name: "Test",
      icon: null,
      banner: null,
      verificationLevel: 1,
      explicitContentFilter: 2,
      defaultMessageNotifications: 1,
      afkTimeout: 300,
      afkChannel: 2,
      systemChannel: 1,
      everyonePermissions: "1024",
    },
    roles: [
      { name: "Bas", color: 0, hoist: false, mentionable: false, permissions: "0", position: 1 },
      { name: "Haut", color: 0xff0000, hoist: true, mentionable: true, permissions: "8", position: 5 },
    ],
    channels: [
      { name: "texte", type: 0, parent: 3, position: 1, topic: "t", nsfw: false, rateLimitPerUser: 5, bitrate: null, userLimit: null, rtcRegion: null, availableTags: [], overwrites: [{ target: { role: 1 }, allow: "1024", deny: "0" }] },
      { name: "general", type: 0, parent: 3, position: 0, topic: null, nsfw: false, rateLimitPerUser: 0, bitrate: null, userLimit: null, rtcRegion: null, availableTags: [], overwrites: [] },
      { name: "afk", type: 2, parent: null, position: 0, topic: null, nsfw: false, rateLimitPerUser: 0, bitrate: 64000, userLimit: 0, rtcRegion: null, availableTags: [], overwrites: [] },
      { name: "CAT", type: 4, parent: null, position: 0, topic: null, nsfw: false, rateLimitPerUser: 0, bitrate: null, userLimit: null, rtcRegion: null, availableTags: [], overwrites: [{ target: { everyone: true }, allow: "0", deny: "1024" }, { target: { member: ID }, allow: "1024", deny: "0" }] },
    ],
    emojis: [],
  };
}

test("backup : aller-retour JSON et validation", () => {
  const data = sample();
  const back = parseBackup(JSON.parse(serializeBackup(data)));
  assert.deepEqual(back, data);
  assert.throws(() => parseBackup({ ...data, version: 2 }));
  assert.throws(() => parseBackup({ ...data, roles: [{ ...data.roles[0], permissions: "abc" }] }));
  assert.equal(backupSummary(data), "2 rôle(s), 4 salon(s)");
});

test("backup : ordre de création et overwrites", () => {
  const data = sample();
  assert.deepEqual(roleCreationOrder(data.roles), [1, 0]);
  assert.deepEqual(channelCreationOrder(data.channels), [3, 1, 2, 0]);
  const ow = resolveOverwrites(data.channels[3]!.overwrites, ["r0", "r1"], "everyone");
  assert.deepEqual(ow, [
    { id: "everyone", type: OverwriteType.Role, allow: 0n, deny: 1024n },
    { id: ID, type: OverwriteType.Member, allow: 1024n, deny: 0n },
  ]);
  assert.deepEqual(resolveOverwrites(data.channels[0]!.overwrites, ["r0", null], "everyone"), []);
  assert.equal(resolveOverwrites(data.channels[0]!.overwrites, ["r0", "r1"], "e")[0]!.id, "r1");
});

test("identifiant de backup", () => {
  assert.match(generateBackupId(), /^[a-z2-9]{10}$/);
});

test("parsing des emojis", () => {
  assert.deepEqual(parseCustomEmoji("<:naruto:123456789012345678>"), { animated: false, name: "naruto", id: ID });
  assert.deepEqual(parseCustomEmoji("<a:rasengan:123456789012345678>"), { animated: true, name: "rasengan", id: ID });
  assert.equal(parseCustomEmoji(":naruto:"), null);
  assert.equal(parseCustomEmoji("🔥"), null);
  assert.equal(emojiCdnUrl(ID, true), `https://cdn.discordapp.com/emojis/${ID}.gif?size=128&quality=lossless`);
  assert.equal(sanitizeEmojiName("bad name!"), "bad_name_");
  assert.equal(sanitizeEmojiName("a"), null);
  assert.deepEqual(resolveEmojiSource("<:kami:123456789012345678>", null), { url: emojiCdnUrl(ID, false), name: "kami" });
  assert.deepEqual(resolveEmojiSource("<:kami:123456789012345678>", "autre"), { url: emojiCdnUrl(ID, false), name: "autre" });
  assert.deepEqual(resolveEmojiSource("https://x.y/e.png", null), { url: "https://x.y/e.png", name: null });
  assert.equal(resolveEmojiSource("pas un emoji", null), null);
});
