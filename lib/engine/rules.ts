// Rules shared by the reads and the transitions: availability, the roll modifier, map costs, the loss check and settle.
import { attacks, procedures, sectorProcedures, hypotheses, scenarioDynamics, scenarios, randomInt, type HypothesisId } from "../game.ts";
import { SPECIALIST_EXHAUSTED_AT, procedureIntensities, procedureScopes, sectorSystems, specialists, type AdversaryObjectiveId, type ProcedurePlan } from "../command-systems.ts";
import { infrastructureTopologies } from "../phase8.ts";
import { adversaryProfiles, meterDirection, meterNames, responseProfiles } from "./content.ts";
import { type CarriedSource, type DecisionChoice, type Game, type GameStatus, type MapAction, type ModifierPart, type ResponseProfile } from "./types.ts";
import { lit, msg, ref, scopedMsg, type Message } from "../i18n/message.ts";

const ruleMsg = scopedMsg("engine");

export { SPECIALIST_EXHAUSTED_AT };

export function responseOptionsFor(game: Game): ResponseProfile {
  return responseProfiles[game.scenario] ?? responseProfiles[0];
}

export function shuffle<T>(array: T[], random = (max: number) => randomInt(max)) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, n));

// The actor's pace, not its progress: "Executing objective" beside an
// adversary progress of 19 read as a contradiction.
export const state = (tempo: number) => tempo <= 0 ? ruleMsg("rules.covert") : tempo === 1 ? ruleMsg("rules.maneuvering") : tempo === 2 ? ruleMsg("rules.accelerating") : ruleMsg("rules.pressingHard");

export function getAdversaryState(game: Game) {
  return state(game.adversaryTempo);
}

export function getAdversaryProfile(game: Game) {
  return adversaryProfiles[game.adversaryProfile];
}

export function getOperationalLabel(game: Game) {
  return scenarioDynamics[game.scenario].label;
}

// A change in the words the readouts above it use. "Continuity −3" and "Sector
// confidence +5" under readouts called "Terminal service flow" and "Terminal
// operating window" left a playtest unable to say which bar would move.
export function meterEffect(game: Game, meter: keyof typeof meterDirection, value: number): Effect {
  const labels: Partial<Record<keyof typeof meterDirection, string>> = {
    impact: meterNames.impact,
    continuity: getOperationalLabel(game),
    sector: sectorSystems[game.scenario].title,
    objective: meterNames.objective,
  };
  return changeEffect(meter, value, labels[meter]);
}
export function describeMeterChange(game: Game, meter: keyof typeof meterDirection, value: number) {
  return effectText(meterEffect(game, meter, value));
}

export function getTurnLimit(game: Game) {
  return game.turnLimit;
}

// Everything a map action will do, stated before it is chosen. The resolution
// applies exactly this, so the cost on the button and the cost paid are one
// computation — including the sector margin, which can end an operation.
export function getMapActionEffect(game: Game, nodeId: string, action: MapAction) {
  const critical = nodeId === infrastructureTopologies[game.scenario].critical;
  const sector = sectorSystems[game.scenario];
  return {
    modifier: action === "monitor" ? 2 : 0,
    impact: action === "monitor" ? -2 : critical ? -8 : -5,
    continuity: action === "monitor" ? 0 : critical ? -10 : -5,
    sector: action === "monitor" ? sector.monitoringRecovery : -(critical ? 7 : 3) - sector.containmentCost,
    objective: action === "monitor" ? -4 : critical ? -12 : -8,
  };
}

// How many turns pass before a used procedure comes back. The count the player
// sees on a cooling card is one less than this, because the turn they spent is
// part of the window — say it in turns skipped wherever it is written down.
export function cooldownWindow(game: Game) {
  return game.difficulty === "training" ? 3 : 4;
}

// The eleven shared procedures plus this sector's own one. Everything that lists,
// looks up or validates a procedure goes through these, so the sector action is a
// procedure in every sense rather than a special case bolted to the grid.
export function proceduresFor(game: Game) {
  return [...procedures, sectorProcedures[game.scenario]];
}

export function procedureById(game: Game, id: string) {
  return proceduresFor(game).find(item => item.id === id);
}

// A reading's own evidence sources. The sector procedure joins the list when it
// tests the same route, which is how it earns the planning bonus instead of
// sitting outside the reasoning the rest of the interface asks for.
export function hypothesisSources(game: Game, id: HypothesisId) {
  const hypothesis = hypotheses.find(item => item.id === id);
  if (!hypothesis) return [];
  const sector = sectorProcedures[game.scenario];
  return sector.vector === id ? [...hypothesis.procedures, sector.id] : hypothesis.procedures;
}

