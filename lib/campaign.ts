import { SPECIALIST_EXHAUSTED_AT } from "./command-systems.ts";
import type { Game, Handover } from "./engine/types.ts";
import { registerContent } from "./i18n/content/registry.ts";
import { lit, msg, scopedMsg, type Message } from "./i18n/message.ts";
import { parseSaveJson } from "./safe-json.ts";

export const CAMPAIGN_KEY = "breach-command.campaign";

export function isHandover(value: unknown): value is Handover {
  return value === "reentry" || value === "backlog" || value === "inspection";
}

// One follow-up at a time. A failed recovery takes precedence over service
// debt, which in turn takes precedence over outstanding verification.
export function recoveryHandover(game: Game): Handover | undefined {
  if (game.mode !== "campaign" || game.seed !== null || !game.recoveryRules || game.responseChoices.length !== 3) return;
  if (game.status === "lost") return "reentry";
  if (game.status !== "won") return;
  if (game.continuity < 60) return "backlog";
  if (game.responseChoices[2] === "patch" && game.responseChoices[1] !== "verify") return "inspection";
}

export function handoverMessage(id: Handover) {
  return id === "reentry" ? msg("campaign.reentry") : id === "backlog" ? msg("campaign.backlog") : msg("campaign.inspection");
}

export type CampaignState = {
  reservesSpent?: number;
  handover?: Handover;
  completed: number[];
  xp: number;
  bestScores: Record<string, number>;
  operations: number;
  leadershipTrust: number;
  readiness: number;
  streak: number;
  specialistFatigue: Record<string, number>;
  mastery: Record<string, number>;
  commandPosture: { observe: number; act: number };
  unresolvedThreads: number;
  rivalWins?: Record<string, number>;
  rivalLosses?: Record<string, number>;
  actorSightings: Record<string, number>;
  specialistBonds: Record<string, number>;
  routeHistory: string[];
  // The command events and injects met in recent operations, oldest first, so
  // the next operation reaches for beats the campaign has not seen lately.
  recentCommands: string[];
  recentInjects: string[];
  recentCrises: string[];
  // Each case's mastery ladder: the rungs this command has climbed on it.
  ladder: Record<string, LadderRungId[]>;
  // Reproducible operations already recorded, as "scenario:seed". The same code
  // draws the same chain and dice, so only its first finish counts.
  rehearsed: string[];
};

export const defaultCampaign: CampaignState = { completed: [], xp: 0, bestScores: {}, operations: 0, leadershipTrust: 50, readiness: 50, streak: 0, specialistFatigue: {}, mastery: {}, commandPosture: { observe: 0, act: 0 }, unresolvedThreads: 0, actorSightings: {}, specialistBonds: {}, routeHistory: [], recentCommands: [], recentInjects: [], recentCrises: [], ladder: {}, rehearsed: [] };

// Whether stored text is a campaign record at all. parseCampaign defaults every
// missing field and falls back to a new campaign on anything unreadable, so this
// is how a damaged record is told apart from one that never existed.
export function campaignReadable(raw: string): boolean {
  try {
    const value = parseSaveJson(raw);
    return !!value && typeof value === "object" && !Array.isArray(value);
  } catch {
    return false;
  }
}

// As many as there are, so nothing is forgotten before every other one has
// been met (tests/content.test.ts holds them to the tables' sizes).
export const RECENT_COMMANDS = 26;
export const RECENT_INJECTS = 20;
const RECENT_CRISES = 10;
const REHEARSED = 200;
// Newest last, each id once.
const remember = (list: string[], met: string[], keep: number) => [...list.filter(id => !met.includes(id)), ...met.filter((id, index) => met.indexOf(id) === index)].slice(-keep);

// A case's mastery ladder: authored challenges past clearing it, each a won
// operation under a constraint. An authorised exercise clears the case but
// climbs no rung, because every rung is about carrying the response through.
// Keep the retired steady ID readable without relabelling an earlier award.
export type LadderRungId = "crisis" | "steady" | "accurate" | "swift" | "tired" | "expert";
export const ladderRungs: { id: LadderRungId; title: string; detail: string }[] = [
  { id: "crisis", title: "Won at Crisis", detail: "Win the case at Crisis difficulty." },
  { id: "accurate", title: "Won with accurate readings", detail: "Win with a matching working reading on every check. Revisions are allowed." },
  { id: "swift", title: "Won in half the window", detail: "Win having used no more than half the investigation window." },
  { id: "tired", title: "Won with a tired specialist", detail: `Win with the deployed specialist's fatigue at ${SPECIALIST_EXHAUSTED_AT} or more, where their bonus no longer applies.` },
  { id: "expert", title: "Won in Expert", detail: "Win the case in Expert mode, with every aid withheld." },
];

