import assert from "node:assert/strict";
import { test } from "node:test";
import { findTier } from "./index";

test("retrouve une offre premium par son nom court", () => {
  const tiers = [{ name: "Fucord+" }, { name: "Fucord Pro" }, { name: "Fucord Ultra" }];
  for (const q of ["+", "plus", "Fucord+", "fucord plus"]) assert.equal(findTier(tiers, q)?.name, "Fucord+");
  assert.equal(findTier(tiers, "PRO")?.name, "Fucord Pro");
  assert.equal(findTier(tiers, "ultra")?.name, "Fucord Ultra");
  assert.equal(findTier(tiers, "fucord"), undefined);
});
