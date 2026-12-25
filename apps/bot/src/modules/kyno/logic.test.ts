import assert from "node:assert/strict";
import { test } from "node:test";
import { type Follow, nextStep, parseAiring, parseShareCode, rankItems, REFRESH_MS, STALE_MS } from "./logic";

const at = 1_000_000_000;
const follow = (patch: Partial<Follow> = {}): Follow => ({
  showId: 1, name: "Série", channelId: "1", checkedAt: at, next: { id: 9, season: 1, number: 2, name: "", at }, ...patch,
});

test("annonce une sortie une seule fois, et jamais une vieille", () => {
  assert.equal(nextStep(follow(), at - 1), "wait");
  assert.equal(nextStep(follow(), at), "announce");
  assert.equal(nextStep(follow({ announcedId: 9 }), at), "skip");
  assert.equal(nextStep(follow(), at + STALE_MS + 1), "skip");
});

test("sans date connue, revérifie de temps en temps", () => {
  assert.equal(nextStep(follow({ next: null }), at + 1), "wait");
  assert.equal(nextStep(follow({ next: null }), at + REFRESH_MS), "refresh");
});

test("lit la réponse de TVmaze, même incomplète", () => {
  assert.deepEqual(parseAiring({ id: 3, season: 2, number: 4, name: "X", airstamp: "2026-12-25T20:00:00+00:00" }), { id: 3, season: 2, number: 4, name: "X", at: Date.UTC(2026, 11, 25, 20) });
  for (const bad of [null, undefined, {}, { id: 3 }, { id: 3, airstamp: "bientôt" }]) assert.equal(parseAiring(bad), null);
});

test("accepte un code ou un lien de liste, refuse le reste", () => {
  assert.equal(parseShareCode("aB3-x"), "aB3-x");
  assert.equal(parseShareCode("https://kynoflix.pages.dev/list/aB3-x/?a=1"), "aB3-x");
  for (const bad of ["", "deux mots", "../../etc passwd", "x".repeat(21)]) assert.equal(parseShareCode(bad), null);
});

test("classe par votes et garde l'ordre à égalité", () => {
  const items = [1, 2, 3].map((id) => ({ type: "tv", id, title: String(id) }));
  assert.deepEqual(rankItems(items, [{ type: "tv", id: 3, votes: 2 }, { type: "movie", id: 1, votes: 9 }]).map((i) => i.id), [3, 1, 2]);
});
