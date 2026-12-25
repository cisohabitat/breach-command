import { parallelCost, parallelCount, validOrder } from "../parallel.ts";
// Every change to an operation. Each takes a Game and returns a new one.
import { attacks, procedures, scenarios, difficulties, hypotheses, scenarioDynamics, attackVector, randomInt, type Difficulty, type HypothesisId } from "../game.ts";
import { runsOperationalTechnology } from "../scenarios.ts";
import { objectiveForScenario, procedureIntensities, procedureScopes, sectorSystems, specialists, type AdversaryObjectiveId, type ProcedurePlan } from "../command-systems.ts";
import { type SetPieceId, infrastructureTopologies, seededRoll, setPieceById, setPieceFor } from "../phase8.ts";
import { objectiveTheory } from "../phase9.ts";
import { CHALLENGE_VERSION } from "../challenge.ts";
import { commandEvents, decisionChoices, decisionLanguageFor, decisionTitles, injects, scenarioProfiles } from "./content.ts";
import { type CarriedSource, type CommandEventId, type DecisionChoice, type EvidenceItem, type Game, type GameSetup, type MapAction, type NodePosture, type ResponsePhase, type SetPieceChoice, type TurnInject } from "./types.ts";
import { scopedMsg, type Message } from "../i18n/message.ts";
import { words } from "./words.ts";
import { evidenceRecordLink, newCorroboration } from "../evidence-assessment.ts";
import { FAILED_CHECK, availableIn, breached, clamp, cooldownWindow, crisisRerouteTarget, getAdversaryProfile, getMapActionEffect, getModifierBreakdown, carryModifier, responseFit, responseRisk, responseOptionScore, decisionRollShift, ownSourceBonus, proceduresFor, responseOptionsFor, settle, shuffle, stageOf, SPECIALIST_EXHAUSTED_AT } from "./rules.ts";

const transitionMsg = scopedMsg("engine");
const rationaleMsg = scopedMsg("engine.rationale");
const correlationMsg = scopedMsg("engine.correlation");

function turnMovement(before: Game, after: Game, changes: Record<"turn" | "plan" | "discovery" | "incident" | "specialist", import("./types.ts").MeterValues>): import("./types.ts").TurnMovement {
  const values = (game: Game) => ({ impact: game.impact, continuity: game.continuity, sector: game.sectorHealth, objective: game.objectiveProgress });
  const start = values(before), end = values(after);
  const parts = (Object.keys(changes) as (keyof typeof changes)[]).map(kind => ({ kind, changes: changes[kind] }));
  const limits = { impact: 0, continuity: 0, sector: 0, objective: 0 };
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) limits[key] = end[key] - start[key] - parts.reduce((sum, part) => sum + part.changes[key], 0);
  const all = [...parts, { kind: "limits" as const, changes: limits }];
  // JSON has one zero. Normalise arithmetic -0 before recording so a save
  // round-trip preserves the calculation exactly.
  for (const part of all) for (const key of Object.keys(limits) as (keyof typeof limits)[]) if (part.changes[key] === 0) part.changes[key] = 0;
  return { before: start, after: end, parts: all.filter(part => Object.values(part.changes).some(value => value !== 0)) };
}

// Where the bonus or penalty waiting for the next roll came from, so the roll
// can name it: "Since your last roll +2" covered a monitored node, an inject and
// a decision alike. Two different sources read as several.

// A change to the next roll joins what is already carried, each source with its
// own share, so "Monitored Access boundary +2; Inject: Hard going −2,
// together" sits beside a 0 and still explains it (carriedLabel words it).
// Netting to zero once dropped the label, and with it the part: a map action
// looked wasted. A lone source that has netted to zero gives way to the new one.
function carriedSource(before: number, sources: CarriedSource[], after: number, source: Message, change = after - before): CarriedSource[] {
  if (change === 0) return sources;
  if (!sources.length || (before === 0 && sources.length === 1)) return after === 0 ? [] : [{ source, change }];
  const listed = sources.length === 1 ? [{ source: sources[0].source, change: before }] : sources;
  return [...listed, { source, change }];
}

// Cards the campaign drew lately go to the bottom of the deck, the longest ago
// first, and the rest keep their shuffled order. A critical roll reaches for
// the first card of its valence, so once a valence's fresh cards are spent the
// next is the one met longest ago: over a campaign each valence becomes a
// round robin. Kept in shuffled order, the bottom often handed back the card
// drawn last, and an act met an inject twice in 13 per cent of campaigns.
function recentLast(deck: number[], idOf: (index: number) => string, recent: string[]) {
  return [...deck.filter(index => !recent.includes(idOf(index))), ...deck.filter(index => recent.includes(idOf(index))).sort((a, b) => recent.indexOf(idOf(a)) - recent.indexOf(idOf(b)))];
}

// Fictional action records are incident facts, revealed only with a finding.
// Their direct initiating references can branch or skip a stage; stage/route
// adjacency never supplies a link. This uses no gameplay random draws.
function traceFor(game: Game, attackId: string) {
  if (game.comparisonVersion !== 2) return undefined;
  const stage = attacks.find(attack => attack.id === attackId)!.stage;
  let hash = 2166136261;
  const mix = (text: string) => { for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0; };
  mix(`${game.scenario}:${game.seed}:${game.variant.id}`);
  const prefix = hash.toString(36).toUpperCase();
  const record = (index: number) => `${prefix}-${index + 1}`;
  mix(attackId);
  const parent = hash % (stage + 1);
  return { record: record(stage), parent: parent < stage ? record(parent) : `${prefix}-X${stage + 1}` };
}

