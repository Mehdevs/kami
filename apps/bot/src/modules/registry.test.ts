import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandRegistry } from "../framework/registry";
import { modules } from "./index";

test("tous les modules : aucune commande ni alias en double, slash valide", () => {
  const reg = new CommandRegistry();
  for (const mod of modules) {
    for (const command of mod.commands ?? []) reg.add(command);
    for (const menu of mod.contextMenus ?? []) reg.addContextMenu(menu);
  }
  const body = reg.buildSlash();
  assert.ok(body.length <= 100);
  const names = body.map((b) => b.name);
  assert.equal(new Set(names).size, names.length, "noms slash de premier niveau uniques");
});
