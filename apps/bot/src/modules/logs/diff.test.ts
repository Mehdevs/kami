import { PermissionFlagsBits } from "discord.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { clip, diffBits, diffFields, diffOverwrites, formatOverwriteChange, permissionNames, sanitizeFileName } from "./diff";

const P = PermissionFlagsBits;

test("permissionNames : libellés français, sans doublon d'alias", () => {
  const names = permissionNames(P.Administrator | P.BanMembers | P.ManageGuildExpressions);
  assert.ok(names.includes("Administrateur"));
  assert.ok(names.includes("Bannir des membres"));
  assert.equal(names.length, 3);
  assert.deepEqual(permissionNames(0n), []);
});

test("diffBits : ajouts et retraits", () => {
  const d = diffBits(P.SendMessages | P.ViewChannel, P.ViewChannel | P.ManageMessages);
  assert.deepEqual(d.added, ["Gérer les messages"]);
  assert.deepEqual(d.removed, ["Envoyer des messages"]);
});

test("diffOverwrites : ajout, retrait, modification", () => {
  const before = [
    { id: "1", type: 0, allow: P.ViewChannel, deny: 0n },
    { id: "2", type: 1, allow: 0n, deny: P.SendMessages },
  ];
  const after = [
    { id: "1", type: 0, allow: P.ViewChannel | P.SendMessages, deny: P.AddReactions },
    { id: "3", type: 0, allow: 0n, deny: P.ViewChannel },
  ];
  const changes = diffOverwrites(before, after);
  const changed = changes.find((c) => c.id === "1")!;
  assert.equal(changed.kind, "changed");
  assert.deepEqual(changed.allowAdded, ["Envoyer des messages"]);
  assert.deepEqual(changed.denyAdded, ["Ajouter des réactions"]);
  assert.equal(changes.find((c) => c.id === "2")!.kind, "removed");
  assert.equal(changes.find((c) => c.id === "3")!.kind, "added");
  assert.deepEqual(diffOverwrites(before, before), []);
  assert.match(formatOverwriteChange(changes.find((c) => c.id === "3")!, "3"), /@everyone/);
  assert.match(formatOverwriteChange(changed, "9"), /<@&1>/);
  assert.match(formatOverwriteChange(changes.find((c) => c.id === "2")!, "9"), /<@2>/);
});

test("diffFields : ignore les valeurs identiques, formate booléens et vides", () => {
  const d = diffFields([
    { label: "Nom", before: "a", after: "a" },
    { label: "NSFW", before: false, after: true },
    { label: "Sujet", before: null, after: "" },
    { label: "Sujet 2", before: undefined, after: "x" },
  ]);
  assert.deepEqual(d, [
    { label: "NSFW", before: "Non", after: "Oui" },
    { label: "Sujet 2", before: "*aucun*", after: "x" },
  ]);
});

test("sanitizeFileName et clip", () => {
  assert.equal(sanitizeFileName("Capture d'écran 2026.png"), "Capture_d_ecran_2026.png");
  assert.equal(sanitizeFileName("../../etc/passwd"), "etc_passwd");
  assert.equal(sanitizeFileName("..."), "fichier");
  assert.equal(sanitizeFileName("é".repeat(300)).length, 100);
  assert.equal(clip("abcdef", 4), "abc…");
  assert.equal(clip("abc", 4), "abc");
});