export function newGame(scenario: number, difficulty: Difficulty = "operational", random = (max: number) => randomInt(max), setup: GameSetup = {}): Game {
  if (!Number.isInteger(scenario) || !scenarios[scenario]) throw new Error("Unknown incident");
  if (!difficulties[difficulty]) throw new Error("Unknown difficulty");
  const profiles = scenarioProfiles[scenario];
  const mode = setup.mode ?? "campaign";
  const specialist = setup.specialist ?? "hunter";
  const campaignTier = Math.max(0, Math.min(3, setup.campaignTier ?? 0));
  const campaignReadiness = mode === "campaign" ? setup.readiness ?? 50 : 50;
  const campaignTrust = mode === "campaign" ? setup.leadershipTrust ?? 50 : 50;
  // Unresolved access is the campaign's memory: the actor did not start from
  // nothing this time. It costs pressure, objective progress and, past three
  // threads, opening tempo.
  const threads = mode === "campaign" ? Math.min(5, Math.max(0, setup.unresolvedThreads ?? 0)) : 0;
  const turnLimit = Math.max(5, difficulties[difficulty].maxTurns - (mode === "ironman" ? 1 : 0) + (campaignReadiness >= 75 ? 1 : 0) - (mode === "campaign" && campaignReadiness < 30 ? 1 : 0));
  // A campaign remembers the events and injects of its last few operations so
  // an act does not meet the same beat twice. A reproducible operation ignores
  // it: the same code has to play the same incident on any device.
  const remembered = setup.seed == null ? { commands: setup.recentCommands ?? [], injects: setup.recentInjects ?? [], crises: setup.recentCrises ?? [] } : { commands: [], injects: [], crises: [] };
  const variant = setup.variant ?? { id: `${scenario}-0`, title: transitionMsg("variant.standardTitle"), briefing: transitionMsg("variant.standardBriefing"), modifier: transitionMsg("variant.standardModifier"), impact: 0, continuity: 0, objective: 0 };
  const campaignRoute = setup.campaignRoute ?? "common-ground";
  const routeImpact = mode === "campaign" && campaignRoute === "breakwater" ? -4 : 0;
  const routeContinuity = mode !== "campaign" ? 0 : campaignRoute === "breakwater" ? -4 : campaignRoute === "common-ground" ? 3 : 0;
  const routeObjective = mode === "campaign" && campaignRoute === "watchtower" ? 5 : 0;
  const handover = mode === "campaign" && setup.seed == null ? setup.handover : undefined;
  const startingImpact = difficulties[difficulty].startImpact + (mode === "escalation" ? 12 : 0) - (campaignTier >= 2 ? 5 : 0) + threads * 2 + (campaignTrust < 35 ? 5 : campaignTrust >= 75 ? -3 : 0) + variant.impact + routeImpact;
  const startingContinuity = 100 + (campaignTier >= 3 ? 5 : 0) + (campaignReadiness >= 60 ? 3 : campaignReadiness < 30 ? -5 : 0) + variant.continuity + routeContinuity;
  // Service starts at full, so every bonus to it was clamped away unless a
  // penalty came first. What would rise above full lowers starting impact.
  const legacyRules = setup.rulesVersion === 1;
  const continuitySurplus = legacyRules ? 0 : Math.max(0, startingContinuity - 100);
  return {
    scenario,
    comparisonVersion: 2,
    scoringVersion: 2,
    ...(legacyRules ? {} : { rulesVersion: 2 as const, recoveryRules: 1 as const, adaptiveRules: 1 as const }),
    ...(setup.seed == null ? {} : { challengeVersion: CHALLENGE_VERSION }),
    difficulty,
    chain: scenarios[scenario].choices.map(options => options[random(options.length)]),
    revealed: [],
    established: shuffle(procedures.map(p => p.id), random).slice(0, campaignTier >= 3 ? 6 : campaignTier >= 1 ? 5 : 4),
    lastUsed: {},
    turns: [],
    failures: 0,
    nextModifier: 0,
    nextModifierSources: [],
    injectDeck: recentLast(shuffle(injects.map((_, i) => i), random), index => injects[index].id, remembered.injects),
    status: "playing",
    impact: clamp(Math.max(0, startingImpact - continuitySurplus) + (handover === "inspection" ? 4 : 0)),
    continuity: clamp(Math.min(100, startingContinuity) - (handover === "backlog" ? 6 : 0)),
    pendingDecision: null,
    decisions: [],
    responseChoices: [],
    responseScore: 0,
    hypothesis: null,
    hypothesisHistory: [],
    adversaryTempo: Math.min(3, (difficulty === "crisis" || mode === "escalation" ? 1 : 0) + (threads >= 3 ? 1 : 0)),
    adversaryEvent: null,
    adversaryProfile: profiles[random(profiles.length)],
    adversaryMemory: { procedureCounts: {}, observeChoices: 0, actChoices: 0, hypothesisChanges: 0 },
    pendingCommand: null,
    commandHistory: [],
    recentCommands: remembered.commands.filter((id): id is CommandEventId => id in commandEvents),
    recentCrises: remembered.crises.filter((id): id is SetPieceId => /^sector-\d+(-[bc])?$/.test(id)),
    mode,
    turnLimit,
    specialist,
    specialistFatigue: Math.max(0, setup.inheritedFatigue ?? 0),
    sectorHealth: mode === "escalation" ? 88 : 100,
    sectorHistory: [],
    objective: objectiveForScenario(scenario, random(2)),
    objectiveProgress: clamp((mode === "escalation" ? 18 : 5) + (difficulty === "crisis" ? 8 : 0) + threads * 3 + variant.objective + routeObjective + (handover === "reentry" ? 5 : 0)),
    campaignTier,
    focusedNode: infrastructureTopologies[scenario].nodes[1].id,
    evidence: [],
    correlations: [],
    pendingSetPiece: null,
    setPieceHistory: [],
    campaignDoctrine: setup.doctrine ?? "balanced",
    campaignRoute,
    variant,
    caseTheory: null,
    caseTheoryHistory: [],
    nodePosture: Object.fromEntries(infrastructureTopologies[scenario].nodes.map(node => [node.id, "normal" as NodePosture])),
    mapActionsRemaining: Math.max(1, 3 - (mode === "expert" ? 1 : 0) - (difficulty === "crisis" ? 1 : 0) + (campaignTier >= 2 ? 1 : 0) - (mode === "campaign" && campaignTrust < 35 ? 1 : 0)),
    graceRemaining: campaignTier >= 2 ? 1 : 0,
    mapHistory: [],
    ...(mode === "parallel" ? { parallelId: random(parallelCount) } : {}),
    seed: typeof setup.seed === "number" && Number.isFinite(setup.seed) ? setup.seed : null,
  };
}

export function setHypothesis(game: Game, id: HypothesisId): Game {
  if (game.status !== "playing" || game.pendingDecision) throw new Error("The hypothesis cannot be changed now.");
  if (game.pendingCommand) throw new Error("Resolve the command event first.");
  if (game.pendingSetPiece) throw new Error("Resolve the sector decision first.");
  if (!hypotheses.some(h => h.id === id)) throw new Error("Unknown hypothesis.");
  if (game.hypothesis === id) return game;
  const turn = game.turns.length + 1;
  const hypothesisHistory = game.hypothesisHistory.filter(entry => entry.turn !== turn);
  hypothesisHistory.push({ turn, id });
  return { ...game, hypothesis: id, hypothesisHistory, adversaryMemory: { ...game.adversaryMemory, hypothesisChanges: game.adversaryMemory.hypothesisChanges + (game.hypothesis ? 1 : 0) } };
}

export function setInfrastructureFocus(game: Game, nodeId: string): Game {
  if (game.status !== "playing" || game.pendingDecision || game.pendingCommand || game.pendingSetPiece) throw new Error("Infrastructure focus cannot be changed now.");
  if (!infrastructureTopologies[game.scenario].nodes.some(node => node.id === nodeId)) throw new Error("Unknown infrastructure node.");
  return { ...game, focusedNode: nodeId };
}

