import { test } from "node:test";
import assert from "node:assert/strict";
import { startTable, vote, settleRound, tally } from "../app/educators/table-rules.ts";

test("only a complete poll and a leading order can advance a round", () => {
  assert.throws(() => startTable(5));
  const partial = vote(startTable(2), "verify");
  assert.equal(settleRound(partial, "verify"), partial);
  const split = vote(partial, "contain");
  assert.deepEqual(tally(split).leaders, ["contain", "verify"]);
  assert.equal(vote(split, "continue"), split);
  assert.equal(settleRound(split, "continue"), split);
  const first = settleRound(split, "verify");
  assert.deepEqual(first.votes, []);
  assert.equal(first.rounds[0].tie, true);
  assert.equal(settleRound(split, "contain").service, 3);
  const second = settleRound(vote(vote(first, "contain"), "contain"), "contain");
  assert.equal(second.service, 4);
  assert.equal(second.risk, 0);
  const last = settleRound(vote(vote(second, "continue"), "continue"), "continue");
  assert.equal(last.rounds.length, 3);
  assert.equal(vote(last, "verify"), last);
});
