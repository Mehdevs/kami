import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandRegistry } from "../../framework/registry";
import { coreModule } from "../core";
import { embedLength, isEmptyEmbed, parseHexColor, validateEmbed } from "./embed";
import { utilityModule } from "./index";

test("embed builder : validation", () => {
  assert.equal(parseHexColor("#8B5CF6"), 0x8b5cf6);
  assert.equal(parseHexColor("8b5cf6"), 0x8b5cf6);
  assert.equal(parseHexColor("#zzz"), null);
  assert.equal(isEmptyEmbed({}), true);
  assert.equal(isEmptyEmbed({ color: 1 }), true);
  assert.equal(isEmptyEmbed({ title: "a" }), false);
  assert.equal(validateEmbed({ title: "ok", image: { url: "https://x.y/a.png" } }), null);
  assert.match(validateEmbed({ image: { url: "pas une url" } })!, /invalide/);
  assert.match(validateEmbed({ description: "a".repeat(4000), fields: [{ name: "b", value: "c".repeat(1024) }, { name: "b", value: "c".repeat(1024) }] })!, /6000/);
  assert.equal(embedLength({ title: "ab", fields: [{ name: "c", value: "de" }] }), 5);
});

test("commandes slash : core + utilitaire", () => {
  const reg = new CommandRegistry();
  for (const c of [...coreModule.commands!, ...utilityModule.commands!]) reg.add(c);
  const body = reg.buildSlash() as { name: string; options?: { name: string; type: number }[] }[];
  const util = body.find((b) => b.name === "util")!;
  assert.ok(util.options!.length <= 25);
  for (const n of ["ping", "pic", "calc", "snipe", "embed", "emoji", "custom"]) assert.ok(util.options!.some((o) => o.name === n), n);
  assert.ok(body.some((b) => b.name === "backup"));
});
