import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultCampaign, parseCampaign, recordCampaignResult } from "../lib/campaign.ts";
import { isCampaignBackup } from "../lib/campaign-backup.ts";
import { allocate, remaining } from "../lib/strategy.ts";
import { newGame } from "../lib/advanced-game.ts";
import { operationCampaign } from "../lib/operation-setup.ts";

test("reserves survive replay and backups without changing shared operations", () => {
  const start = parseCampaign(JSON.stringify({ ...defaultCampaign, completed: [0, 0, 1], readiness: 95 }));
  assert.equal(remaining(start), 2);
  assert.equal(allocate(start, "unresolvedThreads"), start);
  const next = allocate(start, "readiness");
  assert.equal(next.readiness, 100);
  assert.equal(allocate(next, "readiness"), next);
  const spent = allocate(next, "leadershipTrust");
  assert.equal(spent.leadershipTrust, 60);
  assert.equal(allocate(spent, "leadershipTrust"), spent);
  assert.equal(remaining(parseCampaign(JSON.stringify(spent))), 0);
  assert.ok(isCampaignBackup(spent));
  assert.ok(!isCampaignBackup({ ...spent, reservesSpent: 3 }));
  assert.equal(operationCampaign(spent, true).leadershipTrust, 50);
  assert.equal(remaining(recordCampaignResult(spent, { ...newGame(0), status: "won" }, 80)), 0);
  assert.equal(allocate({ ...start, unresolvedThreads: 2 }, "unresolvedThreads").unresolvedThreads, 1);
});
