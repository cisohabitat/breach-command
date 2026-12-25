import assert from "node:assert/strict";
import { test } from "node:test";
import { newGame, playTurn, resolveDecision, resolveSetPiece, type Game } from "../lib/advanced-game.ts";
import { encodeChallenge, decodeChallenge, seededChallengeRandom } from "../lib/challenge.ts";
import { parallelCount, parallelRead, parallelBotPlan, parallelCost, type ParallelOrder } from "../lib/parallel.ts";
import { serialiseSession, parseSession } from "../lib/session.ts";

const start = (id: number): Game => ({ ...newGame(0, "training", () => 0, { mode: "parallel" }), parallelId: id });
function check(game: Game, parallel: ParallelOrder) {
  let g = playTurn(game, ["network", "identity", "server"][game.turns.length], 9, { parallel, scope: "focused", intensity: "balanced" });
  if (g.pendingDecision) g = resolveDecision(g, "observe");
  if (g.pendingSetPiece) g = resolveSetPiece(g, "a");
  return g;
}

test("codes reproduce all alert combinations without changing the main draw", () => {
  const seen = new Set();
  for (let seed = 1; seed <= 600; seed++) {
    const setup = decodeChallenge(encodeChallenge({ scenario: 0, specialist: "hunter", seed, mode: "parallel", difficulty: "training" }))!;
    assert.equal(setup.mode, "parallel");
    const game = newGame(0, "training", seededChallengeRandom(seed), setup);
    assert.equal(game.parallelId, newGame(0, "training", seededChallengeRandom(setup.seed), setup).parallelId);
    assert.deepEqual(game.chain, newGame(0, "training", seededChallengeRandom(seed)).chain);
    seen.add(game.parallelId);
  }
  assert.equal(seen.size, parallelCount);
});

test("observations are bounded by the report and the Bot only needs one on mismatch", () => {
  for (let id = 0; id < parallelCount; id++) {
    let game = start(id);
    assert.deepEqual(parallelRead(game), parallelRead(start(id - (id % 4))));
    for (let n = 0; n < 3; n++) {
      assert.equal(parallelRead(game).finding, null);
      game = check(game, parallelBotPlan(game).parallel!);
    }
    assert.equal(parallelRead(game, 1).approved, null);
    assert.equal(parallelRead(game, 2).finding, null);
    assert.equal(parallelRead(game).decision, id % 2 ? "stolen" : id % 4 ? "insider" : "clear");
    assert.equal(parallelRead(game).decision, parallelRead(game).finding);
    assert.deepEqual(parallelBotPlan(game), {});
  }
});

test("constraints and incorrect decisions move the recorded meters once", () => {
  assert.equal(check(start(0), "permit").impact - check(start(24), "permit").impact, 2);
  for (const id of [0, 1, 2]) {
    const game = check(check(start(id), "badge"), "permit");
    const correct = check(game, parallelBotPlan(game).parallel!);
    const wrong = check(game, id ? "clear" : "insider");
    assert.equal(wrong.impact - correct.impact, id ? 12 : 0);
    assert.equal(correct.continuity - wrong.continuity, id ? 0 : 10);
    assert.equal(parallelCost(game, "wait").impact, 12);
  }
});

test("resume preserves evidence and rejects malformed, repeated or misplaced orders", () => {
  const game = check(check(start(2), "permit"), "badge");
  const raw = serialiseSession(game, true, false);
  assert.deepEqual(parallelRead(parseSession(raw)!.game), parallelRead(game));
  for (const order of ["permit", "clear", "unknown", null]) {
    const saved = JSON.parse(raw);
    saved.game.turns[1].plan.parallel = order;
    assert.equal(parseSession(JSON.stringify(saved)), null);
  }
  for (const parallelId of [undefined, -1, parallelCount, 2.5]) {
    assert.equal(parseSession(serialiseSession({ ...game, parallelId }, true, false)), null);
  }
  assert.throws(() => check(game, "badge"), /parallel order/);
  assert.throws(() => check(newGame(0), "badge"), /parallel order/);
});
