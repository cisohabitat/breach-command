import { decodeChallenge, encodeChallenge } from "./challenge.ts";
import type { LedgerEntry } from "./ledger.ts";

export type Result = Pick<LedgerEntry, "score" | "turns" | "outcome"> & { code: string };

export function challengeResults(entries: LedgerEntry[], mode: "daily" | "weekly") {
  const first = new Map<string, LedgerEntry & { code: string }>();
  for (const entry of entries) {
    if (entry.mode !== mode || !entry.code || entry.outcome === "exercise") continue;
    const setup = decodeChallenge(entry.code);
    if (!setup || setup.mode !== mode || setup.difficulty !== entry.difficulty || setup.scenario !== entry.scenario) continue;
    const code = encodeChallenge(setup);
    if (!first.has(code)) first.set(code, { ...entry, code });
  }
  return [...first.values()].sort(compareResults);
}

export function compareResults(a: Result, b: Result) {
  return Number(b.outcome === "won") - Number(a.outcome === "won") || b.score - a.score || a.turns - b.turns;
}

export function resultLine(entry: Result) {
  return [entry.code, entry.outcome, entry.score, entry.turns].join(" / ");
}

// Only compare the same challenge. Never write pasted results to the ledger.
export function readOpponent(input: string, code: string): Result | null {
  const fields = input.trim().split(" / ");
  if (fields.length !== 4 || fields[0] !== code || !decodeChallenge(code)) return null;
  const [, outcome, points, checks] = fields;
  if ((outcome !== "won" && outcome !== "lost") || !/^\d{1,3}$/.test(points) || Number(points) > 100 || !/^[1-9]\d?$/.test(checks)) return null;
  return { code, outcome, score: Number(points), turns: Number(checks) };
}