export function resolveMapAction(game: Game, nodeId: string, action: MapAction): Game {
  if (game.status !== "playing") throw new Error("Infrastructure action is not available now.");
  if (game.pendingDecision || game.pendingCommand || game.pendingSetPiece) throw new Error("Resolve the current decision first.");
  const topology = infrastructureTopologies[game.scenario];
  const node = topology.nodes.find(item => item.id === nodeId);
  if (!node) throw new Error("Unknown infrastructure node.");
  if (game.mapActionsRemaining <= 0) throw new Error("No infrastructure actions remain.");
  if (game.nodePosture[nodeId] === "isolated") throw new Error("This node is already isolated.");
  if (action === "monitor" && game.nodePosture[nodeId] === "monitored") throw new Error("This node is already monitored.");
  const change = getMapActionEffect(game, nodeId, action);
  const effect = action === "monitor"
    ? transitionMsg("map.monitor", { node: words.node(game.scenario, nodeId) })
    : transitionMsg("map.isolate", { node: words.node(game.scenario, nodeId), rule: words.criticalRule(game.scenario) });
  const g: Game = {
    ...game,
    focusedNode: nodeId,
    nodePosture: { ...game.nodePosture, [nodeId]: action === "monitor" ? "monitored" : "isolated" },
    mapActionsRemaining: game.mapActionsRemaining - 1,
    mapHistory: [...game.mapHistory, { node: nodeId, action, turn: game.turns.length, effect }],
    nextModifier: carryModifier(game.nextModifier, change.modifier),
    nextModifierSources: carriedSource(game.nextModifier, game.nextModifierSources, carryModifier(game.nextModifier, change.modifier), transitionMsg("source.monitored", { node: words.node(game.scenario, nodeId) }), change.modifier),
    impact: clamp(game.impact + change.impact),
    continuity: clamp(game.continuity + change.continuity),
    sectorHealth: clamp(game.sectorHealth + change.sector),
    objectiveProgress: clamp(game.objectiveProgress + change.objective),
  };
  return breached(g) ? settle(g, "lost") : g;
}

export function setCaseTheory(game: Game, objective: AdversaryObjectiveId): Game {
  if (game.status !== "playing" || game.pendingDecision || game.pendingCommand || game.pendingSetPiece) throw new Error("The case theory cannot be changed now.");
  if (!objectiveTheory[objective]) throw new Error("Unknown case theory.");
  if (game.caseTheory === objective) return game;
  return { ...game, caseTheory: objective, caseTheoryHistory: [...game.caseTheoryHistory, { turn: game.turns.length + 1, objective }] };
}

