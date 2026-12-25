import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeChallenge } from "../lib/challenge.ts";
import { challengeResults, compareResults, readOpponent, resultLine } from "../lib/challenge-board.ts";
import type { LedgerEntry } from "../lib/ledger.ts";

function result(seed: number, score: number, turns: number, mode: "daily" | "weekly" = "daily"): LedgerEntry {
  const setup = { mode, seed, specialist: "hunter" as const, scenario: 1, difficulty: "operational" as const };
  return { ...setup, score, turns, code: encodeChallenge(setup), outcome: "won", at: seed, hypothesis: 5, stages: 4 };
}

test("boards keep first attempts, check codes, separate periods and rank wins before points then checks", () => {
  const entries: LedgerEntry[] = [
    result(10, 80, 8), result(10, 99, 5), result(11, 80, 7), result(12, 88, 8, "weekly"),
    { ...result(13, 98, 2), outcome: "lost" }, { ...result(14, 91, 2), code: null },
    { ...result(15, 99, 2), difficulty: "crisis" }, { ...result(16, 75, 5), outcome: "exercise" },
    { ...result(17, 95, 5), scenario: 0 }, { ...result(18, 97, 5), mode: "weekly" },
  ];
  assert.deepEqual(challengeResults(entries, "daily").map(e => e.at), [11, 10, 13]);
  assert.deepEqual(challengeResults(entries, "weekly").map(e => e.at), [12]);
});

test("a shared result compares only with the same code and cannot replace the recorded result", () => {
  const [entry] = challengeResults([result(4, 70, 8)], "daily");
  const line = resultLine(entry);
  assert.equal(compareResults(entry, readOpponent(line, entry.code)!), 0);
  assert.ok(compareResults(entry, readOpponent(resultLine({ ...entry, score: 90 }), entry.code)!) > 0);
  for (const bad of [line + " / more", line.replace("70", "170"), line.replace("won", "unknown"), ""]) {
    assert.equal(readOpponent(bad, entry.code), null);
  }
  assert.equal(readOpponent(line, result(5, 70, 8).code!), null);
  assert.equal(entry.score, 70);
});
