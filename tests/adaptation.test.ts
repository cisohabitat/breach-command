import { operatorRead } from "../lib/intelligence.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { availableIn, getLead, getModifierBreakdown, newGame, playTurn, proceduresFor, resolveCommand, resolveDecision, resolveSetPiece, type Game } from "../lib/advanced-game.ts";
import { anticipatedPlan } from "../lib/engine/rules.ts";
import { parseSession, serialiseSession } from "../lib/session.ts";
import "../lib/i18n/engine-messages.ts";
import { say } from "../lib/i18n/message.ts";

function ready() {
  let game: Game = { ...newGame(0, "operational", () => 0), injectDeck: [], adversaryProfile: "ghost" };
  for (let n = 0; n < 3; n++) {
    const source = proceduresFor(game).find(p => !availableIn(game, p.id))!;
    game = playTurn(game, source.id, 8);
    while (game.pendingDecision) game = resolveDecision(game, "observe");
    if (game.pendingCommand) game = resolveCommand(game, "a");
    if (game.pendingSetPiece) game = resolveSetPiece(game, "a");
  }
  return game;
}

test("a diversion uses public plans and the profile, lasts one check and survives Resume", () => {
  const before = ready();
  const game = parseSession(serialiseSession(before, false, false))!.game;
  assert.equal(anticipatedPlan(game), "scope");
  assert.equal(anticipatedPlan({ ...game, adversaryProfile: "raider" }), "intensity");
  assert.equal(anticipatedPlan({ ...game, difficulty: "training" }), undefined);
  assert.match(say(getLead(game)), /Unverified signal/);
  const proc = proceduresFor(game).find(p => !availableIn(game, p.id))!.id;
  for (const scope of ["enterprise", "focused"] as const) {
    const plan = { scope, intensity: "balanced" as const };
    const mod = getModifierBreakdown(game, proc, plan);
    const delta = scope === "focused" ? -1 : 1;
    assert.equal(mod.adaptation?.value, delta);
    assert.equal(mod.total, getModifierBreakdown({ ...game, adaptiveRules: undefined }, proc, plan).total + delta);
    const after = playTurn(game, proc, 10, plan);
    assert.equal(after.turns.at(-1)!.modifier, mod.total);
    assert.match(say(after.turns.at(-1)!.narrative), /diversion/);
    assert.equal(anticipatedPlan(after), undefined);
    assert.doesNotMatch(say(getLead(after)), /Unverified signal/);
  }
  const old = JSON.parse(serialiseSession(before, false, false));
  old.version = 24;
  assert.equal(anticipatedPlan(parseSession(JSON.stringify(old))!.game), undefined);
  old.version = 25;
  old.game.adaptiveRules = "unknown";
  assert.equal(parseSession(JSON.stringify(old)), null);
});

test("varying both plan settings prevents the read, varying one leaves only the other exposed", () => {
  const game = ready();
  game.turns[2].plan = { scope: "enterprise", intensity: "balanced" };
  assert.equal(anticipatedPlan(game), "intensity");
  assert.equal(getModifierBreakdown(game, "network", { scope: "enterprise", intensity: "rapid" }).adaptation?.value, 1);
  game.turns[2].plan.intensity = "rapid";
  assert.equal(anticipatedPlan(game), undefined);
});

test("operator rehearsal matches actual modifiers without using hidden routes or changing plans", () => {
  const game = ready();
  const original = JSON.stringify(game);
  const proc = proceduresFor(game).find(p => !availableIn(game, p.id))!.id;
  for (const scope of ["enterprise", "focused"] as const) {
    const plan = { scope, intensity: "balanced" as const };
    const read = operatorRead(game, plan);
    assert.deepEqual(read, operatorRead({ ...game, chain: [] }, plan));
    assert.equal(read.active!.repeated ? -1 : 1, getModifierBreakdown(game, proc, plan).adaptation!.value);
    const after = playTurn(game, proc, 10, plan);
    assert.deepEqual(operatorRead(after, plan).history, [{ check: 4, axis: "scope", repeated: scope === "focused" }]);
  }
  assert.equal(JSON.stringify(game), original);
});