export function playTurn(game: Game, procedure: string, forcedRoll?: number, plan: ProcedurePlan = { scope: "focused", intensity: "balanced" }): Game {
  if (game.status !== "playing") throw new Error("This investigation has ended.");
  if (game.pendingDecision) throw new Error("Resolve the evidence decision first.");
  if (game.pendingCommand) throw new Error("Resolve the command event first.");
  if (game.pendingSetPiece) throw new Error("Resolve the sector decision first.");
  if (!proceduresFor(game).some(item => item.id === procedure)) throw new Error("Unknown procedure.");
  if (availableIn(game, procedure) > 0) throw new Error("This procedure is cooling down.");

  if (!validOrder(game, plan.parallel)) throw new Error("Invalid parallel order.");
  const raw = forcedRoll ?? (game.seed === null ? randomInt(20) + 1 : seededRoll(game.seed, game.turns.length));
  if (!Number.isInteger(raw) || raw < 1 || raw > 20) throw new Error("Invalid d20 roll.");
  const g: Game = {
    ...game,
    chain: [...game.chain],
    revealed: [...game.revealed],
    established: [...game.established],
    lastUsed: { ...game.lastUsed },
    turns: [...game.turns],
    injectDeck: [...game.injectDeck],
    decisions: [...game.decisions],
    responseChoices: [...game.responseChoices],
    hypothesisHistory: [...game.hypothesisHistory],
    adversaryMemory: { ...game.adversaryMemory, procedureCounts: { ...game.adversaryMemory.procedureCounts } },
    commandHistory: [...game.commandHistory],
    recentCommands: [...game.recentCommands],
    recentCrises: [...game.recentCrises],
    evidence: [...game.evidence],
    correlations: [...game.correlations],
    setPieceHistory: [...game.setPieceHistory],
    caseTheoryHistory: [...game.caseTheoryHistory],
    sectorHistory: [...game.sectorHistory],
    nodePosture: { ...game.nodePosture },
    mapHistory: [...game.mapHistory],
  };
  const config = difficulties[g.difficulty];
  const number = g.turns.length + 1;
  g.adversaryMemory.procedureCounts[procedure] = (g.adversaryMemory.procedureCounts[procedure] ?? 0) + 1;
  const nextHidden = g.chain.find(id => !g.revealed.includes(id));
  const hypothesisTarget = nextHidden ?? null;
  const hypothesisMatched = !!nextHidden && !!g.hypothesis && g.hypothesis === attackVector(nextHidden);
  // Whether this procedure was one of the sources that could have exposed the
  // stage under test, regardless of how the roll landed.
  const discriminating = !!nextHidden && attacks.find(item => item.id === nextHidden)!.detect.includes(procedure);
  const planningBonus = ownSourceBonus(game, procedure);
  // The +1 is the declared reading's, and shown before the roll. The protection
  // below is the hidden route's: re-declaring whichever reading listed the
  // chosen source before every roll once earned it on every failure.
  const protectedFailure = planningBonus > 0 && (g.rulesVersion !== 2 || hypothesisMatched);
  const specialist = specialists[g.specialist];
  const specialistBonus = specialist.procedures.includes(procedure as never) && g.specialistFatigue < SPECIALIST_EXHAUSTED_AT ? 1 : 0;
  const scope = procedureScopes[plan.scope];
  const intensity = procedureIntensities[plan.intensity];
  const focusNode = infrastructureTopologies[g.scenario].nodes.find(node => node.id === g.focusedNode)!;
  // One computation: the modifier the roll resolves with is the one previewed.
  const breakdown = getModifierBreakdown(g, procedure, plan);
  const modifier = breakdown.total;
  const parts = breakdown.parts.filter(part => part.value !== 0 || part.shown).map(part => ({ label: part.label, value: part.value, ...(part.sources?.length ? { sources: part.sources } : {}) }));
  const total = raw + modifier;
  const success = total >= config.threshold;
  g.nextModifier = 0;
  g.nextModifierSources = [];

  const match = success ? g.chain.find(id => !g.revealed.includes(id) && attacks.find(attack => attack.id === id)!.detect.includes(procedure)) : undefined;
  let revealed: string | null = null;
  let narrative: Message = FAILED_CHECK;
  let impactChange = (success ? 3 : 10) + scope.impact + intensity.impact;
  let continuityChange = success ? 0 : -1;
  if (match) {
    revealed = match;
    g.revealed.push(match);
    g.pendingDecision = match;
    impactChange = 1;
    // The node is where collection was focused, not where the technique lives, and
    // saying "Identity audit at the payment gateway" for a mailbox relay reads as
    // the game asserting a location it has not established. Lead with the finding,
    // then attribute the source and the focus for what they are.
    narrative = transitionMsg("turn.found", { evidence: words.attack(match, "evidence"), procedure: words.procedure(procedure, "inSentence"), node: words.node(g.scenario, focusNode.id) });
    g.adversaryTempo = Math.min(3, g.adversaryTempo + 1);
  } else if (success) {
    narrative = transitionMsg("turn.noStage");
    g.adversaryTempo = Math.min(3, g.adversaryTempo + 1);
  } else if (protectedFailure) {
    // A sound action that the dice refused. The route under test was the one
    // predicted and the source was one that hypothesis relies on, so the team
    // keeps its footing: the actor takes no tempo it did not earn, and its
    // objective moves no further than on a success. Reasoning is protected;
    // certainty is not. It is checked before the grace so a failure that was
    // already protected does not spend it.
    //
    // The protection is the player's to earn, not to be told about: whether it
    // applied depends on the hidden route, so this reads exactly as an ordinary
    // failure does. Saying "the route under test was the right one" handed over
    // the answer, and so would any wording that differed.
    narrative = FAILED_CHECK;
  } else if (g.graceRemaining > 0) {
    // Rapid coordination absorbs the first unlucky action of the operation. The
    // team reorients on its own time rather than the adversary's.
    g.graceRemaining -= 1;
    narrative = transitionMsg("turn.graceAbsorbed");
  } else {
    narrative = FAILED_CHECK;
    g.adversaryTempo = Math.min(3, g.adversaryTempo + 1);
  }
  if (success) {
    const evidenceTitle = revealed ? transitionMsg("evidence.stageTitle", { attack: words.attack(revealed, "title") }) : transitionMsg("evidence.emptyTitle", { source: words.procedure(procedure) });
    g.evidence.push({
      id: `E${number}-${procedure}`,
      turn: number,
      title: evidenceTitle,
      source: words.procedure(procedure),
      system: words.node(g.scenario, focusNode.id),
      confidence: revealed || plan.intensity === "exhaustive" ? "HIGH" : "MODERATE",
      supports: revealed,
      ...(revealed ? { trace: traceFor(g, revealed) } : {}),
      detail: revealed ? words.attack(revealed, "evidence") : transitionMsg("evidence.noStageDetail", { node: words.node(g.scenario, focusNode.id) }),
    });
  }

  g.lastUsed[procedure] = number + intensity.cooldown;
  if (specialistBonus) g.specialistFatigue = Math.min(6, g.specialistFatigue + (plan.intensity === "exhaustive" ? 2 : 1));
  g.failures = success ? 0 : g.failures + 1;
  let inject: TurnInject | null = null;
  let injectReveal: string | null = null;
  let exerciseEnd = false;
  const reason = raw === 1 ? transitionMsg("inject.natural1") : raw === 20 ? transitionMsg("inject.natural20") : g.failures >= 3 ? transitionMsg("inject.threeFailed") : null;
  // A natural 20 may also land the authorised stand-down, which is neutral: it
  // is a conclusion the investigation has earned, not a punishment. Excluding it
  // here is what dropped the exercise ending from six per cent of operations to
  // one when the valence rule first went in.
  // The neutral cards that are trades sit outside both: a 20 reaches the
  // stand-down, and a trade's cost on a 20 or its gift on a 1 would contradict
  // the roll.
  const wanted = raw === 20 ? ["good", "neutral"] : raw === 1 ? ["bad"] : null;
  const reaches = (item: number) => wanted!.includes(injects[item].valence) && (injects[item].valence !== "neutral" || injects[item].effect === "end");
  // The deck stays shuffled and each card is still drawn once; a critical roll
  // reaches past cards of the wrong valence rather than reshuffling. If none of
  // the wanted kind is left, a critical roll draws nothing rather than take the
  // next card, which would be a penalty on a 20 or a gift on a 1.
  // A run of failed rolls still draws from the whole deck, except the authorised
  // stand-down: it ended a newcomer's operation twice in two games at the climax,
  // under a banner saying the investigation had earned it after three misses.
  // The stand-down is reached on a natural 20, where "earned" is true.
  const position = !reason || !g.injectDeck.length ? -1 : wanted ? g.injectDeck.findIndex(reaches) : g.injectDeck.findIndex(item => injects[item].effect !== "end");
  if (reason && position >= 0) {
    const index = g.injectDeck.splice(position, 1)[0];
    const card = injects[index];
    inject = { id: card.id, reason };
    if (g.failures >= 3) g.failures = 0;
    if (card.effect === "bonus" || card.effect === "penalty") {
      const before = g.nextModifier;
      const shift = card.effect === "bonus" ? 2 : -2;
      g.nextModifier = carryModifier(before, shift);
      g.nextModifierSources = carriedSource(before, g.nextModifierSources, g.nextModifier, transitionMsg("source.inject", { inject: words.inject(card.id) }), shift);
      if (card.effect === "penalty") impactChange += 6;
    }
    if (card.effect === "adjust") {
      if (card.shift) {
        const before = g.nextModifier;
        g.nextModifier = carryModifier(before, card.shift);
        g.nextModifierSources = carriedSource(before, g.nextModifierSources, g.nextModifier, transitionMsg("source.inject", { inject: words.inject(card.id) }), card.shift);
      }
      impactChange += card.impact ?? 0;
      continuityChange += card.continuity ?? 0;
      g.adversaryTempo = Math.max(0, Math.min(3, g.adversaryTempo + (card.tempo ?? 0)));
    }
    if (card.effect === "pressure") impactChange += 8;
    if (card.effect === "relief") impactChange -= 8;
    if (card.effect === "restore") {
      const cooling = Object.keys(g.lastUsed).filter(id => g.lastUsed[id] + cooldownWindow(g) > number + 1).sort((a, b) => g.lastUsed[a] - g.lastUsed[b]);
      if (cooling.length) {
        delete g.lastUsed[cooling[0]];
        inject.effectLabel = transitionMsg("inject.availableAgain", { procedure: words.procedure(cooling[0]) });
      } else inject.effectLabel = transitionMsg("inject.noneCooling");
    }
    if (card.effect === "reveal") {
      injectReveal = g.chain.find(id => !g.revealed.includes(id)) ?? null;
      if (injectReveal) {
        g.revealed.push(injectReveal);
        g.pendingDecision = g.pendingDecision ?? injectReveal;
        inject.effectLabel = transitionMsg("inject.additionalDiscovery", { attack: words.attack(injectReveal, "title") });
      } else inject.effectLabel = transitionMsg("inject.allRevealed");
    }
    if (injectReveal) {
      // A stage revealed by the partner used to leave nothing in the evidence
      // workspace, so a player could hold four confirmed stages and be unable to
      // correlate one of them. The finding is recorded like any other, attributed
      // to where it came from.
      g.evidence.push({
        id: `E${number}-partner`,
        turn: number,
        title: transitionMsg("evidence.stageTitle", { attack: words.attack(injectReveal, "title") }),
        source: transitionMsg("evidence.partner"),
        system: words.node(g.scenario, focusNode.id),
        confidence: "HIGH",
        supports: injectReveal,
        trace: traceFor(g, injectReveal),
        detail: words.attack(injectReveal, "evidence"),
      });
    }
    if (card.effect === "end") {
      // Standing an operation down as an authorised exercise is a conclusion the
      // investigation reaches, not one it is handed. Below two confirmed stages
      // there is not enough attributed behaviour to support that call, so the
      // controller clears only part of the activity and the operation continues.
      if (g.revealed.length >= 4) {
        // The chain was completed on this same turn, so there is nothing left to
        // stand down: the response goes ahead and the card only eases pressure.
        impactChange -= 8;
        inject.effectLabel = transitionMsg("inject.authorisedChainDone");
      } else if (g.revealed.length >= 2) exerciseEnd = true;
      else {
        impactChange -= 8;
        inject.effectLabel = transitionMsg("inject.authorisedContinues");
      }
    }
  }

  let adversaryEvent: Message | null = null;
  const profile = getAdversaryProfile(g);
  const cadence = Math.max(2, profile.cadence - (g.difficulty === "crisis" ? 1 : 0));
  if (number % cadence === 0 && g.revealed.length < 4) {
    const dynamics = scenarioDynamics[g.scenario];
    const eventIndex = Math.min(dynamics.escalations.length - 1, Math.floor(number / cadence) - 1);
    adversaryEvent = words.escalation(g.scenario, eventIndex);
    impactChange += profile.pressure + g.adversaryTempo * 2;
    continuityChange -= 2 + g.adversaryTempo;
    g.adversaryEvent = adversaryEvent;
    if (g.difficulty === "crisis" && g.revealed.length < 4) {
      // Crisis re-routes ahead of the investigation: the first unconfirmed stage
      // after the one under test. Re-routing the stage under test threw away
      // everything the player had ruled out about it every two or three turns,
      // which left sound reasoning worth two points at Crisis against eight
      // without the re-route; a player who never revised lost nothing either way.
      const target = crisisRerouteTarget(new Set(g.revealed.map(stageOf)));
      const adaptation = target !== null ? selectAdaptation(g, target, g.chain[target]) : null;
      if (adaptation && target !== null) {
        g.chain[target] = adaptation.id;
        adversaryEvent = transitionMsg("adversary.withReaction", { event: adversaryEvent, reaction: g.comparisonVersion === 2 ? transitionMsg("adversary.investigationReaction") : words.reaction(g.scenario) });
        g.adversaryEvent = adversaryEvent;
      }
    }
  }
  const sector = sectorSystems[g.scenario];
  const protection = g.specialist === "continuity" ? 3 : g.specialist === "ot" && runsOperationalTechnology(g.scenario) ? 3 : 0;
  const identityLed = procedure === "identity" || procedure === "cloud";
  const boundarySuccess = success && ["network", "firewall", "dns"].includes(procedure);
  let sectorSpecific = 0;
  let objectiveSpecific = 0;
  if (g.adversaryProfile === "ghost" && (g.adversaryMemory.procedureCounts[procedure] ?? 0) > 1) impactChange += 3;
  if (g.adversaryProfile === "raider" && number % 2 === 0 && !revealed) objectiveSpecific += 4;
  if (g.adversaryProfile === "broker" && plan.scope === "enterprise") sectorSpecific -= 2;
  if (g.adversaryProfile === "ledger" && (!g.caseTheory || plan.intensity === "rapid")) objectiveSpecific += 3;
  if (g.adversaryProfile === "sentinel" && !revealed) sectorSpecific -= 2;
  if (g.adversaryProfile === "lantern" && number >= 3 && !g.mapHistory.length) objectiveSpecific += 3;
  if (g.adversaryProfile === "choir" && g.revealed.length >= 2 && !g.correlations.length) objectiveSpecific += 3;
  if (g.adversaryProfile === "ember" && g.continuity < 60) impactChange += 3;
  if (plan.intensity === "exhaustive") continuityChange -= sector.exhaustiveContinuity;
  const scopeSector = plan.scope === "enterprise" ? -sector.enterpriseBias : -sector.focusedBias;
  // Training erodes the sector margin a point a turn more slowly. With the
  // longer window it ended more than a third of the Bot Commander's Training
  // losses, on a meter a beginner is the least likely to be watching.
  const trainingRelief = g.difficulty === "training" ? 1 : 0;
  const sectorChange = Math.min(5, Math.max(-14, -(sector.baseLoss - trainingRelief + g.adversaryTempo * sector.tempoWeight + (success ? 0 : sector.failureCost) + (identityLed ? sector.exposureBias : 0) + (number >= 4 ? sector.lateBias : 0)) + (revealed ? sector.revealRelief : 0) + (boundarySuccess ? sector.boundaryRelief : 0) + protection + scopeSector + sectorSpecific + (g.specialist === "communications" ? sector.commsRecovery : 0)));
  const objectiveChange = Math.max(1, 6 + g.adversaryTempo * 3 + (success || protectedFailure ? 0 : 4) - (revealed ? 6 : 0) + scope.objective + objectiveSpecific + (g.difficulty === "crisis" ? 2 : g.difficulty === "training" ? -2 : 0) + (plan.scope === "enterprise" ? sector.enterpriseObjective : 0));
  g.sectorHealth = clamp(g.sectorHealth + sectorChange);
  g.sectorHistory.push(g.sectorHealth);
  g.objectiveProgress = clamp(g.objectiveProgress + objectiveChange);
  if (g.specialist === "communications") impactChange -= 2;
  if (plan.parallel) {
    const cost = parallelCost(game, plan.parallel);
    impactChange += cost.impact;
    continuityChange += cost.continuity;
  }
  g.impact = clamp(g.impact + impactChange);
  g.continuity = clamp(g.continuity + continuityChange);
  const movement = g.scoringVersion === 2 ? turnMovement(game, g, {
    turn: { impact: success ? 3 : 10, continuity: success ? 0 : -1,
      sector: -(sector.baseLoss - trainingRelief + g.adversaryTempo * sector.tempoWeight + (success ? 0 : sector.failureCost) + (identityLed ? sector.exposureBias : 0) + (number >= 4 ? sector.lateBias : 0)),
      objective: 6 + g.adversaryTempo * 3 + (success || protectedFailure ? 0 : 4) + (g.difficulty === "crisis" ? 2 : g.difficulty === "training" ? -2 : 0) },
    plan: { impact: scope.impact + intensity.impact, continuity: plan.intensity === "exhaustive" ? -sector.exhaustiveContinuity : 0, sector: scopeSector, objective: scope.objective + (plan.scope === "enterprise" ? sector.enterpriseObjective : 0) },
    discovery: { impact: revealed ? 1 - (success ? 3 : 10) - scope.impact - intensity.impact : 0, continuity: 0, sector: (revealed ? sector.revealRelief : 0) + (boundarySuccess ? sector.boundaryRelief : 0), objective: revealed ? -6 : 0 },
    specialist: { impact: g.specialist === "communications" ? -2 : 0, continuity: 0, sector: protection + (g.specialist === "communications" ? sector.commsRecovery : 0), objective: 0 },
    incident: { impact: impactChange - (revealed ? 1 : (success ? 3 : 10) + scope.impact + intensity.impact) + (g.specialist === "communications" ? 2 : 0), continuity: continuityChange - (success ? 0 : -1) + (plan.intensity === "exhaustive" ? sector.exhaustiveContinuity : 0), sector: sectorSpecific, objective: objectiveSpecific },
  }) : undefined;
  // Reports and saved history describe the movement after the meters' limits.
  if (breakdown.adaptation) {
    const reaction = breakdown.adaptation.value < 0 ? transitionMsg("adversary.predicted") : transitionMsg("adversary.diverted");
    narrative = transitionMsg("adversary.withReaction", { event: narrative, reaction });
  }
  g.turns.push({ ...(movement ? { movement } : {}), number, procedure, raw, modifier, planningBonus, total, success, revealed, narrative, inject, injectReveal, impactChange: g.impact - game.impact, continuityChange: g.continuity - game.continuity, adversaryEvent, hypothesis: g.hypothesis, plan, specialistBonus, parts, sectorChange: g.sectorHealth - game.sectorHealth, objectiveChange: g.objectiveProgress - game.objectiveProgress, hypothesisTarget, hypothesisMatched, discriminating, windfall: !!revealed && revealed !== hypothesisTarget });
  if (breached(g)) settle(g, "lost");
  else if (exerciseEnd) settle(g, "exercise");
  else if (number >= g.turnLimit && g.revealed.length < 4) settle(g, "lost");
  else if (!g.pendingDecision && number === 2 && g.revealed.length < 4) g.pendingSetPiece = setPieceFor(g.scenario, g.variant.id, g.recentCrises).id;
  else if (!g.pendingDecision && number % 3 === 0 && g.revealed.length < 4) g.pendingCommand = nextCommandEvent(g, number);
  return g;
}