export function rungsEarned(game: Game): LadderRungId[] {
  if (game.status !== "won") return [];
  const earned: LadderRungId[] = [];
  if (game.difficulty === "crisis") earned.push("crisis");
  if (game.turns.length > 0 && game.turns.every(turn => turn.hypothesis && turn.hypothesisMatched)) earned.push("accurate");
  if (game.turns.length * 2 <= game.turnLimit) earned.push("swift");
  if (game.specialistFatigue >= SPECIALIST_EXHAUSTED_AT) earned.push("tired");
  if (game.mode === "expert") earned.push("expert");
  return earned;
}

function parseLadder(value: unknown): Record<string, LadderRungId[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const known = new Set(["steady", ...ladderRungs.map(rung => rung.id as string)]);
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key, rungs]) => /^\d+$/.test(key) && Array.isArray(rungs))
    .map(([key, rungs]) => [key, (rungs as unknown[]).filter((id): id is LadderRungId => typeof id === "string" && known.has(id))]));
}

export function parseCampaign(raw: string | null, cases = 10): CampaignState {
  if (!raw) return defaultCampaign;
  try {
    const value = parseSaveJson(raw) as Partial<CampaignState>;
    const posture = numericRecord(value.commandPosture);
    return {
      ...(Number.isSafeInteger(value.reservesSpent) && value.reservesSpent! > 0 ? { reservesSpent: Math.min(cases, value.reservesSpent!) } : {}),
      ...(isHandover(value.handover) ? { handover: value.handover } : {}),
      // Each case once and only cases that exist: eleven copies of case 0 read as
      // a finished campaign after one operation, and then refused to export.
      completed: Array.isArray(value.completed) ? [...new Set(value.completed.filter(id => Number.isInteger(id) && id >= 0 && id < cases))] : [],
      xp: Number.isFinite(value.xp) ? Math.max(0, Number(value.xp)) : 0,
      bestScores: numericRecord(value.bestScores, 100),
      operations: Number.isFinite(value.operations) ? Math.max(0, Number(value.operations)) : 0,
      leadershipTrust: Number.isFinite(value.leadershipTrust) ? Math.max(0, Math.min(100, Number(value.leadershipTrust))) : 50,
      readiness: Number.isFinite(value.readiness) ? Math.max(0, Math.min(100, Number(value.readiness))) : 50,
      streak: Number.isFinite(value.streak) ? Math.max(0, Number(value.streak)) : 0,
      specialistFatigue: numericRecord(value.specialistFatigue, 6),
      mastery: numericRecord(value.mastery, 3),
      commandPosture: {
        observe: posture.observe ?? 0,
        act: posture.act ?? 0,
      },
      unresolvedThreads: Number.isFinite(value.unresolvedThreads) ? Math.max(0, Number(value.unresolvedThreads)) : 0,
      ...(value.rivalWins ? { rivalWins: numericRecord(value.rivalWins) } : {}),
      ...(value.rivalLosses ? { rivalLosses: numericRecord(value.rivalLosses) } : {}),
      actorSightings: numericRecord(value.actorSightings),
      specialistBonds: numericRecord(value.specialistBonds, 100),
      routeHistory: Array.isArray(value.routeHistory) ? value.routeHistory.filter(item => typeof item === "string").slice(-12) : [],
      recentCommands: Array.isArray(value.recentCommands) ? value.recentCommands.filter(item => typeof item === "string").slice(-RECENT_COMMANDS) : [],
      recentInjects: Array.isArray(value.recentInjects) ? value.recentInjects.filter(item => typeof item === "string").slice(-RECENT_INJECTS) : [],
      recentCrises: Array.isArray(value.recentCrises) ? value.recentCrises.filter(item => typeof item === "string").slice(-RECENT_CRISES) : [],
      ladder: parseLadder(value.ladder),
      rehearsed: Array.isArray(value.rehearsed) ? value.rehearsed.filter(item => typeof item === "string" && /^\d+:-?\d+$/.test(item)).slice(-REHEARSED) : [],
    };
  } catch {
    return defaultCampaign;
  }
}

