import { test } from "node:test";
import assert from "node:assert/strict";
import { getLossReason, getScoreBreakdown, newGame, resolveResponse, responseOptionsFor, type Game } from "../lib/advanced-game.ts";
import { responseRisk } from "../lib/engine/rules.ts";
import { parseSession, serialiseSession } from "../lib/session.ts";
import { defaultCampaign, recordCampaignResult } from "../lib/campaign.ts";

function response(scenario: number) {
  const game = newGame(scenario, "training", () => 0);
  return { ...game, status: "response", revealed: game.chain.slice(), continuity: 80, impact: 0 } as Game;
}

test("residual risk survives a save, determines the ending and leaves older saves alone", () => {
  const start = response(0);
  const before = resolveResponse(resolveResponse(start, "monitor"), "accelerate");
  const resumed = parseSession(serialiseSession(before, false, false))!.game;
  assert.equal(responseRisk(resumed), 3);
  assert.equal(responseRisk(resumed, "patch"), 4);
  const failed = resolveResponse(resumed, "patch");
  assert.equal(failed.status, "lost");
  assert.equal(getLossReason(failed).cause, "exposure");
  assert.equal(getScoreBreakdown(failed).response, 0);
  assert.deepEqual(recordCampaignResult(defaultCampaign, failed, 70).completed, []);
  assert.equal(resolveResponse(resumed, "rebuild").status, "won");
  const old = JSON.parse(serialiseSession(before, false, false));
  old.version = 23;
  delete old.game.recoveryRules;
  assert.equal(resolveResponse(parseSession(JSON.stringify(old))!.game, "patch").status, "won");
});

test("all sectors offer a safe path and a risky one, with no hidden risk roll", () => {
  for (let i = 0; i < 10; i++) {
    const g = response(i);
    const options = responseOptionsFor(g);
    const results = new Set();
    for (const a of options.containment) for (const b of options.assurance) for (const c of options.recovery) {
      const before = resolveResponse(resolveResponse(g, a.id), b.id);
      const result = resolveResponse(before, c.id);
      assert.equal(result.status, responseRisk(before, c.id) >= 4 ? "lost" : "won");
      results.add(result.status);
    }
    assert.equal(results.size, 2);
  }
});
