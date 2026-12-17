import assert from "node:assert/strict";
import { test } from "node:test";
import { logEmbed } from "./shared";

test("logEmbed : le contenu exact des messages n'est jamais modifié, seulement cité", () => {
  const e = logEmbed("messages", {
    title: "✏️ Message modifié",
    fields: [
      { name: "Avant", value: "✅ salut\nligne 2" },
      { name: "Après", value: "*inconnu (message non mis en cache)*" },
      { name: "🔇 État", value: "🔇 muet" },
    ],
  }).toJSON();
  assert.equal(e.fields?.[0]?.value, "> ✅ salut\n> ligne 2");
  assert.equal(e.fields?.[1]?.value, "*inconnu (message non mis en cache)*");
  assert.equal(e.fields?.[2]?.name, "État");
  assert.equal(e.author?.name, "Logs · Messages");
  assert.ok(!e.title?.startsWith("✏️ ✏️"));
});
