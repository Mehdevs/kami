import assert from "node:assert/strict";
import { test } from "node:test";
import { type ChannelInfo, detectChannels, detectRoles, normalize } from "./detect";

const sample: ChannelInfo[] = [
  { id: "1", name: "👋・bienvenue", kind: "text", parentId: "c1" },
  { id: "2", name: "départs", kind: "text", parentId: "c1" },
  { id: "3", name: "général", kind: "text", parentId: "c2" },
  { id: "4", name: "niveaux", kind: "text", parentId: "c2" },
  { id: "5", name: "➕ Créer un vocal", kind: "voice", parentId: "c3" },
  { id: "6", name: "Vocal 1", kind: "voice", parentId: "c3" },
  { id: "7", name: "staff-chat", kind: "text", parentId: "c4" },
  { id: "8", name: "invitations", kind: "text", parentId: "c4" },
];

test("normalize retire accents, emojis et séparateurs", () => {
  assert.equal(normalize("📝・Candidatures"), "candidatures");
  assert.equal(normalize("Vocal équipe"), "vocalequipe");
});

test("détecte la structure d'un serveur communautaire classique", () => {
  const d = detectChannels(sample);
  assert.equal(d.welcome?.id, "1");
  assert.equal(d.leave?.id, "2");
  assert.equal(d.levels?.id, "4");
  assert.equal(d.tempvocHub?.id, "5");
  assert.equal(d.staff?.id, "7");
  assert.equal(d.invites?.id, "8");
});

test("un salon n'est attribué qu'une fois et le type compte", () => {
  const d = detectChannels([{ id: "a", name: "créer-vocal", kind: "text", parentId: null }]);
  assert.equal(d.tempvocHub, undefined);
  const once = detectChannels([{ id: "x", name: "bienvenue", kind: "text", parentId: null }]);
  assert.equal(once.welcome?.id, "x");
  assert.equal(Object.values(once).length, 1);
});

test("les salons de logs de Kami ne sont jamais détectés comme salons du serveur", () => {
  const d = detectChannels([
    { id: "cat", name: "📜 Logs", kind: "category", parentId: null },
    { id: "l1", name: "logs-moderation", kind: "text", parentId: "cat" },
    { id: "l2", name: "staff", kind: "text", parentId: "cat" },
    { id: "l3", name: "bienvenue", kind: "text", parentId: "cat" },
  ]);
  assert.equal(d.staff, undefined);
  assert.equal(d.welcome, undefined);
});

test("détecte les rôles de gestion sans confondre les noms ni prendre les rôles gérés", () => {
  const r = detectRoles([
    { id: "r1", name: "Co-gérant", managed: false },
    { id: "r2", name: "Admin", managed: false },
    { id: "r3", name: "Modérateur", managed: false },
    { id: "r4", name: "Membre", managed: false },
    { id: "r5", name: "Owner", managed: true },
  ]);
  assert.equal(r.owner?.id, "r1");
  assert.equal(r.admin?.id, "r2");
  assert.equal(r.mod?.id, "r3");
});
