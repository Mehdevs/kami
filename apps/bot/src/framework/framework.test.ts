import { PermLevel } from "@kami/core";
import type { Guild } from "discord.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { coreModule } from "../modules/core";
import { parseArgs } from "./args";
import { CommandRegistry } from "./registry";
import type { Command } from "./types";

const guild = {} as Guild;

test("parseArgs : optionnels ignorés, rest, durée, choix", async () => {
  const r = await parseArgs(
    [
      { name: "duree", description: "", type: "duration" },
      { name: "nombre", description: "", type: "integer", min: 1 },
      { name: "raison", description: "", type: "string", rest: true },
    ],
    "2h spam répété   avec espaces",
    guild,
  );
  assert.equal(r.error, undefined);
  assert.equal(r.values.duree, 7_200_000);
  assert.equal(r.values.nombre, undefined);
  assert.equal(r.values.raison, "spam répété   avec espaces");

  const choice = await parseArgs([{ name: "mode", description: "", type: "string", required: true, choices: [{ name: "Tous", value: "all" }] }], "ALL", guild);
  assert.equal(choice.values.mode, "all");
  const bad = await parseArgs([{ name: "n", description: "", type: "integer", required: true }], "abc", guild);
  assert.match(bad.error!, /n'est pas valide/);
  const missing = await parseArgs([{ name: "n", description: "", type: "integer", required: true }], "", guild);
  assert.match(missing.error!, /manquant/);
  const quoted = await parseArgs([{ name: "a", description: "", type: "string" }, { name: "b", description: "", type: "boolean" }], `"deux mots" on`, guild);
  assert.equal(quoted.values.a, "deux mots");
  assert.equal(quoted.values.b, true);
});

test("buildSlash : groupes, sous-commandes et résolution", () => {
  const reg = new CommandRegistry();
  for (const c of coreModule.commands!) reg.add(c);
  const extra: Command = {
    name: "ban",
    description: "Bannit",
    category: "moderation",
    level: PermLevel.Mods,
    slash: { group: "mod" },
    options: [
      { name: "raison", description: "r", type: "string", rest: true },
      { name: "membre", description: "m", type: "user", required: true },
    ],
    run: () => {},
  };
  reg.add(extra);
  const body = reg.buildSlash() as { name: string; options?: { name: string; type: number; options?: { name: string; required?: boolean }[] }[] }[];
  const names = body.map((b) => b.name).sort();
  assert.ok(names.includes("mod"));
  assert.ok(names.includes("util"));
  assert.ok(names.includes("config"));
  assert.ok(names.includes("wl"));
  const mod = body.find((b) => b.name === "mod")!;
  const ban = mod.options!.find((o) => o.name === "ban")!;
  assert.equal(ban.options![0]!.name, "membre", "les options obligatoires passent en premier");
  assert.throws(() => reg.add({ ...extra, name: "BAN" }), /double/);
});
