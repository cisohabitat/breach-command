import { test } from "node:test";
import assert from "node:assert/strict";
import { getLossReason, getScoreBreakdown, newGame, resolveResponse, responseOptionsFor, type Game } from "../lib/advanced-game.ts";
import { responseRisk } from "../lib/engine/rules.ts";
import { parseSession, serialiseSession } from "../lib/session.ts";
import { defaultCampaign, parseCampaign, recordCampaignResult, recordCampaignWithdrawal } from "../lib/campaign.ts";
import { operationSetup } from "../lib/operation-setup.ts";
import { isCampaignBackup } from "../lib/campaign-backup.ts";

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

test("recovery consequences last until the next ordinary campaign result and never change a shared incident", () => {
  const finish = (...ids: string[]) => ids.reduce(resolveResponse, response(0));
  const clean = finish("credential", "verify", "patch");
  for (const [result, handover, meter, delta] of [
    [finish("monitor", "accelerate", "patch"), "reentry", "objectiveProgress", 5],
    [finish("isolate", "verify", "rebuild"), "backlog", "continuity", -6],
    [finish("credential", "preserve", "patch"), "inspection", "impact", 4],
  ] as const) {
    const saved = recordCampaignResult(defaultCampaign, result, 70);
    assert.equal(saved.handover, handover);
    assert.ok(isCampaignBackup(saved));
    const restored = parseCampaign(JSON.stringify(saved));
    const setup = operationSetup(1, "campaign", "hunter", 14, false, restored);
    const next = newGame(1, "operational", () => 0, setup);
    const baseline = newGame(1, "operational", () => 0, { ...setup, handover: undefined });
    assert.equal(next[meter], baseline[meter] + delta);
    assert.equal(parseSession(serialiseSession(next, false, false))!.game[meter], next[meter]);
    assert.equal(operationSetup(1, "campaign", "hunter", 14, true, restored).handover, undefined);
    assert.equal(operationSetup(1, "expert", "hunter", 14, false, restored).handover, undefined);
    assert.equal(recordCampaignResult(restored, { ...clean, seed: 42 }, 70).handover, handover);
    assert.equal(recordCampaignResult(restored, { ...clean, mode: "expert" }, 70).handover, handover);
    assert.equal(recordCampaignWithdrawal(restored, next).handover, handover);
    assert.equal(recordCampaignResult(restored, clean, 70).handover, undefined);
  }
  const bad = { ...defaultCampaign, handover: "unknown" };
  assert.equal(isCampaignBackup(bad), false);
  assert.equal(parseCampaign(JSON.stringify(bad)).handover, undefined);
});
