import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandRegistry } from "../../framework/registry";
import { coreModule } from "../core";
import { communityModule } from "./index";

test("le module communauté produit des commandes slash valides", () => {
  const reg = new CommandRegistry();
  for (const c of [...coreModule.commands!, ...communityModule.commands!]) reg.add(c);
  const body = reg.buildSlash() as { name: string; options?: { name: string; type: number; options?: { name: string; options?: unknown[] }[] }[] }[];
  const community = body.find((b) => b.name === "community");
  assert.ok(community, "groupe /community présent");
  assert.ok(community.options!.length <= 25);
  const gw = community.options!.find((o) => o.name === "giveaway")!;
  assert.equal(gw.type, 2, "giveaway est un groupe de sous-commandes");
  assert.ok(gw.options!.some((o) => o.name === "create"));
  const rank = community.options!.find((o) => o.name === "rank")!;
  assert.equal(rank.type, 1);
  assert.ok(JSON.stringify(body).length < 400_000);
});