function nextCommandEvent(g: Game, number: number): CommandEventId {
  // Events fire every third turn, and with three of them the index stepped by
  // the deck's own length: most operations met the same event every time. An
  // event the operation has not met comes first, in the same fixed order.
  const ids = Object.keys(commandEvents) as CommandEventId[];
  const start = commandEventStart(g.scenario, number, g.adversaryTempo, ids.length);
  const order = ids.map((_, index) => ids[(start + index) % ids.length]);
  // Then one the campaign has not met lately, and among those it has, the
  // longest ago.
  const met = new Set(g.commandHistory.map(record => record.event));
  const rank = (id: CommandEventId) => met.has(id) ? 1000 : g.recentCommands.includes(id) ? 100 + g.recentCommands.indexOf(id) : 0;
  return [...order].sort((a, b) => rank(a) - rank(b))[0];
}

// Where an operation's search for an event begins: the case, the turn and the
// adversary's pace. Each case starts nine places on from the last, so the
// starts reach every event in the table; stepping by one, a table of
// twenty-six left eight events no single operation could meet first.
export function commandEventStart(scenario: number, turn: number, tempo: number, count: number) {
  return (scenario * 9 + turn + tempo) % count;
}

export function selectAdaptation(game: Game, stage: number, current: string) {
  const choices = scenarios[game.scenario].choices[stage].filter(id => id !== current);
  if (!choices.length) return null;
  const recentProcedures = game.turns.slice(-3).map(turn => turn.procedure);
  const profile = getAdversaryProfile(game);
  const ranked = choices.map(id => {
    const attack = attacks.find(item => item.id === id)!;
    const vectorRank = profile.preferredVectors.indexOf(attackVector(id));
    const exposure = attack.detect.reduce((sum, source) => sum + (recentProcedures.includes(source) ? 2 : 0) + (game.adversaryMemory.procedureCounts[source] ?? 0), 0);
    const choiceBias = game.adversaryMemory.actChoices > game.adversaryMemory.observeChoices ? 2 : 0;
    return { id, score: (4 - Math.max(0, vectorRank)) * 2 - exposure * 2 + choiceBias };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const chosen = ranked[0].id;
  return {
    id: chosen,
    reason: transitionMsg("adaptation.reason", { profile: words.profile(game.adversaryProfile), attack: words.attack(chosen, "title") }),
  };
}

export function decisionRationale(choice: DecisionChoice, highPressure: boolean, bindingSector: boolean, bindingContinuity: boolean): Message {
  switch (choice) {
    case "observe": return rationaleMsg(highPressure ? "observeHigh" : "observeLow");
    case "act": return rationaleMsg(highPressure ? "actHigh" : "actLow");
    case "attribute": return rationaleMsg(highPressure ? "attributeHigh" : "attributeLow");
    case "contain": return rationaleMsg(bindingSector ? "containSector" : highPressure ? "containHigh" : "containLow");
    case "notify": return rationaleMsg(bindingContinuity ? "notifyContinuity" : highPressure ? "notifyHigh" : "notifyLow");
  }
}

export function decisionQuality(game: Game, choice: DecisionChoice, highPressure: boolean) {
  const bindingSector = game.sectorHealth <= 70;
  const bindingContinuity = game.continuity <= 65;
  switch (choice) {
    case "observe": return highPressure ? 2 : 5;
    case "act": return highPressure ? 5 : 3;
    case "attribute": return !highPressure && game.adversaryTempo <= 1 ? 4 : 1;
    case "contain": return bindingSector || highPressure ? 4 : 2;
    case "notify": return bindingContinuity ? 4 : highPressure ? 3 : 2;
  }
}

export function resolveDecision(game: Game, choice: DecisionChoice): Game {
  if (game.status !== "playing" || !game.pendingDecision) throw new Error("No evidence decision is pending.");
  if (!decisionChoices.includes(choice)) throw new Error("Unknown decision.");
  const g: Game = { ...game, chain: [...game.chain], decisions: [...game.decisions], adversaryMemory: { ...game.adversaryMemory } };
  if (choice === "observe") g.adversaryMemory.observeChoices += 1;
  if (choice === "act") g.adversaryMemory.actChoices += 1;
  const stageId = g.pendingDecision!;
  const attack = attacks.find(item => item.id === stageId)!;
  const language = decisionLanguageFor(g.scenario, attack.stage);
  const sector = sectorSystems[g.scenario];
  const highPressure = g.impact >= 55 || g.adversaryTempo >= 2;
  const bindingSector = g.sectorHealth <= 70;
  const bindingContinuity = g.continuity <= 65;
  const quality = decisionQuality(g, choice, highPressure);
  const rationale = decisionRationale(choice, highPressure, bindingSector, bindingContinuity);
  const before = { impact: g.impact, continuity: g.continuity, tempo: g.adversaryTempo, sector: g.sectorHealth, objective: g.objectiveProgress };
  let adaptedFrom: string | null = null;
  let adaptedTo: string | null = null;
  let adaptationReason: Message | null = null;

  switch (choice) {
    case "observe":
      g.nextModifier = carryModifier(g.nextModifier, decisionRollShift.observe);
      g.impact = clamp(g.impact + language.observeCost);
      g.adversaryTempo = Math.min(3, g.adversaryTempo + 1);
      g.objectiveProgress = clamp(g.objectiveProgress + 6);
      // Watching is cheapest where the sector has its own instruments to watch
      // with, and dearest where every hour the actor stays costs the margin.
      g.sectorHealth = clamp(g.sectorHealth + sector.monitoringRecovery - 2);
      break;
    case "act":
      g.nextModifier = carryModifier(g.nextModifier, decisionRollShift.act);
      g.impact = clamp(g.impact + language.actRelief);
      g.continuity = clamp(g.continuity + language.continuityCost);
      g.adversaryTempo = Math.max(0, g.adversaryTempo - 1);
      g.objectiveProgress = clamp(g.objectiveProgress - 8);
      // An intervention costs the sector what its own isolations cost it: two
      // points of business confidence, four of clinical or process margin.
      g.sectorHealth = clamp(g.sectorHealth - sector.containmentCost);
      break;
    case "attribute":
      g.nextModifier = carryModifier(g.nextModifier, decisionRollShift.attribute);
      g.impact = clamp(g.impact + 3);
      g.sectorHealth = clamp(g.sectorHealth - 1);
      g.objectiveProgress = clamp(g.objectiveProgress - 4);
      break;
    case "contain":
      g.nextModifier = carryModifier(g.nextModifier, decisionRollShift.contain);
      g.impact = clamp(g.impact + language.containRelief);
      g.continuity = clamp(g.continuity + language.containCost);
      g.sectorHealth = clamp(g.sectorHealth + 3);
      g.objectiveProgress = clamp(g.objectiveProgress - 6);
      break;
    case "notify":
      g.nextModifier = carryModifier(g.nextModifier, decisionRollShift.notify);
      g.impact = clamp(g.impact + 2);
      g.continuity = clamp(g.continuity + 3);
      g.sectorHealth = clamp(g.sectorHealth - 3);
      g.objectiveProgress = clamp(g.objectiveProgress + 5);
      g.adversaryTempo = Math.min(3, g.adversaryTempo + 1);
      break;
  }
  g.nextModifierSources = carriedSource(game.nextModifier, game.nextModifierSources, g.nextModifier, transitionMsg("source.decision", { title: words.decision(g.scenario, attack.stage, decisionTitles[choice]) }), decisionRollShift[choice]);

  if (choice === "act") {
    const nextStage = Math.min(3, attack.stage + 1);
    const current = g.chain[nextStage];
    if (current && !g.revealed.includes(current)) {
      const adaptation = selectAdaptation(g, nextStage, current);
      if (adaptation) {
        adaptedFrom = current;
        adaptedTo = adaptation.id;
        adaptationReason = adaptation.reason;
        g.chain[nextStage] = adaptation.id;
        g.adversaryEvent = words.reaction(g.scenario);
      }
    }
  }

  g.decisions.push({
    ...(g.scoringVersion === 2 ? { context: { ...before, turn: g.turns.length } } : {}),
    stage: stageId,
    choice,
    title: words.decision(g.scenario, attack.stage, decisionTitles[choice]),
    effect: words.decisionEffect(choice),
    counterfactual: decisionCounterfactual(choice, g.scenario, attack.stage),
    adaptedFrom,
    adaptedTo,
    adaptationReason,
    quality,
    rationale,
    impactChange: g.impact - before.impact,
    continuityChange: g.continuity - before.continuity,
    tempoChange: g.adversaryTempo - before.tempo,
    sectorChange: g.sectorHealth - before.sector,
    objectiveChange: g.objectiveProgress - before.objective,
  });
  // The partner card can disclose a stage on the same turn a procedure found
  // one. Each confirmed stage still gets its own decision, one after another.
  const last = g.turns.at(-1);
  g.pendingDecision = [last?.revealed, last?.injectReveal].find(id => !!id && !g.decisions.some(item => item.stage === id)) ?? null;
  if (breached(g)) settle(g, "lost");
  else if (g.pendingDecision) return g;
  else if (g.revealed.length === 4) g.status = "response";
  else if (g.turns.length === 2 && !g.setPieceHistory.length) g.pendingSetPiece = setPieceFor(g.scenario, g.variant.id, g.recentCrises).id;
  // A turn that found a stage on an event turn owed its decision first; the
  // event waits for it rather than being skipped for the operation.
  else if (g.rulesVersion === 2 && g.turns.length % 3 === 0 && g.turns.length > 0) g.pendingCommand = nextCommandEvent(g, g.turns.length);
  return g;
}

// The road not taken, named in the sector's own wording of it.
export function decisionCounterfactual(choice: DecisionChoice, scenario: number, stage: number): Message {
  const alternative = { observe: "actTitle", act: "observeTitle", attribute: "observeTitle", contain: "actTitle", notify: "attributeTitle" } as const;
  return transitionMsg(`counterfactual.${choice}`, { title: words.decision(scenario, stage, alternative[choice]) });
}

export function resolveCommand(game: Game, choice: "a" | "b"): Game {
  if (game.status !== "playing" || !game.pendingCommand) throw new Error("No command event is pending.");
  const eventId = game.pendingCommand;
  const event = commandEvents[eventId];
  const option = event[choice];
  const g: Game = { ...game, commandHistory: [...game.commandHistory] };
  g.nextModifier = carryModifier(g.nextModifier, option.modifier);
  g.nextModifierSources = carriedSource(game.nextModifier, game.nextModifierSources, g.nextModifier, transitionMsg("source.command", { title: words.command(eventId, choice, "title") }), option.modifier);
  g.impact = clamp(g.impact + option.impact);
  g.continuity = clamp(g.continuity + option.continuity);
  g.adversaryTempo = clamp(g.adversaryTempo + option.tempo, 0, 3);
  const communicationsBonus = g.specialist === "communications" && eventId === "leadership" ? 1 : 0;
  g.commandHistory.push({ event: eventId, choice, title: words.command(eventId, choice, "title"), quality: Math.min(5, option.quality + communicationsBonus), effect: words.command(eventId, choice, "signal") });
  g.pendingCommand = null;
  if (breached(g)) settle(g, "lost");
  return g;
}

export function resolveSetPiece(game: Game, choice: SetPieceChoice): Game {
  if (game.status !== "playing" || !game.pendingSetPiece) throw new Error("No sector decision is pending.");
  const event = setPieceById(game.pendingSetPiece, game.scenario);
  const option = event[choice];
  const g: Game = { ...game, setPieceHistory: [...game.setPieceHistory] };
  g.impact = clamp(g.impact + option.impact);
  g.continuity = clamp(g.continuity + option.continuity);
  g.sectorHealth = clamp(g.sectorHealth + option.sector);
  g.objectiveProgress = clamp(g.objectiveProgress + option.objective);
  g.setPieceHistory.push({ event: event.id, choice, title: words.setPiece(event.id, choice, "title"), quality: option.quality, effect: words.setPiece(event.id, choice, "detail") });
  g.pendingSetPiece = null;
  if (breached(g)) settle(g, "lost");
  return g;
}

export function correlateEvidence(game: Game, evidenceIds: [string, string], assessment: "causal" | "coincidental" = "causal"): Game {
  if (game.status !== "playing" || game.pendingDecision || game.pendingCommand || game.pendingSetPiece) throw new Error("Evidence cannot be correlated during a pending decision.");
  if (evidenceIds[0] === evidenceIds[1]) throw new Error("Choose two different findings.");
  if (game.correlations.some(record => record.evidence.every(id => evidenceIds.includes(id)))) throw new Error("These findings are already correlated.");
  const items = evidenceIds.map(id => game.evidence.find(item => item.id === id));
  if (items.some(item => !item)) throw new Error("Unknown evidence finding.");
  const [first, second] = items as [EvidenceItem, EvidenceItem];
  const firstAttack = first.supports ? attacks.find(item => item.id === first.supports) : null;
  const secondAttack = second.supports ? attacks.find(item => item.id === second.supports) : null;
  const records = game.comparisonVersion === 2;
  const link = evidenceRecordLink(first, second);
  const valid = records ? !!link : !!firstAttack && !!secondAttack && (Math.abs(firstAttack.stage - secondAttack.stage) <= 1 || attackVector(firstAttack.id) === attackVector(secondAttack.id));
  const correct = (assessment === "causal") === valid;
  const rewarded = correct && (records ? newCorroboration(game, first, second) : true);
  const theoryAligned = correct && valid && game.caseTheory === game.objective;
  // Only a valid pair has a basis, and only a valid pair reads one out.
  const basis: Message = firstAttack && secondAttack && Math.abs(firstAttack.stage - secondAttack.stage) <= 1
    ? correlationMsg("basisConsecutive", { first: words.stage(Math.min(firstAttack.stage, secondAttack.stage), "inSentence"), second: words.stage(Math.max(firstAttack.stage, secondAttack.stage), "inSentence") })
    : correlationMsg("basisRoute", { route: words.route(firstAttack ? attackVector(firstAttack.id) : "identity", "lower") });
  const sameSystem = JSON.stringify(first.system) === JSON.stringify(second.system);
  const finding: Message = records
    ? correlationMsg(correct ? valid ? "recordLinked" : "notEstablished" : valid ? "recordMissed" : "unsupportedClaim", { record: link ?? "" })
    : correct
    ? valid
      ? correlationMsg("credible", { first: first.title, second: second.title, basis })
      : sameSystem
        ? correlationMsg("overlapSameSystem", { first: first.title, second: second.title, system: first.system })
        : correlationMsg("overlapSystems", { first: first.title, second: second.title, firstSystem: first.system, secondSystem: second.system })
    : valid
      ? correlationMsg("wronglyCoincidental", { basis })
      : firstAttack && secondAttack
        // A player judges on the story ("the stolen account led to the data
        // theft"), and was told they had judged on timing. Say what rules it out.
        ? correlationMsg("wronglyCausal", { first: words.stage(firstAttack.stage, "inSentence"), second: words.stage(secondAttack.stage, "inSentence") })
        : correlationMsg("causalNoStage");
  const nextModifier = rewarded ? carryModifier(game.nextModifier, theoryAligned ? 3 : 2) : game.nextModifier;
  const impact = clamp(game.impact + (rewarded ? (theoryAligned ? -5 : -3) : correct ? 0 : 4));
  const objectiveProgress = clamp(game.objectiveProgress + (rewarded ? (theoryAligned ? -10 : -6) : correct ? 0 : 3));
  const effects = { impact: impact - game.impact, objective: objectiveProgress - game.objectiveProgress, roll: nextModifier - game.nextModifier, rewarded };
  const g: Game = {
    ...game, nextModifier, impact, objectiveProgress,
    nextModifierSources: carriedSource(game.nextModifier, game.nextModifierSources, nextModifier, transitionMsg("source.comparison"), rewarded ? (theoryAligned ? 3 : 2) : 0),
    correlations: [...game.correlations, { evidence: evidenceIds, valid, assessment, correct, finding, ...(records ? { effects } : {}) }],
  };
  return breached(g) ? settle(g, "lost") : g;
}

export function resolveResponse(game: Game, choice: string): Game {
  if (game.status !== "response") throw new Error("The response phase is not active.");
  const phase: ResponsePhase = game.responseChoices.length === 0 ? "containment" : game.responseChoices.length === 1 ? "assurance" : "recovery";
  const option = responseOptionsFor(game)[phase].find(item => item.id === choice);
  if (!option) throw new Error("Unknown response choice.");
  const g: Game = { ...game, responseChoices: [...game.responseChoices, choice] };
  const { objectiveAligned } = responseFit(g, g.responseChoices.length - 1, choice);
  g.impact = clamp(g.impact + option.impact);
  g.continuity = clamp(g.continuity + option.continuity);
  g.responseScore += responseOptionScore(g, g.responseChoices.length - 1, option);
  if (objectiveAligned) g.objectiveProgress = clamp(g.objectiveProgress - 10);
  // A response option that spends the last of the service or the impact margin
  // loses the operation like any other step; the response is not exempt.
  if (breached(g)) settle(g, "lost");
  else if (g.responseChoices.length === 3 && g.recoveryRules && responseRisk(g) >= 4) settle(g, "lost");
  else if (g.responseChoices.length === 3) {
    settle(g, "won");
    g.nodePosture = Object.fromEntries(Object.keys(g.nodePosture).map(node => [node, g.nodePosture[node] === "isolated" ? "restored" : g.nodePosture[node]]));
  }
  return g;
}