// Nested counters must be numbers too: an array, null member or string would
// otherwise survive migration and poison the next operation's arithmetic.
function numericRecord(value: unknown, maximum = Number.MAX_SAFE_INTEGER): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter((entry): entry is [string, number] => Number.isFinite(entry[1]))
    .map(([key, number]) => [key, Math.max(0, Math.min(maximum, number))]));
}

// Highest first: a command holds the first rank whose threshold it has reached.
const campaignRanks = [
  { id: "national", at: 800, title: "National Incident Commander" },
  { id: "senior", at: 450, title: "Senior Incident Commander" },
  { id: "commander", at: 200, title: "Incident Commander" },
  { id: "response", at: 75, title: "Response Lead" },
  { id: "investigation", at: 0, title: "Investigation Lead" },
];

export function campaignRank(xp: number) {
  return campaignRanks.find(rank => xp >= rank.at)!.title;
}

const campaignCapabilities = [
  { id: "fusion", title: "Evidence fusion", at: 75, detail: "One additional evidence procedure begins established." },
  { id: "coordination", title: "Rapid coordination", at: 200, detail: "One more command action, five less starting impact, and the first unlucky action of an operation no longer hands the actor tempo." },
  { id: "continuity", title: "Continuity command", at: 450, detail: "A sixth established procedure and 5 more service at the start." },
];

export function unlockedCapabilities(xp: number) {
  return campaignCapabilities.map(capability => ({ title: capability.title, unlocked: xp >= capability.at, at: capability.at, detail: capability.detail }));
}

// What trust and readiness do to the next Campaign operation, in the thresholds
// newGame applies. Both rose every operation and nothing said what they bought.
export function standingEffects(state: CampaignState): Message[] {
  const trust = { trust: state.leadershipTrust };
  const readiness = { readiness: state.readiness };
  return [
    state.leadershipTrust < 35 ? msg("campaign.trustLow", trust) : state.leadershipTrust >= 75 ? msg("campaign.trustHigh", trust) : msg("campaign.trustNone", trust),
    state.readiness < 30 ? msg("campaign.readinessLow", readiness) : state.readiness >= 75 ? msg("campaign.readinessHigh", readiness) : state.readiness >= 60 ? msg("campaign.readinessGood", readiness) : msg("campaign.readinessNone", readiness),
  ];
}

// The campaign's next case: the first not yet cleared, so a reload or a loss
// does not offer a case already done or quietly skip one that was lost.
export function nextCase(state: CampaignState, cases = 10) {
  const open = Array.from({ length: cases }, (_, index) => index).find(index => !state.completed.includes(index));
  return open ?? 0;
}

// What one operation did to the campaign, in words, for the review. Trust and
// readiness were shown as totals with no change and no reason.
const changeMsg = scopedMsg("engine.campaign");

