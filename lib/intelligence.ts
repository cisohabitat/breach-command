import { anticipatedPlan } from "./engine/rules.ts";
import type { Game } from "./engine/types.ts";
import type { ProcedurePlan } from "./command-systems.ts";

// Only the last pair of completed plans is visible to the operator.
export function operatorRead(game: Game, rehearsal: ProcedurePlan) {
  const history = [];
  for (let n = 3; n < game.turns.length; n += 3) {
    const axis = anticipatedPlan({ ...game, turns: game.turns.slice(0, n) });
    if (!axis) continue;
    const repeated = game.turns[n - 1].plan[axis] === game.turns[n].plan[axis];
    history.push({ check: n + 1, axis, repeated });
  }
  const axis = game.status === "playing" && game.turns.length < game.turnLimit ? anticipatedPlan(game) : undefined;
  const last = game.turns.at(-1)?.plan;
  return { history, active: axis && last ? { axis, repeated: rehearsal[axis] === last[axis], last } : null };
}
