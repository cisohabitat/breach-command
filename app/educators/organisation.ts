import { decodeChallenge, encodeChallenge } from "../../lib/challenge.ts";
import type { Difficulty } from "../../lib/scenarios.ts";

export const levels = ["training", "operational", "crisis"] as const;
export const outcomes = ["Won", "Lost", "Exercise", "Stopped"] as const;
export type Row = { code: string; level: Difficulty; minutes: number; outcome: typeof outcomes[number]; independent: boolean; evidence: boolean; tradeoff: boolean };

export function nextLevel(row: Row) {
  const index = levels.indexOf(row.level);
  if (!row.independent || !row.evidence) return levels[Math.max(0, index - 1)];
  if (row.tradeoff && row.outcome === "Won") return levels[Math.min(2, index + 1)];
  return row.level;
}

const header = "Group,Code,Difficulty,Minutes,Outcome,Independent start,Evidence explained,Tradeoff explained,Suggested difficulty";
export function worksheet(rows: Row[]) {
  const lines = rows.map((r, i) => [i + 1, r.code, r.level, r.minutes, r.outcome, r.independent, r.evidence, r.tradeoff, nextLevel(r)].join(","));
  return [header, ...lines].join("\r\n");
}

// This is an exact round trip of our bounded export, not a general CSV reader.
export function restoreWorksheet(text: string): Row[] | null {
  if (text.length > 100_000) return null;
  const lines = text.replace(/\r?\n$/, "").split(/\r?\n/);
  if (lines.shift() !== header || !lines.length || lines.length > 500) return null;
  const rows: Row[] = [];
  for (const line of lines) {
    const fields = line.split(",");
    if (fields.length !== 9) return null;
    const [index, code, level, duration, result, independent, evidence, tradeoff, suggested] = fields;
    const setup = decodeChallenge(code);
    const minutes = Number(duration);
    const outcome = outcomes.find(id => id === result);
    if (index !== String(rows.length + 1) || !setup || setup.mode !== "campaign" || setup.specialist !== "hunter"
      || setup.difficulty !== level || setup.seed < 1 || setup.seed > 999999 || encodeChallenge(setup) !== code
      || !outcome || !Number.isInteger(minutes) || minutes < 1 || minutes > 240 || String(minutes) !== duration
      || ![independent, evidence, tradeoff].every(value => value === "true" || value === "false")) return null;
    const row = { code, level: setup.difficulty, minutes, outcome, independent: independent === "true", evidence: evidence === "true", tradeoff: tradeoff === "true" };
    if (nextLevel(row) !== suggested) return null;
    rows.push(row);
  }
  return rows;
}

export function cohortReport(rows: Row[]) {
  const cohorts = new Map<string, Row[]>();
  for (const row of rows) {
    if (!cohorts.has(row.code)) cohorts.set(row.code, []);
    cohorts.get(row.code)!.push(row);
  }
  return [...cohorts].map(([code, group]) => ({
    code, groups: group.length,
    minutes: Math.round(group.reduce((sum, row) => sum + row.minutes, 0) / group.length),
    independent: group.filter(row => row.independent).length,
    evidence: group.filter(row => row.evidence).length,
    tradeoff: group.filter(row => row.tradeoff).length,
    counts: outcomes.map(outcome => ({ outcome, count: group.filter(row => row.outcome === outcome).length })),
  }));
}