export function campaignChanges(before: CampaignState, after: CampaignState, game: Game, score: number): Message[] {
  // The sign is a figure's, not a word: "+5", "−3", "±0".
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value)}`;
  const lines: Message[] = [];
  if (before === after && isRehearsal(before, game)) return [changeMsg("rehearsal")];
  if (game.mode === "campaign" && game.seed === null && after.handover) lines.push(handoverMessage(after.handover));
  const trust = { change: signed(after.leadershipTrust - before.leadershipTrust), now: after.leadershipTrust, score };
  lines.push(game.status === "won" ? changeMsg("trustWon", trust) : game.status === "exercise" ? changeMsg("trustDrill", trust) : changeMsg("trustLost", trust));
  const readiness = { change: signed(after.readiness - before.readiness), now: after.readiness };
  lines.push(game.status === "won" ? changeMsg("readinessWon", readiness) : game.status === "exercise" ? changeMsg("readinessDrill", readiness) : changeMsg("readinessLost", readiness));
  const threads = after.unresolvedThreads - before.unresolvedThreads;
  if (threads) lines.push(changeMsg(game.status === "lost" ? "unresolvedAccess" : threads < 0 ? "accessReduced" : "accessRemaining", { change: signed(threads), now: after.unresolvedThreads }));
  const xp = after.xp - before.xp;
  if (xp) lines.push(changeMsg("experience", { xp, now: after.xp, score }));
  for (const capability of unlockedCapabilities(after.xp)) if (capability.unlocked && !unlockedCapabilities(before.xp).find(item => item.at === capability.at)!.unlocked) lines.push(changeMsg("unlocked", { title: lit(capability.title), detail: lit(capability.detail) }));
  const active = ladderRungs.filter(rung => (after.ladder?.[String(game.scenario)] ?? []).includes(rung.id));
  const climbed = active.filter(rung => !(before.ladder?.[String(game.scenario)] ?? []).includes(rung.id));
  for (const rung of climbed) lines.push(changeMsg("ladder", { rung: lit(rung.title, "lowerFirst"), climbed: active.length, rungs: ladderRungs.length }));
  if (after.completed.length > before.completed.length) lines.push(changeMsg("caseCleared", { cleared: after.completed.length }));
  else if (game.status === "lost") lines.push(changeMsg("caseStaysOpen"));
  return lines;
}

export function campaignTier(xp: number) {
  return xp >= 450 ? 3 : xp >= 200 ? 2 : xp >= 75 ? 1 : 0;
}

// "Escalation" is also a mode; the second act reads as its own thing.
const campaignActs = [
  { number: 1, from: 0, title: "First contact", detail: "Establish the pattern behind a series of apparently isolated compromises." },
  { number: 2, from: 3, title: "Widening pattern", detail: "Recurring infrastructure and trust paths connect previously separate incidents." },
  { number: 3, from: 7, title: "Convergence", detail: "Cross-sector evidence points to a coordinated strategic campaign." },
];

export function campaignAct(completed: number) {
  const act = campaignActs.findLast(item => completed >= item.from)!;
  return { number: act.number, title: act.title, detail: act.detail };
}

// What the director says at the start of each act, and the development that
// arrives half-way through it, keyed to the route the command's own choices put
// the campaign on. The acts were thresholds with a title; this is the story
// they mark.
const actBriefings: Record<number, string> = {
  1: "Three organisations have reported intrusions this month that look unrelated. Take each one on its own evidence and tell me whether they are.",
  2: "The same trust paths keep appearing. Stop treating these as separate incidents and find what connects them.",
  3: "This is one campaign. Close what is open, and tell me plainly what we still cannot see.",
};
const actMidpoints: Record<number, number> = { 1: 2, 2: 5, 3: 8 };
const routeDevelopments: Record<string, string> = {
  watchtower: "The access you chose to watch has started to talk: a second organisation's records show the same accounts.",
  breakwater: "The routes you closed are being tried again from new addresses. Someone is testing what is left.",
  "common-ground": "Two partners you briefed have found matching activity and shared it with you first.",
  convergence: "Every open thread now points at the same small set of suppliers and accounts.",
};

export function campaignStory(state: CampaignState, route: string) {
  const act = campaignAct(state.completed.length);
  return {
    briefing: actBriefings[act.number],
    development: state.completed.length >= actMidpoints[act.number] ? routeDevelopments[route] ?? null : null,
  };
}

const campaignEndings = [
  { id: "resilience", title: "Collective resilience", detail: "The campaign closes with trusted coordination, strong service continuity and no material unresolved access." },
  { id: "foothold", title: "The quiet foothold", detail: "Services survived, but unresolved access leaves the strategic picture uncertain and forces a sustained hunt." },
  { id: "fractured", title: "Operational victory, fractured trust", detail: "The technical campaign was contained, but delayed or unclear decisions weakened collective confidence." },
  { id: "stability", title: "Guarded stability", detail: "The campaign is contained with manageable residual risk and a funded programme of follow-up work." },
];
const doctrineNames: Record<string, Parameters<typeof msg>[0]> = {
  watchtower: "campaign.doctrine.watchtower",
  breakwater: "campaign.doctrine.breakwater",
  "common-ground": "campaign.doctrine.commonGround",
  convergence: "campaign.doctrine.convergence",
};

export function campaignEnding(state: CampaignState): { id: string; title: string; detail: Message } | null {
  if (state.completed.length < 10) return null;
  const bonds = Object.values(state.specialistBonds);
  const cohesion = bonds.length ? Math.round(bonds.reduce((sum, value) => sum + value, 0) / bonds.length) : 35;
  const finalRoute = state.routeHistory.at(-1) ?? "common-ground";
  // The ending names what this command did, in the record's own numbers.
  const { observe, act } = state.commandPosture;
  const ending = campaignEndings.find(item => item.id === (
    state.leadershipTrust >= 75 && state.readiness >= 75 && state.unresolvedThreads <= 1 ? "resilience"
      : state.unresolvedThreads >= 4 ? "foothold"
        : state.leadershipTrust < 40 ? "fractured"
          : "stability"))!;
  const detail = msg("campaign.endingRecord", {
    detail: lit(ending.detail),
    operations: msg("campaign.operations", { count: state.operations }),
    watched: msg("campaign.evidenceDecisions", { count: observe }),
    act,
    access: state.unresolvedThreads ? msg("campaign.unresolvedAccess", { count: state.unresolvedThreads }) : msg("campaign.noAccessUnresolved"),
    doctrine: msg(doctrineNames[finalRoute] ?? "campaign.doctrine.commonGround"),
    cohesion,
  });
  return { id: ending.id, title: ending.title, detail };
}

// A reproducible operation (Daily, Weekly, a challenge code) is identified by
// its case and seed: the difficulty, mode and specialist do not change the chain.
export function rehearsalKey(game: Pick<Game, "scenario" | "seed">): string | null {
  return game.seed == null ? null : `${game.scenario}:${game.seed}`;
}

export function isRehearsal(current: CampaignState, game: Pick<Game, "scenario" | "seed">): boolean {
  const key = rehearsalKey(game);
  return !!key && (current.rehearsed ?? []).includes(key);
}

const rehearse = (current: CampaignState, game: Pick<Game, "scenario" | "seed">) => {
  const key = rehearsalKey(game);
  return key ? [...(current.rehearsed ?? []).filter(item => item !== key), key].slice(-REHEARSED) : current.rehearsed ?? [];
};

// An operation left unfinished after its first turn is recorded as a loss:
// leaving one turn from defeat kept trust, readiness and the streak, and the
// case came back with a fresh chain. Experience and the case are unchanged.
// Ironman, which keeps no save, records it on the next visit.
export function recordCampaignWithdrawal(current: CampaignState, game: Pick<Game, "scenario" | "seed">): CampaignState {
  if (isRehearsal(current, game)) return current;
  return {
    ...current,
    operations: current.operations + 1,
    leadershipTrust: Math.max(0, current.leadershipTrust - 8),
    readiness: Math.max(0, current.readiness - 3),
    streak: 0,
    unresolvedThreads: current.unresolvedThreads + 1,
    rehearsed: rehearse(current, game),
  };
}

export function recordCampaignResult(current: CampaignState, game: Game, score: number): CampaignState {
  // A replayed code already counted once; the player knows its chain and dice.
  if (isRehearsal(current, game)) return current;
  if (!Number.isFinite(score)) score = 0;
  score = Math.max(0, Math.min(100, score));
  const prior = current.bestScores[String(game.scenario)] ?? 0;
  // An authorised exercise is a conclusion the investigation earned, so it clears
  // the case as a win does; left open, a player who earned it saw "0/10 incidents"
  // and the same assignment offered again.
  const completed = (game.status === "won" || game.status === "exercise") && !current.completed.includes(game.scenario)
    ? [...current.completed, game.scenario]
    : current.completed;
  const modeReward = game.mode === "expert" ? 1.5 : game.mode === "escalation" ? 1.4 : game.mode === "ironman" ? 1.35 : game.mode === "weekly" ? 1.2 : game.mode === "daily" ? 1.15 : 1;
  const won = game.status === "won";
  // Seniority follows results. An operation that was not resolved still teaches
  // something, but a command that keeps losing should not reach the same tier as
  // one that keeps winning — otherwise progression measures attendance.
  const outcomeShare = won ? 1 : game.status === "exercise" ? 0.6 : 0.4;
  const reward = Math.max(6, Math.round(score * (game.difficulty === "crisis" ? 1.35 : game.difficulty === "operational" ? 1.15 : 1) * modeReward * outcomeShare));
  // A drill is not a defeat. The team investigated activity that turned out to be
  // authorised: nothing was missed, no access was left open, and the command
  // record should not read as though the incident got away.
  const drill = game.status === "exercise";
  // The team rests between incidents. Benched specialists recover two points and
  // the one just deployed recovers one. Without that rest the deployed specialist
  // carried an operation's fatigue into the next: a player who kept the default
  // specialist started every operation after the first at five of six, where the
  // specialist's bonus no longer applies, for the rest of the campaign.
  const specialistFatigue = Object.fromEntries(Object.entries(current.specialistFatigue).map(([id, fatigue]) => [id, Math.max(0, fatigue - 2)]));
  // Seeded operations start rested for fair comparisons. Their earned fatigue
  // adds to the real team's record rather than replacing it with that baseline.
  const fatigue = game.specialistFatigue + (game.seed === null ? 0 : current.specialistFatigue[game.specialist] ?? 0);
  specialistFatigue[game.specialist] = Math.max(0, Math.min(6, fatigue) - 1);
  const mastery = score >= 88 ? 3 : score >= 74 ? 2 : won ? 1 : 0;
  const commandPosture = {
    observe: current.commandPosture.observe + game.decisions.filter(item => item.choice === "observe").length,
    act: current.commandPosture.act + game.decisions.filter(item => item.choice === "act").length,
  };
  const actorSightings = { ...current.actorSightings, [game.adversaryProfile]: (current.actorSightings[game.adversaryProfile] ?? 0) + 1 };
  const bond = current.specialistBonds[game.specialist] ?? 35;
  const specialistBonds = { ...current.specialistBonds, [game.specialist]: Math.max(0, Math.min(100, bond + (won ? (score >= 82 ? 8 : 5) : drill ? 3 : 2) - (game.specialistFatigue >= 6 ? 2 : 0))) };
  const handover = game.mode === "campaign" && game.seed === null ? recoveryHandover(game) : current.handover;
  const rivals: Pick<CampaignState, "rivalWins" | "rivalLosses"> = {};
  if (current.rivalWins) rivals.rivalWins = current.rivalWins;
  if (current.rivalLosses) rivals.rivalLosses = current.rivalLosses;
  if (game.mode === "campaign" && game.seed === null && (won || game.status === "lost")) {
    const id = game.adversaryProfile;
    const field = won ? "rivalWins" : "rivalLosses";
    const returning = current.rivalWins?.[id] || current.rivalLosses?.[id];
    rivals[field] = { ...current[field], [id]: (current[field]?.[id] ?? 0) + 1 };
    if (returning && won && specialistBonds[game.specialist] >= 65) {
      specialistFatigue[game.specialist] = Math.max(0, specialistFatigue[game.specialist] - 1);
    }
  }
  return {
    ...rivals,
    ...(current.reservesSpent ? { reservesSpent: current.reservesSpent } : {}),
    ...(handover ? { handover } : {}),
    completed,
    xp: current.xp + reward,
    bestScores: { ...current.bestScores, [String(game.scenario)]: Math.max(prior, score) },
    operations: current.operations + 1,
    // Trust is lost faster than it is earned, but a win has to earn some back.
    // At (score - 50) / 8 a typical win returned three points against a loss's
    // eight, and 120 simulated twenty-operation campaigns by a command that won
    // two in three ended 27 per cent on "fractured trust". At this rate the
    // spread is about 55 per cent guarded stability, 33 collective resilience and
    // 11 fractured trust; at (score - 40) / 6 the best ending became the usual
    // one. The offset was 45 until Training and Operational allowed more turns
    // before the score charged for them.
    leadershipTrust: Math.max(0, Math.min(100, current.leadershipTrust + (won ? Math.max(1, Math.round((score - 48) / 7)) : drill ? 0 : -8))),
    readiness: Math.max(0, Math.min(100, current.readiness + (won ? 5 : drill ? 2 : -3))),
    streak: won ? current.streak + 1 : drill ? current.streak : 0,
    specialistFatigue,
    mastery: { ...current.mastery, [String(game.scenario)]: Math.max(current.mastery[String(game.scenario)] ?? 0, mastery) },
    ladder: { ...(current.ladder ?? {}), [String(game.scenario)]: [...new Set([...(current.ladder?.[String(game.scenario)] ?? []), ...rungsEarned(game)])] },
    commandPosture,
    unresolvedThreads: Math.max(0, current.unresolvedThreads + (drill ? 0 : won && game.objectiveProgress < 65 ? -1 : 1)),
    actorSightings,
    specialistBonds,
    routeHistory: [...current.routeHistory, game.campaignRoute].slice(-12),
    recentCommands: remember(current.recentCommands ?? [], game.commandHistory.map(record => record.event), RECENT_COMMANDS),
    recentInjects: remember(current.recentInjects ?? [], game.turns.flatMap(turn => turn.inject ? [turn.inject.id] : []), RECENT_INJECTS),
    recentCrises: remember(current.recentCrises ?? [], game.setPieceHistory.map(record => record.event), RECENT_CRISES),
    rehearsed: rehearse(current, game),
  };
}

// The words of these tables are a locale's to replace (lib/i18n/content/).
registerContent({ ladderRungs, campaignRanks, campaignCapabilities, campaignActs, actBriefings, routeDevelopments, campaignEndings });
