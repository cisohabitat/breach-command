import type { Game } from "./engine/types.ts";

type Verdict = "clear" | "insider" | "stolen";
export type ParallelOrder = "permit" | "badge" | "wait" | Verdict;

// Two independent facts × three records × two shifts × two staffing constraints.
export const parallelCount = 4 * 3 * 2 * 2;
const verdict = (matched: boolean, approved: boolean): Verdict => !matched ? "stolen" : approved ? "clear" : "insider";

export function validOrder(game: Game, order: ParallelOrder | undefined, index = game.turns.length) {
  if (game.mode !== "parallel" || index >= 3) return order === undefined;
  if (order === "wait") return true;
  if (index === 2) return order === "clear" || order === "insider" || order === "stolen";
  return (order === "permit" || order === "badge") && !(index && game.turns[0].plan?.parallel === order);
}

// A report may be reopened later. Expose only facts earned up to that check.
export function parallelRead(game: Game, through = game.turns.length) {
  const id = game.parallelId!;
  const orders = game.turns.slice(0, Math.min(3, through)).map(turn => turn.plan.parallel);
  const matched = !(id & 1), approved = !(id & 2);
  const shortStaffed = id < parallelCount / 2;
  return {
    asset: Math.floor(id / 4) % 3, night: !!(Math.floor(id / 12) % 2),
    costs: { permit: shortStaffed ? 3 : 1, badge: shortStaffed ? 1 : 3 },
    matched: orders.includes("badge") ? matched : null,
    approved: orders.includes("permit") ? approved : null,
    decision: orders[2], finding: orders.length === 3 ? verdict(matched, approved) : null,
  };
}

export function parallelCost(game: Game, order: ParallelOrder) {
  if (game.turns.length < 2) {
    const costs = parallelRead(game).costs;
    return { impact: order === "permit" || order === "badge" ? costs[order] : 0, continuity: 0 };
  }
  const id = game.parallelId!;
  const actual = verdict(!(id & 1), !(id & 2));
  if (order === actual) return { impact: 0, continuity: 0 };
  return actual === "clear" && order !== "wait" ? { impact: 0, continuity: -10 } : { impact: 12, continuity: 0 };
}

// Use the same public observations as a player. A mismatch settles custody.
export function parallelBotPlan(game: Game) {
  if (game.mode !== "parallel" || game.turns.length >= 3) return {};
  const { matched, approved } = parallelRead(game);
  const parallel: ParallelOrder = game.turns.length === 2 ? verdict(matched ?? true, approved ?? false)
    : matched === null ? "badge" : matched && approved === null ? "permit" : "wait";
  return { parallel };
}
