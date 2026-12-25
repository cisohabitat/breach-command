import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeChallenge } from "../lib/challenge.ts";
import { cohortReport, restoreWorksheet, worksheet, type Row } from "../app/educators/organisation.ts";

function row(seed = 1): Row {
  const code = encodeChallenge({ seed, scenario: 2, specialist: "hunter", mode: "campaign", difficulty: "training" });
  return { code, minutes: 21, level: "training", outcome: "Won", evidence: true, tradeoff: true, independent: true };
}

test("cohorts stay separate and restore without changing counts", () => {
  const data = [row(), row(2), { ...row(), minutes: 23, independent: false }];
  assert.deepEqual(restoreWorksheet(worksheet(data)), data);
  const report = cohortReport(data);
  assert.equal(report.length, 2);
  assert.equal(report[0].independent, 1);
  assert.equal(report[0].counts[0].count, 2);
  assert.equal(report[0].minutes, 22);
  assert.equal(report[1].minutes, 21);
});

test("reject damaged, unbounded, inconsistent or executable worksheet fields", () => {
  const csv = worksheet([row()]);
  for (const damaged of [csv.replace("Won", "=1+1"), csv.replace("true", "x"), csv.replace(",21,", ",241,"),
    csv.replace("operational", "crisis"), csv.replace(row().code, "unknown"), csv + ",extra", worksheet(Array(501).fill(row()))]) {
    assert.equal(restoreWorksheet(damaged), null);
  }
});