export function availableIn(game: Game, id: string) {
  if (game.lastUsed[id] === undefined) return 0;
  return Math.max(0, game.lastUsed[id] + cooldownWindow(game) - (game.turns.length + 1));
}

// An effect line as data. EffectList lays it out and the catalogue words it, so
// nothing reads English back; effectText says it in English for the sentences
// that still quote one (and for the tests, which read what a player read).
export type Effect =
  | { kind: "change"; label: string; amount: number; good: boolean }
  | { kind: "same"; label: string }
  | { kind: "roll"; which: "next" | "this"; amount: number; cap: string | null; carried?: boolean }
  | { kind: "pace"; faster: boolean }
  | { kind: "note"; text: string };
export const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}`;

export function changeEffect(meter: keyof typeof meterDirection | string, value: number, label?: string): Effect {
  const known = meterDirection[meter];
  // A scenario names its own continuity meter ("Business service integrity"), and
  // the change reads in that name rather than "<name>: Continuity".
  const direction = known && label ? { ...known, label } : known;
  if (!direction) return { kind: "note", text: `${meter} ${signed(value)}` };
  if (value === 0) return { kind: "same", label: direction.label };
  return { kind: "change", label: direction.label, amount: value, good: value > 0 ? direction.risesIsGood : !direction.risesIsGood };
}
export function describeChange(meter: keyof typeof meterDirection | string, value: number, label?: string) {
  return effectText(changeEffect(meter, value, label));
}

// i18n: maintainer English. An effect in English, for the tests that read what
// a player read; the interface lays effects out with EffectList.
export function effectText(effect: Effect): string {
  switch (effect.kind) {
    case "change": return `${effect.label} ${signed(effect.amount)} ${effect.good ? "better" : "worse"}`;
    case "same": return `${effect.label} unchanged`;
    case "pace": return `adversary pace ${effect.faster ? "faster" : "slower"}`;
    case "note": return effect.text;
    case "roll": {
      const which = `${effect.which} roll`;
      if (!effect.amount) return effect.cap ? `${which} unchanged (rolls carry ${effect.cap} at most)` : `${which} unchanged`;
      return `${which} ${signed(effect.amount)}${effect.cap ? ` (rolls carry ${effect.cap} at most)` : ""}${effect.carried ? " with what was already carried" : ""}`;
    }
  }
}

// Every part of the roll, before committing. Nothing here depends on the hidden
// chain, and playTurn resolves with exactly this total.
// The planning bonus rewards testing the reading the player has declared, with
// one of its own sources. It used to apply only when that reading matched the
// hidden route, which kept it out of the preview — and the report's total, less
// the preview's, still gave the answer away. Keyed to what the player declared,
// it is shown before the roll like any other part, and correctness is rewarded
// where it belongs: the right source on the right route reveals the stage, and
// hypothesis accuracy is scored after the operation.
export const OWN_SOURCE_BONUS = 1;

export function ownSourceBonus(game: Game, procedure: string) {
  return game.hypothesis && hypothesisSources(game, game.hypothesis).includes(procedure) && !unpromptedRevision(game) ? OWN_SOURCE_BONUS : 0;
}

// A reading changed since the last roll when that roll settled nothing: it
// failed, so no check completed and no stage was confirmed. Re-declaring
// whichever reading listed the chosen source before every roll earned the +1
// on every turn; a revision that follows new evidence still earns it.
export function unpromptedRevision(game: Game) {
  const last = game.turns.at(-1);
  if (game.rulesVersion !== 2 || !last || !last.hypothesis || last.hypothesis === game.hypothesis) return false;
  return !last.success && !last.revealed && !last.injectReveal;
}

// Everything waiting for the next roll adds up under one cap, -2 to +3. A
// monitored node's +2 once vanished whenever a comparison or a decision had
// already set +2, because the larger simply won; the map promised a bonus the
// roll never showed.
// What each evidence decision does to the next roll before the cap.
export const decisionRollShift: Record<DecisionChoice, number> = { observe: 2, act: -1, attribute: 3, contain: -1, notify: 1 };

export function carryModifier(before: number, change: number) {
  return Math.max(-2, Math.min(3, before + change));
}

// A carried change to the next roll in words, saying when the cap trims it.
export function rollEffect(before: number, shift: number): Effect | null {
  if (!shift) return null;
  const actual = carryModifier(before, shift) - before;
  // "next roll −0" read as a typo; a change the cap swallows whole says so.
  return { kind: "roll", which: "next", amount: actual, cap: actual !== shift ? (shift > 0 ? "+3" : "−2") : null };
}
export function describeRollShift(before: number, shift: number) {
  const effect = rollEffect(before, shift);
  return effect ? effectText(effect) : "";
}

// What a response choice earns beyond its own score: four for the sector's
// preferred call in that phase and four for the call that fits the adversary's
// objective. The resolution and the review's score row both read this, so the
// row can say where its points went.
const objectiveResponses: Record<AdversaryObjectiveId, [string, string, string]> = {
  exfiltration: ["isolate", "preserve", "rebuild"], disruption: ["monitor", "verify", "restore"], fraud: ["credential", "verify", "rebuild"], espionage: ["credential", "preserve", "rebuild"], preposition: ["isolate", "verify", "rebuild"],
};
export function responseFit(game: Game, phaseIndex: number, choice: string) {
  const preferred = phaseIndex === 1 ? choice !== "accelerate" : scenarios[game.scenario].preferred[phaseIndex === 0 ? 0 : 1] === choice;
  return { preferred, objectiveAligned: objectiveResponses[game.objective][phaseIndex] === choice };
}

// Recompute from the recorded choices so a resumed operation and a preview
// use the same facts. Only the last decision settles the accumulated risk.
export function responseRisk(game: Game, next?: string) {
  const profile = responseOptionsFor(game);
  const phases = [profile.containment, profile.assurance, profile.recovery];
  const choices = next ? [...game.responseChoices, next] : game.responseChoices;
  return choices.reduce((risk, id, i) => {
    const level = phases[i]?.find(item => item.id === id)?.residual;
    return Math.max(0, risk + (level === "High" ? 2 : level === "Moderate" ? 1 : -1));
  }, 0);
}

export function responseOptionScore(game: Game, phaseIndex: number, option: { id: string; score: number }) {
  const fit = responseFit(game, phaseIndex, option.id);
  return option.score + (fit.preferred ? 4 : 0) + (fit.objectiveAligned ? 4 : 0);
}

// One part of the roll in words. Two or more carried sources share one label —
// "Inject: Hard going −2; Monitored Access boundary +2, together" — and printed
// with its value after it the line read as a sum to do in the head, so it is
// set as "Since your last roll +0 (from …)".
export function describePart(part: { label: Message; value: number; sources?: CarriedSource[] }): Message {
  const plus = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;
  if (!part.sources || part.sources.length < 2) return ruleMsg("part.value", { label: part.label, value: plus(part.value) });
  const sum = part.sources.reduce((total, item) => total + item.change, 0);
  return ruleMsg(sum === part.value ? "part.carried" : "part.carriedCapped", { value: plus(part.value), list: listOf(part.sources, "engine.list.comma") });
}

// Two or more carried sources, each with its share: "Monitored Access boundary
// +2; Inject: Hard going −2", as one message for a translator to order.
function listOf(sources: CarriedSource[], join: "engine.list.semicolon" | "engine.list.comma"): Message {
  const entries = sources.map(item => ruleMsg("source.entry", { source: item.source, change: signed(item.change) }));
  return entries.reduceRight((rest, first) => msg(join, { first, rest }));
}

// What the breakdown calls the change carried to this roll: what set it, and
// with two or more sources how they combine — together, or what they came to
// before the cap.
export function carriedLabel(sources: CarriedSource[], value: number): Message {
  if (!sources.length) return ruleMsg("part.sinceLastRoll");
  if (sources.length === 1) return sources[0].source;
  const sum = sources.reduce((total, item) => total + item.change, 0);
  const list = listOf(sources, "engine.list.semicolon");
  return sum === value ? ruleMsg("source.together", { list }) : ruleMsg("source.capped", { list, sum: signed(sum) });
}

// The operator reviews the last pair of plans every third check. Only
// repeated choices can be anticipated. No draw or hidden route is involved.
export function anticipatedPlan(game: Game) {
  const n = game.turns.length;
  if (!game.adaptiveRules || game.difficulty === "training" || !n || n % 3) return;
  const a = game.turns[n - 2].plan, b = game.turns[n - 1].plan;
  const prefersScope = ["broker", "lantern", "sentinel", "ghost"].includes(game.adversaryProfile);
  if (a.scope === b.scope && (prefersScope || a.intensity !== b.intensity)) return "scope";
  if (a.intensity === b.intensity) return "intensity";
}

export function getModifierBreakdown(game: Game, procedure: string, plan: ProcedurePlan = { scope: "focused", intensity: "balanced" }) {
  const specialist = specialists[game.specialist];
  const focusNode = infrastructureTopologies[game.scenario].nodes.find(node => node.id === game.focusedNode);
  // A run of failed rolls is variance, not a misreading, and an operation decided
  // by it teaches nothing. The bonus is read from the player's own turn record, is
  // shown in the preview like any other part, and clears the moment one lands.
  let consecutiveFailures = 0;
  for (let index = game.turns.length - 1; index >= 0 && !game.turns[index].success; index--) consecutiveFailures++;
  const parts: ModifierPart[] = [
    { label: ruleMsg("part.established"), value: game.established.includes(procedure) ? 2 : 0, detail: ruleMsg("rules.thisEvidenceSource") },
    game.hypothesis && hypothesisSources(game, game.hypothesis).includes(procedure) && unpromptedRevision(game)
      ? { label: ruleMsg("part.ownSource"), value: 0, suppressed: true, detail: ruleMsg("rules.revisedWithoutEvidence") }
      : { label: ruleMsg("part.ownSource"), value: ownSourceBonus(game, procedure), detail: ruleMsg("rules.oneOfThe") },
    { label: carriedLabel(game.nextModifierSources, game.nextModifier), value: game.nextModifier, shown: game.nextModifierSources.length > 0, sources: game.nextModifierSources, detail: ruleMsg("rules.setUpBy") },
    { label: ruleMsg("part.afterFailures"), value: consecutiveFailures >= 2 ? 2 : 0, detail: ruleMsg("rules.theLastProcedures", { consecutiveFailures }) },
    specialist.procedures.includes(procedure as never) && game.specialistFatigue >= SPECIALIST_EXHAUSTED_AT
      ? { label: ruleMsg("part.specialist"), value: 0, suppressed: true, detail: ruleMsg("rules.worksThisSource", { specialistTitle: specialist.title, specialistFatigue: game.specialistFatigue }) }
      : { label: ruleMsg("part.specialist"), value: specialist.procedures.includes(procedure as never) ? 1 : 0, detail: ruleMsg("rules.worksThisSource2", { specialistTitle: specialist.title }) },
    { label: ruleMsg("part.mapFocus"), value: focusNode?.procedures.includes(procedure) ? 1 : 0, detail: focusNode ? ruleMsg("rules.mapFocusOn", { node: focusNode.label }) : ruleMsg("rules.mapFocus") },
    { label: ref(`procedureScopes.${plan.scope}.title`), value: procedureScopes[plan.scope].modifier, detail: lit(procedureScopes[plan.scope].description) },
    { label: ref(`procedureIntensities.${plan.intensity}.title`), value: procedureIntensities[plan.intensity].modifier, detail: lit(procedureIntensities[plan.intensity].description) },
    { label: ruleMsg("part.expert"), value: game.mode === "expert" ? -1 : 0, detail: ruleMsg("rules.expertOperationsResolve") },
  ];
  const axis = anticipatedPlan(game);
  if (axis) {
    const repeat = game.turns.at(-1)!.plan[axis] === plan[axis];
    const signal = lit(getAdversaryProfile(game).unverifiedSignal);
    parts.push({
      label: repeat ? ruleMsg("part.anticipated") : ruleMsg("part.countered"),
      value: repeat ? -1 : 1,
      detail: axis === "scope" ? ruleMsg("rules.scopeBait", { signal }) : ruleMsg("rules.intensityBait", { signal }),
    });
  }
  return { parts, adaptation: axis ? parts.at(-1) : undefined, total: parts.reduce((sum, part) => sum + part.value, 0) };
}

export const stageOf = (id: string) => attacks.find(attack => attack.id === id)?.stage ?? -1;

// The stage a Crisis re-route changes: the first unconfirmed stage after the one
// under test, or none when only one is left. It follows from which stages are
// confirmed, so a read can tell which stage changed without the chain.
export function crisisRerouteTarget(confirmedStages: Set<number>) {
  return [0, 1, 2, 3].filter(index => !confirmedStages.has(index))[1] ?? null;
}

export const terminal = (status: GameStatus) => status === "won" || status === "lost" || status === "exercise";

// A terminated operation holds no blocking state. Every end-state check routes
// through here, so the interface can never be left asking for a decision the
// engine would refuse.
// Whether any meter has reached the limit that ends an operation. Every transition
// that moves a meter asks this, so none can leave one at its limit while play
// continues.
export function breached(g: Game) {
  return g.impact >= 100 || g.continuity <= 0 || g.sectorHealth <= 0 || g.objectiveProgress >= 100;
}

// One narrative for every failed roll the grace did not absorb. A failed check
// settles nothing about the reading, and the words must not say otherwise.
export const FAILED_CHECK: Message = ruleMsg("turn.failed");

export function settle(g: Game, status: GameStatus): Game {
  g.status = status;
  if (terminal(status)) {
    g.pendingDecision = null;
    g.pendingCommand = null;
    g.pendingSetPiece = null;
  }
  return g;
}
