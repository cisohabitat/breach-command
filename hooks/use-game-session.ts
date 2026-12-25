"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { claimOperation } from "@/lib/operation-lock";
import { DICE_ROLL_MS, DICE_REVEAL_MS } from "@/lib/dice-timing";
import type {
  Difficulty,
  GameMode,
  ProcedurePlan,
  ProcedureIntensity,
  ProcedureScope,
  SpecialistId,
  HypothesisId,
  Game,
  Turn,
  AdversaryObjectiveId,
  DecisionChoice,
  MapAction,
  SetPieceChoice,
} from "@/lib/advanced-game";
import { difficulties, scenarios } from "@/lib/scenarios";
import { adversaryObjectives } from "@/lib/command-systems";
import { countRevisions } from "@/lib/engine/revisions";
import { loadGame, loadedGame } from "@/lib/game-loader";
import { PARKED_SESSION_KEY, SESSION_KEY } from "@/lib/session-keys";
import type { SavedSession } from "@/lib/session";
import { campaignAct, campaignChanges, campaignEnding, campaignStory, campaignReadable, defaultCampaign, nextCase, parseCampaign, recordCampaignResult, recordCampaignWithdrawal, CAMPAIGN_KEY, type CampaignState } from "@/lib/campaign";
import { operationCampaign, operationSetup } from "@/lib/operation-setup";
import { playDiceRoll, playFeedback, setAdaptiveScore } from "@/lib/feedback-lazy";
import { unlockCaptainAudio } from "@/lib/captain-media";
import { clearTelemetry, parseTelemetry, readTelemetry, recordTelemetry, writeTelemetry, type BalanceTelemetry } from "@/lib/telemetry";
import { readStored, removeStored, storageWritable, writeStored } from "@/lib/storage";
import { readLastOperation, writeLastOperation, type LastOperation } from "@/lib/last-operation";
import { LEDGER_KEY, parseLedger, readLedger, writeLedger, type LedgerEntry } from "@/lib/ledger";
import { operationChallenge, seededChallengeRandom } from "@/lib/challenge";
import { lit, msg, type Message } from "@/lib/i18n/message";
import { register } from "@/lib/i18n";
import { sessionMessages } from "@/lib/i18n/en/session";
import { parseSaveJson } from "@/lib/safe-json";

register(sessionMessages);

import { campaignRoutes, incidentVariant, routeForCampaign } from "@/lib/phase9";
import { weeklyOperation } from "@/lib/command-systems";
import type { BotAction } from "@/lib/game-bot";
import { usePreferences } from "@/hooks/use-preferences";
import { useChallengeCode } from "@/hooks/use-challenge-code";
import { useIncidentStateTool } from "@/hooks/use-incident-state-tool";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { CONTINUITY_AT_RISK, IMPACT_CRITICAL, OBJECTIVE_IMMINENT, useMeterPulse } from "@/hooks/use-meter-pulse";

type WorkspaceView = "command" | "investigate" | "briefing";

// Ironman keeps no save, so an Ironman operation past its first turn leaves
// this marker until it ends. One still present on the next visit was left
// unfinished, and is recorded as a withdrawal.
const IRONMAN_OPEN_KEY = "breach-command.ironman-open";

export { CONTINUITY_AT_RISK, IMPACT_CRITICAL, OBJECTIVE_IMMINENT, type MeterPulse } from "@/hooks/use-meter-pulse";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}


// The engine is in the game bundle; an operation exists only once it has loaded.
const engine = () => loadedGame().engine;

export function useGameSession() {
  const [game, setGame] = useState<Game | null>(null);
  const [resumedGame, setResumedGame] = useState<Game | null>(null);
  // End the one-time recap even if Undo later restores the original object.
  if (resumedGame && game !== resumedGame) setResumedGame(null);
  const [guided, setGuided] = useState(true);
  const [fastResolve, setFastResolve] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("operational");
  const [selected, setSelected] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const [dieSettled, setDieSettled] = useState(false);
  const stopDice = useRef<(() => void) | null>(null);
  const [die, setDie] = useState<number | null>(null);
  const [procedureReceipt, setProcedureReceipt] = useState(0);
  const [report, setReport] = useState<Turn | null>(null);
  const [inlineReport, setInlineReport] = useState<Turn | null>(null);
  const [rules, setRules] = useState(false);
  const [newConfirm, setNewConfirm] = useState(false);
  const [question, setQuestion] = useState<string | null>(null);
  const [debrief, setDebrief] = useState(false);
  const [scenarioChoice, setScenarioChoice] = useState(0);
  const [savedSession, setSavedSession] = useState<SavedSession | null>(null);
  const [checkingResume, setCheckingResume] = useState(false);
  const [announcement, setAnnouncement] = useState<Message | null>(null);
  const [settings, setSettings] = useState(false);
  const [mode, setMode] = useState<GameMode>("campaign");
  const [specialist, setSpecialist] = useState<SpecialistId>("hunter");
  const [actionScope, setActionScope] = useState<ProcedureScope>("focused");
  const [actionIntensity, setActionIntensity] = useState<ProcedureIntensity>("balanced");
  const [missionBriefing, setMissionBriefing] = useState(false);
  const [tutorial, setTutorial] = useState(false);
  const [telemetry, setTelemetry] = useState<BalanceTelemetry>(() => readTelemetry());
  // Read after mount with the campaign, never in the initialiser of a prerendered page.
  const [lastOperation, setLastOperation] = useState<LastOperation | null>(null);
  // Every operation played to an end on this device, read after mount like the campaign.
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  // A finished operation set up again for the Bot Commander to play. Its seed
  // reproduces the chain, the adversary and the rolls; its variant and route
  // are carried as they were, because the campaign's route may have moved since
  // and an odd variant meets the sector's other crisis.
  const replayRef = useRef<{ scenario: number; variant: Game["variant"]; campaignRoute: Game["campaignRoute"] } | null>(null);
  const [replay, setReplay] = useState<{ scenario: number; difficulty: Game["difficulty"] } | null>(null);
  const [campaign, setCampaign] = useState<CampaignState>(defaultCampaign);
  // What the last finished operation did to the campaign, for the review.
  const [campaignChange, setCampaignChange] = useState<Message[]>([]);
  const [backupInput, setBackupInput] = useState("");
  const [backupMessage, setBackupMessage] = useState<Message | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceView>("command");
  const [storageNotice, setStorageNotice] = useState<Message | null>(null);
  const { soundEnabled, setSoundEnabled, musicEnabled, setMusicEnabled, voiceEnabled, setVoiceEnabled, hapticsEnabled, setHapticsEnabled, highContrast, setHighContrast, shortcutsEnabled, setShortcutsEnabled, reflectionEnabled, setReflectionEnabled } = usePreferences(setStorageNotice);
  const feedbackPrefs = useRef({ sound: soundEnabled, haptics: hapticsEnabled });
  const { todaySeed, seedFor, applyCode, spendChallenge, challengeInput, setChallengeInput, challengeMessage, loadChallengeCode, generateSeed, codeFor } = useChallengeCode(setup => {
    setScenarioChoice(setup.scenario);
    setDifficulty(setup.difficulty);
    setMode(setup.mode);
    setSpecialist(setup.specialist);
  });

  const [pendingUndo, setPendingUndo] = useState<{ label: Message; game: Game } | null>(null);
  const { meterPulse, pulseMeters, clearMeterPulse } = useMeterPulse();
  const [botEnabled, setBotEnabled] = useState(false);
  const [botRun, setBotRun] = useState(false);
  const [botActive, setBotActive] = useState(false);
  const [botPaused, setBotPaused] = useState(false);
  const [botStatus, setBotStatus] = useState<Message>(msg("session.botWaiting"));
  const stateRef = useRef(game);
  const campaignRef = useRef(campaign);
  const busyRef = useRef(false);
  const botRunRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Whether the operation in hand has had its result recorded. It belongs to the
  // operation, not to its shape: two losses on the same turn of the same
  // scenario are two results.
  const recordedRef = useRef(false);
  const learningId = useRef("");
  const voiceHistory = useRef(new Set<string>());
  const voiceDecision = useRef(0);
  // A saved operation restored from a backup while another is in play. The one
  // in play stops overwriting the save, and returning to assignments offers the
  // restored one instead of deleting it.
  const importedRef = useRef<SavedSession | null>(null);
  // A saved operation this visit holds only in memory, because storing it
  // failed. The slot cannot vouch for it, so Resume does not ask the slot.
  const unsavedRef = useRef<SavedSession | null>(null);

  const activeScenario = scenarios[game?.scenario ?? scenarioChoice];
  const ScenarioIcon = activeScenario.icon;
  const proc = game ? engine().procedureById(game, selected ?? "") : undefined;
  const ended = !!game && ["won", "lost", "exercise"].includes(game.status);
  const config = game ? difficulties[game.difficulty] : difficulties[difficulty];
  const decision = game ? engine().getDecisionOptions(game) : null;
  const guidance = game ? engine().guidanceLevel(game, guided) : "off";
  const trainingPrompt = game ? engine().getTrainingPrompt(game, guided) : null;
  const responseProfile = game ? engine().responseOptionsFor(game) : null;
  const outcome = game ? engine().getOutcome(game) : null;
  const activeHypothesis = game ? engine().hypotheses.find(item => item.id === game.hypothesis) : null;
  const procedureAligned = !!proc && !!game && !!activeHypothesis && engine().hypothesisSources(game, activeHypothesis.id).includes(proc.id);
  const currentAct = campaignAct(campaign.completed.length);
  const currentRouteId = routeForCampaign(campaign);
  const currentRoute = campaignRoutes[currentRouteId];
  const currentStory = campaignStory(campaign, currentRouteId);
  const { seed: previewSeed, reproducible: previewReproducible } = seedFor(mode);
  const assignmentCampaign = operationCampaign(campaign, previewReproducible);
  const previewVariant = previewSeed === null ? null : incidentVariant(scenarioChoice, routeForCampaign(assignmentCampaign), previewSeed);
  const finalEnding = campaignEnding(campaign);
  const challengeCode = codeFor(scenarioChoice, difficulty, mode, specialist);

  // A newer build's save found on load. It is moved aside, never overwritten,
  // before anything else is written to the save slot.
  const newerSaveRef = useRef<string | null>(null);
  function parkNewerSave() {
    if (!newerSaveRef.current) return true;
    // The parked slot may already hold another newer build's save. Neither may
    // be overwritten, so this operation is played from memory instead.
    const parked = readStored(PARKED_SESSION_KEY);
    if (parked !== null && parked !== newerSaveRef.current) return false;
    if (parked === null && !writeStored(PARKED_SESSION_KEY, newerSaveRef.current)) return false;
    newerSaveRef.current = null;
    return true;
  }

  function clearStoredSession() {
    if (parkNewerSave()) removeStored(SESSION_KEY);
    else setStorageNotice(msg("session.storageMemory"));
    setSavedSession(null);
  }

  // The campaign as storage holds it now. Another tab may have recorded an
  // operation since this one loaded, and writing from the copy read on mount
  // erased that tab's result.
  function freshCampaign() {
    const stored = readStored(CAMPAIGN_KEY);
    return stored !== null && campaignReadable(stored) ? parseCampaign(stored, scenarios.length) : campaignRef.current;
  }

  async function invest(update: (state: CampaignState) => CampaignState) {
    const release = await claimOperation();
    if (!release) return false;
    try {
      const before = freshCampaign();
      const updated = update(before);
      if (updated === before || !writeStored(CAMPAIGN_KEY, JSON.stringify(updated))) return false;
      campaignRef.current = updated;
      setCampaign(updated);
      return true;
    } finally { release(); }
  }

  function freshLedger() {
    return readStored(LEDGER_KEY) !== null ? readLedger(scenarios.length) : ledger;
  }

  // Leaving an operation after its first turn records it as a loss would be.
  // Before any turn nothing hidden has been seen, so changing one's mind is free.
  function withdraw(left: Game | null) {
    if (!left || botRunRef.current || left.turns.length === 0 || (left.status !== "playing" && left.status !== "response")) return;
    removeStored(IRONMAN_OPEN_KEY);
    const updated = recordCampaignWithdrawal(freshCampaign(), left);
    campaignRef.current = updated;
    setCampaign(updated);
    if (!writeStored(CAMPAIGN_KEY, JSON.stringify(updated))) setStorageNotice(msg("session.campaignNotKept"));
  }

  const releaseOperation = useRef<(() => void) | null>(null);
  function releaseSlot() {
    releaseOperation.current?.();
    releaseOperation.current = null;
  }
  useEffect(() => {
    // A restored history entry must reacquire ownership before writing.
    const restore = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
    window.addEventListener("pageshow", restore);
    window.addEventListener("pagehide", releaseSlot);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("pagehide", releaseSlot);
      releaseSlot();
    };
  }, []);

  const recoverIronman = useEffectEvent(() => recoverAbandonedOperation());

  function recoverAbandonedOperation() {
    const ironman = readStored(IRONMAN_OPEN_KEY);
    if (ironman === null) return;
    try {
      const left = parseSaveJson(ironman) as { scenario?: unknown; seed?: unknown };
      if (Number.isInteger(left.scenario) && (left.seed === null || Number.isSafeInteger(left.seed))) {
        const updated = recordCampaignWithdrawal(freshCampaign(), { scenario: left.scenario as number, seed: left.seed as number | null });
        campaignRef.current = updated;
        setCampaign(updated);
        const kept = writeStored(CAMPAIGN_KEY, JSON.stringify(updated));
        setStorageNotice(msg(kept ? "session.ironmanWithdrawn" : "session.campaignNotKept"));
        if (!kept) return;
      }
    } catch { /* An unreadable marker records nothing. */ }
    removeStored(IRONMAN_OPEN_KEY);
  }

  async function claimSlot(importing = false) {
    const release = await claimOperation();
    if (!release) {
      if (importing) setBackupMessage(msg("session.operationBusy"));
      else setStorageNotice(msg("session.operationBusy"));
      return false;
    }
    releaseOperation.current = release;
    recoverAbandonedOperation();
    // The owner may have closed before this tab received its storage event.
    const raw = readStored(SESSION_KEY);
    if (!importing && !(savedSession && savedSession === unsavedRef.current) && (savedSession || raw !== newerSaveRef.current)) {
      const current = raw && loadedGame().session.parseSession(raw);
      if (!current || current.savedAt !== savedSession?.savedAt || current.learningId !== savedSession.learningId) {
        setSavedSession(current || null);
        setStorageNotice(msg("session.resumeChanged"));
        releaseSlot();
        return false;
      }
    }
    return true;
  }

  // Discarding a saved operation is leaving it.
  async function discardSavedSession() {
    if (!await claimSlot()) return;
    if (savedSession) withdraw(savedSession.game);
    clearStoredSession();
    releaseSlot();
  }

  // What the save slot holds for an operation. Written as soon as a turn
  // resolves, before its die is shown: saving only once the reveal ended let a
  // reload in between draw an unseeded roll again.
  function persist(next: Game) {
    if (next.mode === "ironman" || botRunRef.current || importedRef.current) return true;
    if (!parkNewerSave()) return false;
    if (next.status === "won" || next.status === "lost" || next.status === "exercise") {
      removeStored(SESSION_KEY);
      return true;
    }
    return writeStored(SESSION_KEY, loadedGame().session.serialiseSession(next, guided, fastResolve, learningId.current));
  }


  async function start(index = scenarioChoice) {
    if (busyRef.current) return;
    if (voiceEnabled && !botEnabled) unlockCaptainAudio();
    try { await loadGame(); } catch {
      setStorageNotice(msg("session.gameLoadFailed"));
      return;
    }
    if (!await claimSlot()) return;
    // Starting another incident replaces a saved one, which is leaving it.
    if (savedSession) withdraw(savedSession.game);
    clearStoredSession();
    importedRef.current = null;
    recordedRef.current = false;
    setCampaignChange([]);
    learningId.current = crypto.randomUUID();
    voiceHistory.current = new Set();
    voiceDecision.current = 0;
    // Daily Operation and any challenge configuration promise that the same
    // code replays the same operation, so those runs draw their hidden chain from
    // the seed and carry it into the procedure rolls. Ordinary campaign play draws
    // both fresh, or a restart would replay a chain the player has already seen.
    const { seed: nextSeed, reproducible } = seedFor(mode);
    const seed = nextSeed ?? todaySeed();
    const random = reproducible ? seededChallengeRandom(seed) : undefined;
    const replaying = replayRef.current?.scenario === index ? replayRef.current : null;
    replayRef.current = null;
    setReplay(null);
    const automated = botEnabled;
    const next = engine().newGame(index, difficulty, random, operationSetup(index, mode, specialist, seed, reproducible, campaign, replaying ?? undefined));
    spendChallenge();
    setGame(next);
    // A new operation starts on the default plan; Exhaustive carried over from
    // the last one became a new operation's "Starting plan" unasked.
    setActionScope("focused");
    setActionIntensity("balanced");
    botRunRef.current = automated;
    setBotRun(automated);
    setBotActive(automated);
    setBotPaused(false);
    setBotStatus(automated ? msg("session.botReviewing") : msg("session.botWaiting"));
    setGuided(mode === "expert" ? false : guided);
    const tutorialComplete = readStored("breach-command.tutorial-complete") === "true";
    setTutorial(automated ? false : !tutorialComplete);
    setMissionBriefing(true);
    setSelected(null);
    setReport(null);
    setInlineReport(null);
    setQuestion(null);
    setDebrief(false);
    setNewConfirm(false);
    setPendingUndo(null);
    clearMeterPulse();
    setAnnouncement(msg("session.newInvestigation"));
    setActiveWorkspace("command");
    playFeedback("open", soundEnabled, hapticsEnabled);
    setAdaptiveScore(musicEnabled, 0.15, index);
    if (!automated) {
      recordTelemetry("start", { scenario: index });
      setTelemetry(readTelemetry());
    }
    scrollToTop();
  }

  async function resume(session: SavedSession) {
    // Prime the player during the click, before the lock request yields.
    if (voiceEnabled) unlockCaptainAudio();
    if (!await claimSlot()) return;
    setCampaignChange([]);
    importedRef.current = null;
    recordedRef.current = false;
    learningId.current = session.learningId ?? crypto.randomUUID();
    voiceHistory.current = new Set();
    voiceDecision.current = 0;
    botRunRef.current = false;
    setBotRun(false);
    setBotActive(false);
    setBotPaused(false);
    setGame(session.game);
    setResumedGame(session.game);
    setGuided(session.guided);
    setFastResolve(session.fastResolve);
    // The plan carries within an operation, never from another one: a resumed
    // operation continues on its own last plan.
    const plan = session.game.turns.at(-1)?.plan;
    setActionScope(plan?.scope ?? "focused");
    setActionIntensity(plan?.intensity ?? "balanced");
    setDifficulty(session.game.difficulty);
    setScenarioChoice(session.game.scenario);
    setReport(session.game.pendingDecision ? session.game.turns.at(-1) ?? null : null);
    setInlineReport(null);
    setSavedSession(null);
    setPendingUndo(null);
    clearMeterPulse();
    setAnnouncement(msg("session.resumed", { title: lit(scenarios[session.game.scenario].title) }));
    // A saved operation already in the response phase has no investigation left to
    // resume into — that workspace is disabled — so the response sequence, which is
    // itself a blocking decision, sends the player to Command like any other.
    const blocked = session.game.pendingDecision || session.game.pendingCommand || session.game.pendingSetPiece || session.game.status === "response";
    setActiveWorkspace(blocked ? "command" : "investigate");
    scrollToTop();
  }

  function run(id: string, plan: ProcedurePlan = { scope: actionScope, intensity: actionIntensity }) {
    const current = stateRef.current;
    if (!current || busyRef.current || current.status !== "playing" || current.pendingDecision || current.pendingCommand || current.pendingSetPiece || engine().availableIn(current, id) > 0) return;
    busyRef.current = true;
    const quick = fastResolve && current.turns.length > 0;
    setSelected(null);
    setInlineReport(null);
    let interval: ReturnType<typeof setInterval> | null = null;
    if (!quick) {
      setDie(null);
      setDieSettled(false);
      setRolling(true);
      if (!botRunRef.current) stopDice.current = playDiceRoll(soundEnabled);
      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (!motion.matches) {
        interval = setInterval(() => setDie(motion.matches ? null : 1 + Math.floor(Math.random() * 20)), 80);
        timers.current.push(interval);
      }
    }
    const timeout = setTimeout(() => {
      if (interval) clearInterval(interval);
      const finish = (next: Game) => {
        try { resolveRun(next); } finally { releaseRoll(); }
      };
      const releaseRoll = () => {
        stopDice.current?.();
        stopDice.current = null;
        busyRef.current = false;
        setRolling(false);
      };
      // Whatever happens while the turn resolves, the game must not be left
      // refusing every later action.
      try {
        // Resolve once, then hold that exact number before opening the report.
        // Keep the turn locked until the reveal finishes; never reroll it.
        const next = engine().playTurn(current, id, undefined, plan);
        if (!persist(next)) setStorageNotice(msg("session.storageMemory"));
        if (next.status !== "playing" && next.status !== "response") recordProgress(next);
        if (quick) finish(next);
        else {
          setDie(next.turns.at(-1)!.raw);
          setDieSettled(true);
          timers.current.push(setTimeout(() => finish(next), DICE_REVEAL_MS));
        }
      } catch (error) {
        releaseRoll();
        throw error;
      }
    }, quick ? 0 : DICE_ROLL_MS);
    timers.current.push(timeout);

    const resolveRun = (next: Game) => {
      const result = next.turns.at(-1)!;
      setProcedureReceipt(result.number);
      // Fast resolution is the switch that means "skip the ceremony". Without it
      // every turn gets the captain's report, including the turn that found
      // nothing — which is the turn whose result most needs explaining, and which
      // used to pass with only a strip in the column the player had just left.
      const requiresDialog = !quick || !!result.revealed || !!result.inject || !!result.adversaryEvent || next.status !== "playing";
      setDie(result.raw);
      setGame(next);
      pulseMeters(current, next);
      if (next.pendingDecision || next.pendingCommand || next.pendingSetPiece || next.status !== "playing") setActiveWorkspace("command");
      setReport(requiresDialog ? result : null);
      setInlineReport(requiresDialog ? null : result);
      // A procedure cannot be undone. Its result is information — a stage found,
      // a source that came back empty, a failed roll — and taking the turn back
      // after seeing it would hand the player the answer or a free re-roll.
      setPendingUndo(null);
      setRolling(false);
      setAnnouncement(msg(result.success ? "session.turnSucceeded" : "session.turnUnsuccessful", { number: result.number, impact: next.impact, label: lit(engine().getOperationalLabel(next)), continuity: next.continuity, progress: next.objectiveProgress }));
      playFeedback(next.status === "lost" ? "lost" : result.adversaryEvent ? "warning" : result.revealed ? "find" : result.success ? "success" : "failure", feedbackPrefs.current.sound, feedbackPrefs.current.haptics, {
        procedure: result.procedure,
        success: result.success,
        roll: result.raw,
        total: result.total,
        threshold: difficulties[next.difficulty].threshold,
        impact: next.impact,
        continuity: next.continuity,
        turn: result.number,
        stageRevealed: !!result.revealed,
      });
      if (!botRunRef.current) {
        recordTelemetry("turn", { procedure: id });
        setTelemetry(readTelemetry());
      }
      if (["lost", "exercise"].includes(next.status)) recordProgress(next);
    };
  }

  function decide(choice: DecisionChoice) {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().resolveDecision(current, choice);
    voiceDecision.current = next.decisions.length;
    setGame(next);
    pulseMeters(current, next);
    setPendingUndo(null);
    afterStep(next, "investigate");
    playFeedback("decision", soundEnabled, hapticsEnabled);
    setAnnouncement(msg("session.decisionRecorded", { impact: next.impact, label: lit(engine().getOperationalLabel(next)), continuity: next.continuity }));
  }

  // Where the player goes after a step, and the record of an operation that step
  // ended. Any transition that moves a meter can end an operation, not only a
  // procedure or the response, and an ended one is only ever shown on Command.
  function afterStep(next: Game, returnTo?: WorkspaceView) {
    const blocked = !!next.pendingDecision || !!next.pendingCommand || !!next.pendingSetPiece || next.status !== "playing";
    if (blocked) setActiveWorkspace("command");
    else if (returnTo) setActiveWorkspace(returnTo);
    if (next.status === "won" || next.status === "lost" || next.status === "exercise") recordProgress(next);
  }

  function chooseHypothesis(id: HypothesisId) {
    const current = stateRef.current;
    if (!current || current.pendingDecision || current.pendingCommand || current.pendingSetPiece) return;
    const next = engine().setHypothesis(current, id);
    setGame(next);
    setPendingUndo(null);
    // A revision is a change from a reading already held, counted as the review
    // counts it; declaring the first reading is not one.
    if (countRevisions(next) > countRevisions(current) && !botRunRef.current) {
      recordTelemetry("revision");
      setTelemetry(readTelemetry());
    }
    setAnnouncement(msg("session.hypothesisSet", { title: lit(engine().hypotheses.find(item => item.id === id)?.title ?? "") }));
  }

  function respond(choice: string) {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().resolveResponse(current, choice);
    setGame(next);
    pulseMeters(current, next);
    setPendingUndo(null);
    playFeedback(next.status === "won" ? "complete" : next.status === "lost" ? "lost" : "decision", soundEnabled, hapticsEnabled);
    setAnnouncement(next.status === "won" ? msg("session.responseWon")
      : next.status === "lost" ? msg("session.responseLost", { loss: engine().getLossReason(next).title })
      : next.responseChoices.length === 1 ? msg("session.containmentRecorded") : msg("session.assuranceRecorded"));
    // The stand-down panel is the player's arrival point. The review opens on
    // request so the resolution is seen before the analysis.
    afterStep(next);
  }

  function command(choice: "a" | "b") {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().resolveCommand(current, choice);
    setGame(next);
    pulseMeters(current, next);
    setPendingUndo(null);
    afterStep(next, "investigate");
    playFeedback(choice === "a" ? "decision" : "warning", soundEnabled, hapticsEnabled);
    setAnnouncement(msg("session.commandRecorded", { impact: next.impact }));
  }

  function sectorDecision(choice: SetPieceChoice) {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().resolveSetPiece(current, choice);
    setGame(next);
    pulseMeters(current, next);
    setPendingUndo(null);
    afterStep(next, "investigate");
    playFeedback(choice === "a" ? "decision" : "warning", soundEnabled, hapticsEnabled);
    setAnnouncement(msg("session.sectorRecorded", { label: lit(engine().getOperationalLabel(next)), continuity: next.continuity }));
  }

  function focusInfrastructure(nodeId: string) {
    const current = stateRef.current;
    if (!current) return;
    setGame(engine().setInfrastructureFocus(current, nodeId));
    setPendingUndo(null);
  }

  function mapAction(nodeId: string, action: MapAction) {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().resolveMapAction(current, nodeId, action);
    setGame(next);
    pulseMeters(current, next);
    const blockedNow = !!next.pendingDecision || !!next.pendingCommand || !!next.pendingSetPiece;
    setPendingUndo(next.status === "playing" && !blockedNow ? { label: action === "isolate" ? msg("session.undoIsolation") : msg("session.undoMonitoring"), game: current } : null);
    playFeedback(action === "isolate" ? "warning" : "decision", soundEnabled, hapticsEnabled);
    setAnnouncement(next.status === "lost" ? msg("session.lost", { loss: engine().getLossReason(next).title }) : next.mapHistory.at(-1)?.effect ?? msg("session.mapRecorded"));
    afterStep(next);
  }

  function undo() {
    if (!pendingUndo) return;
    setGame(pendingUndo.game);
    setReport(null);
    setInlineReport(null);
    clearMeterPulse();
    setAnnouncement(msg("session.undid", { label: pendingUndo.label }));
    setPendingUndo(null);
  }

  function correlate(ids: [string, string], assessment: "causal" | "coincidental") {
    const current = stateRef.current;
    if (!current) return;
    const next = engine().correlateEvidence(current, ids, assessment);
    setGame(next);
    setPendingUndo(null);
    const correct = next.correlations.at(-1)?.correct;
    playFeedback(correct ? "success" : "failure", soundEnabled, hapticsEnabled);
    setAnnouncement(next.status === "lost" ? msg("session.assessmentLost", { loss: engine().getLossReason(next).title }) : correct ? msg("session.assessmentSupported") : msg("session.assessmentChallenged"));
    afterStep(next);
  }

  function chooseCaseTheory(objective: AdversaryObjectiveId) {
    const current = stateRef.current;
    if (!current) return;
    setGame(engine().setCaseTheory(current, objective));
    setPendingUndo(null);
    setAnnouncement(msg("session.caseTheorySet", { title: lit(adversaryObjectives[objective].title) }));
  }

  function exportProgress() {
    const payload = JSON.stringify({ format: "breach-command-backup", version: 1, campaign, telemetry: readTelemetry(), ledger: readLedger(scenarios.length), session: loadedGame().session.serialiseBackupSession(game, savedSession, guided, fastResolve, botRun, learningId.current) });
    setBackupInput(payload);
    navigator.clipboard?.writeText(payload).then(() => setBackupMessage(msg("session.backupCopied")), () => setBackupMessage(msg("session.backupPrepared")));
  }

  async function importProgress() {
    await loadGame();
    if (!game && !await claimSlot(true)) return;
    try {
      const payload = parseSaveJson(backupInput) as { format?: string; campaign?: unknown; session?: string | null; telemetry?: unknown; ledger?: unknown };
      if (payload.format !== "breach-command-backup") throw new Error("format");
      // A backup without a readable campaign would otherwise restore the empty
      // default over the player's progress and call that a restore.
      if (!loadedGame().session.isCampaignBackup(payload.campaign, scenarios.length)) throw new Error("campaign");
      const nextCampaign = parseCampaign(JSON.stringify(payload.campaign));
      // The operation travels as text too, so it is validated by the same
      // migration the local save goes through before it is allowed to replace
      // anything. An unreadable operation never blocks the campaign restore.
      const restoredSession = typeof payload.session === "string" ? loadedGame().session.parseSession(payload.session) : null;
      setCampaign(nextCampaign);
      campaignRef.current = nextCampaign;
      const storedCampaign = writeStored(CAMPAIGN_KEY, JSON.stringify(nextCampaign));
      let storedTelemetry = true;
      let storedLedger = true;
      // The local record travels with the backup so a tester's device can be
      // read back; an older backup without one leaves this device's record alone.
      if (payload.telemetry && typeof payload.telemetry === "object") {
        const restoredTelemetry = parseTelemetry(payload.telemetry);
        storedTelemetry = writeTelemetry(restoredTelemetry);
        setTelemetry(restoredTelemetry);
      }
      // The personal record travels the same way; an older backup without one
      // leaves this device's record alone.
      if (Array.isArray(payload.ledger)) {
        const restoredLedger = parseLedger(payload.ledger, scenarios.length);
        storedLedger = writeLedger(restoredLedger);
        setLedger(restoredLedger);
      }
      let storedSession = true;
      if (restoredSession) {
        storedSession = parkNewerSave() && writeStored(SESSION_KEY, JSON.stringify(restoredSession));
        if (!storedSession) setStorageNotice(msg("session.storageMemory"));
        unsavedRef.current = storedSession ? null : restoredSession;
        setSavedSession(restoredSession);
        // While an operation is in play its own saves would overwrite the restored
        // one, and returning to assignments would delete it. Hold it until then.
        importedRef.current = game ? restoredSession : null;
      }
      if (!storedCampaign || !storedSession || !storedLedger || !storedTelemetry) setBackupMessage(msg("session.restoredNoStorage"));
      else if (typeof payload.session === "string" && !restoredSession) setBackupMessage(msg("session.restoredWithoutSession"));
      else if (restoredSession && game) setBackupMessage(msg("session.restoredReturn"));
      else if (restoredSession) setBackupMessage(msg("session.restoredReady"));
      else setBackupMessage(msg("session.restored"));
    } catch { setBackupMessage(msg("session.backupNotRecognised")); }
    finally { if (!game) releaseSlot(); }
  }

  // Daily operation gives every commander the same case today, so choosing it
  // also chooses today's case rather than the campaign's next one.
  function chooseMode(next: GameMode) {
    // Leaving Daily goes back to the campaign's own next case; it kept today's.
    if (next === "daily") setScenarioChoice(todaySeed() % scenarios.length);
    // The week's operation is one case at Operational, so a week's results compare.
    else if (next === "weekly") {
      setScenarioChoice(weeklyOperation(new Date(), scenarios.length).scenario);
      setDifficulty("operational");
    }
    else if (mode === "daily" || mode === "weekly") setScenarioChoice(nextCase(campaign, scenarios.length));
    setMode(next);
  }

  function reportLearningFailure() {
    setStorageNotice(msg("session.learningNotKept"));
  }

  function recordProgress(result: Game) {
    if (botRunRef.current || recordedRef.current) return;
    recordedRef.current = true;
    const id = learningId.current;
    const nextLesson = engine().getBeginnerReview(result).next;
    void import("@/lib/learning").then(module => {
      if (!module.recordLearningOperation(result, id, nextLesson)) reportLearningFailure();
    }).catch(reportLearningFailure);
    recordTelemetry(result.status === "won" ? "win" : result.status === "exercise" ? "exercise" : "loss", { scenario: result.scenario });
    setTelemetry(readTelemetry());
    const score = engine().getOutcome(result).breakdown.total;
    // The updater stays pure; the campaign is persisted from the value it
    // produced rather than from inside the reducer.
    removeStored(IRONMAN_OPEN_KEY);
    const before = freshCampaign();
    const updated = recordCampaignResult(before, result, score);
    setCampaignChange(campaignChanges(before, updated, result, score));
    campaignRef.current = updated;
    setCampaign(updated);
    if (!writeStored(CAMPAIGN_KEY, JSON.stringify(updated))) setStorageNotice(msg("session.campaignNotKept"));
    // What the review suggests next, kept so a returning player is met with it.
    const previousLedger = freshLedger();
    const next = engine().recommendNext(result, nextCase(updated, scenarios.length), previousLedger.length === 0);
    const record: LastOperation = { scenario: result.scenario, difficulty: result.difficulty, outcome: result.status as LastOperation["outcome"], ending: result.status === "lost" ? engine().getLossReason(result).title : result.status === "exercise" ? msg("record.endingExercise") : msg("record.endingStoodDown"), score, endedAt: Date.now(), next };
    writeLastOperation(record);
    setLastOperation(record);
    const entry: LedgerEntry = { at: Date.now(), scenario: result.scenario, difficulty: result.difficulty, mode: result.mode, outcome: result.status as LedgerEntry["outcome"], score, hypothesis: engine().getOutcome(result).breakdown.hypothesis, stages: result.revealed.length, turns: result.turns.length, code: operationChallenge(result) };
    const nextLedger = [...previousLedger, entry];
    writeLedger(nextLedger);
    setLedger(nextLedger);
  }

  // Sets up the finished operation again for the Bot Commander, to watch where
  // a reading tested soundly would have gone. Only a reproducible operation can
  // be replayed: an ordinary campaign one drew its chain fresh.
  function replayWithBot(finished: Game) {
    const code = operationChallenge(finished);
    if (!code) return;
    resetToBriefing();
    if (!applyCode(code)) return;
    replayRef.current = { scenario: finished.scenario, variant: finished.variant, campaignRoute: finished.campaignRoute };
    setBotEnabled(true);
    setReplay({ scenario: finished.scenario, difficulty: finished.difficulty });
  }

  // Sets up the assignment the review or the landing page suggested.
  function playRecommended(next: LastOperation["next"]) {
    if (game) resetToBriefing();
    setScenarioChoice(next.scenario);
    setDifficulty(next.difficulty);
  }

  function dismissReport() {
    if (game?.pendingDecision) return;
    setReport(null);
    if (ended) setDebrief(true);
  }

  function resetToBriefing() {
    setCampaignChange([]);
    const imported = importedRef.current;
    importedRef.current = null;
    withdraw(stateRef.current);
    if (imported) {
      if (unsavedRef.current === imported && parkNewerSave() && writeStored(SESSION_KEY, JSON.stringify(imported))) unsavedRef.current = null;
      setSavedSession(imported);
    } else {
      clearStoredSession();
    }
    releaseSlot();
    setGame(null);
    setNewConfirm(false);
    setQuestion(null);
    setReport(null);
    setInlineReport(null);
    setSelected(null);
    setDebrief(false);
    botRunRef.current = false;
    setBotRun(false);
    setBotActive(false);
    setBotPaused(false);
    setBotStatus(msg("session.botWaiting"));
    clearMeterPulse();
    setAdaptiveScore(false);
  }

  // A player who completes all four academy steps has qualified, whether or not
  // they press "Finish tutorial"; the next operation restarted at 1/4 after the
  // card had said "Field qualification complete".
  const academyDone = !!game?.hypothesis && !!game?.turns.length && !!game?.decisions.length && !!game?.caseTheory;
  useEffect(() => {
    if (tutorial && academyDone) writeStored("breach-command.tutorial-complete", "true");
  }, [tutorial, academyDone]);

  function dismissTutorial() {
    setTutorial(false);
    writeStored("breach-command.tutorial-complete", "true");
  }

  function restartTutorial() {
    removeStored("breach-command.tutorial-complete");
    setTutorial(true);
    setSettings(false);
  }

  function clearLocalRecord() {
    clearTelemetry();
    setTelemetry(readTelemetry());
  }

  function setMusic(value: boolean) {
    setMusicEnabled(value);
    setAdaptiveScore(value, game ? Math.max(game.impact, game.objectiveProgress) / 100 : 0.1, game?.scenario ?? scenarioChoice);
  }

  function setVoice(value: boolean) {
    if (value && !botRun) unlockCaptainAudio();
    setVoiceEnabled(value);
  }

  function toggleBotPause() {
    setBotPaused(value => {
      const next = !value;
      setBotStatus(next ? msg("session.botPaused") : msg("session.botResumed"));
      return next;
    });
  }

  function takeControl() {
    setBotActive(false);
    setBotPaused(false);
    setBotEnabled(false);
    setBotStatus(msg("session.botManual"));
    setAnnouncement(msg("session.manualAnnouncement"));
  }

  const executeBotAction = useEffectEvent((action: BotAction) => {
    switch (action.type) {
      case "decision": decide(action.choice); break;
      case "command": command(action.choice); break;
      case "set-piece": sectorDecision(action.choice); break;
      case "response": respond(action.choice); break;
      case "hypothesis": chooseHypothesis(action.hypothesis); break;
      case "case-theory": chooseCaseTheory(action.objective); break;
      case "correlate": correlate(action.evidence, action.assessment); break;
      case "focus": focusInfrastructure(action.nodeId); break;
      case "map": mapAction(action.nodeId, action.action); break;
      case "procedure": run(action.procedure, action.plan); break;
      case "complete": setBotActive(false); break;
    }
  });

  // A save is read by the session's migration, which is in the game bundle, so
  // a first visit with nothing saved never loads it for this. The bundle is
  // usually warm by the time a returning player looks for the Resume button;
  // a start or import waits on the same load, so the newer-build check below
  // still runs before anything is written to the save slot.
  useEffect(() => {
    let cancelled = false;
    if (!readStored(SESSION_KEY) && !readStored(PARKED_SESSION_KEY)) return;
    queueMicrotask(() => { if (!cancelled) setCheckingResume(true); });
    void loadGame().then(({ session: saves }) => {
      if (cancelled) return;
      let stored = readStored(SESSION_KEY);
      // A save an older build parked because it could not read it: once this build
      // can, it goes back in the slot and is offered like any other.
      const parked = readStored(PARKED_SESSION_KEY);
      if (!stored && parked) {
        const restored = saves.parseSession(parked);
        if (restored && (restored.game.status === "playing" || restored.game.status === "response") && writeStored(SESSION_KEY, parked)) {
          removeStored(PARKED_SESSION_KEY);
          stored = parked;
        } else if (!restored && !saves.sessionFromNewerBuild(parked)) removeStored(PARKED_SESSION_KEY);
      }
      if (!stored) return;
      const session = saves.parseSession(stored);
      if (!session && saves.sessionFromNewerBuild(stored)) newerSaveRef.current = stored;
      // Only an operation still in progress is offered. A finished one has nothing
      // left to resume, and opening it landed on a disabled workspace.
      if (session && (session.game.status === "playing" || session.game.status === "response")) setSavedSession(session);
      else if (session) removeStored(SESSION_KEY);
      else if (saves.sessionFromNewerBuild(stored)) setStorageNotice(msg("session.saveFromNewer"));
      else {
        removeStored(SESSION_KEY);
        setStorageNotice(msg("session.saveUnreadable"));
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setCheckingResume(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadTimer = setTimeout(() => {
      const stored = readStored(CAMPAIGN_KEY);
      const loaded = parseCampaign(stored, scenarios.length);
      if (readStored(IRONMAN_OPEN_KEY) !== null) {
        void claimOperation().then(release => {
          if (!release) return;
          try {
            if (!cancelled) recoverIronman();
          } finally { release(); }
        });
      }
      campaignRef.current = loaded;
      setCampaign(loaded);
      // The assignment offered on arrival is the campaign's next case. It began
      // at case 01 on every load, a case already cleared.
      setScenarioChoice(nextCase(loaded, scenarios.length));
      setLastOperation(readLastOperation(scenarios.length));
      setLedger(readLedger(scenarios.length));
      // A first operation starts at Training, the only difficulty that discloses
      // what the team is seeing; without that clue the opening reading is a guess
      // between four routes, which is the wrong first lesson. The player can still
      // choose otherwise before beginning.
      if (loaded.operations === 0) setDifficulty("training");
      if (!storageWritable()) setStorageNotice(msg("session.storageVisit"));
      else if (stored !== null && !campaignReadable(stored)) setStorageNotice(msg("session.campaignUnreadable"));
    }, 0);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? "0"}-${process.env.NEXT_PUBLIC_BUILD_ID ?? "local"}`).catch(() => {});
    return () => { cancelled = true; clearTimeout(loadTimer); };
  }, []);


  // M is "mute": it silences cues and the score together, and brings the cues
  // back. Toggling only the cues left the music playing under a muted game.
  useKeyboardShortcuts(shortcutsEnabled, {
    f: () => setRules(value => !value),
    m: () => {
      if (soundEnabled || musicEnabled || voiceEnabled) {
        setSoundEnabled(false);
        setMusic(false);
        setVoiceEnabled(false);
      } else setSoundEnabled(true);
    },
    g: () => setGuided(value => !value),
  });

  useEffect(() => {
    campaignRef.current = campaign;
  }, [campaign]);

  useEffect(() => {
    stateRef.current = game;
    if (game && musicEnabled) setAdaptiveScore(true, Math.max(game.impact, game.objectiveProgress, 100 - game.sectorHealth) / 100, game.scenario);
  }, [game, musicEnabled]);

  // The save follows the operation and its two saved preferences; persist reads
  // them as they are now.
  const persistGame = useEffectEvent((next: Game) => persist(next));
  useEffect(() => {
    if (!game || botRunRef.current) return;
    if (game.mode === "ironman") {
      // Ironman has no save to resume, only the mark that one is open.
      if (game.turns.length && (game.status === "playing" || game.status === "response")) writeStored(IRONMAN_OPEN_KEY, JSON.stringify({ scenario: game.scenario, seed: game.seed }));
      else if (game.status !== "playing" && game.status !== "response") removeStored(IRONMAN_OPEN_KEY);
      return;
    }
    // If parking failed, neither saving nor finishing the in-memory operation
    // may replace the protected slot. Keep the reference so a later write retries.
    // A finished operation has nothing to resume, so its save is cleared rather
    // than offered on the next visit.
    if (persistGame(game)) return;
    const notice = setTimeout(() => setStorageNotice(msg("session.storageMemory")), 0);
    return () => clearTimeout(notice);
  }, [game, guided, fastResolve]);

  // Another tab's finished operation changes the campaign, the record and the
  // save slot; this tab follows rather than writing over them from its copy.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === CAMPAIGN_KEY && event.newValue !== null && campaignReadable(event.newValue)) {
        const next = parseCampaign(event.newValue, scenarios.length);
        campaignRef.current = next;
        setCampaign(next);
      } else if (event.key === LEDGER_KEY) setLedger(readLedger(scenarios.length));
      else if (event.key === SESSION_KEY && !stateRef.current) {
        if (event.newValue === null) setSavedSession(null);
        else void loadGame().then(({ session: saves }) => {
          const session = saves.parseSession(event.newValue!);
          setSavedSession(session && (session.game.status === "playing" || session.game.status === "response") ? session : null);
        }).catch(() => {});
      }
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  useEffect(() => {
    if (!game || !botActive || botPaused || rolling || missionBriefing || settings || rules || newConfirm || debrief || tutorial || selected) return;
    const delay = prefersReducedMotion() ? 350 : 900;
    // The Bot Commander's policy loads with the first practice run rather than
    // with the page; a change of state before it arrives cancels the step.
    let cancelled = false;
    const timer = setTimeout(() => {
      const current = stateRef.current;
      if (!current) return;
      if (report && !current.pendingDecision) {
        setBotStatus(current.status === "response" ? msg("session.botResponse") : msg("session.botClosing"));
        setReport(null);
        if (["won", "lost", "exercise"].includes(current.status)) setDebrief(true);
        return;
      }
      import("@/lib/game-bot").then(({ chooseBotAction }) => {
        if (cancelled || stateRef.current !== current) return;
        const action = chooseBotAction(current);
        setBotStatus(action.reason);
        executeBotAction(action);
      }).catch(() => setBotStatus(msg("session.botLoadFailed")));
    }, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [game, botActive, botPaused, rolling, missionBriefing, settings, rules, newConfirm, debrief, tutorial, selected, report]);

  useEffect(() => {
    feedbackPrefs.current = { sound: soundEnabled, haptics: hapticsEnabled };
    const stop = () => { stopDice.current?.(); stopDice.current = null; };
    const visibility = () => { if (document.hidden) stop(); };
    if (!soundEnabled) stop();
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [soundEnabled, hapticsEnabled]);

  useEffect(() => () => {
    stopDice.current?.();
    timers.current.forEach(clearTimeout);
  }, []);

  useIncidentStateTool(stateRef);

  // Derived, never stored: the warning can only ever describe the meters as they
  // are now, and it clears itself the moment the operation is no longer running.
  // It names the pressures past their line, not their figures: the turn's own
  // announcement reads the figures, and a warning that changed with every point
  // was read again, assertively, over it on every turn. Now it speaks when a
  // pressure crosses its line and again only when another one does.
  const critical = game && game.status === "playing" ? [
    game.impact >= IMPACT_CRITICAL ? msg("session.warningImpact") : null,
    game.continuity <= CONTINUITY_AT_RISK ? msg("session.warningContinuity", { label: lit(engine().getOperationalLabel(game)) }) : null,
    game.objectiveProgress >= OBJECTIVE_IMMINENT ? msg("session.warningObjective") : null,
  ].filter((part): part is Message => part !== null) : [];
  const criticalAnnouncement = critical.length
    ? msg("session.warning", { pressures: critical.reduceRight((rest, first) => msg("session.sentences", { first, rest })) })
    : null;

  const answer: Message | null = game && question === "scope" ? lit(activeScenario.scope)
    : question === "constraints" ? lit(activeScenario.constraints)
    : question === "impact" ? lit(activeScenario.impact)
    : question === "known" ? msg("session.known", { timeline: lit(activeScenario.timeline), lead: engine().getLead(game!), confirmed: game!.revealed.length ? msg("session.confirmedSoFar", { stages: game!.revealed.map(id => engine().words.attack(id, "title")).reduceRight((rest, first) => msg("session.listComma", { first, rest })) }) : msg("session.noStageConfirmed") })
    : question === "adversary" ? msg("session.adversary", { title: engine().getObjectiveRead(game!).title, detail: engine().getObjectiveRead(game!).detail, state: engine().getAdversaryState(game!), read: engine().getAdversaryRead(game!) })
    : question === "assumptions" ? msg("session.assumptions")
    : null;

  return {
    // Campaign, session and operation state
    game,
    learningId: learningId.current,
    resumed: !!game && game === resumedGame,
    campaign,
    savedSession,
    checkingResume,
    difficulty, setDifficulty,
    scenarioChoice, setScenarioChoice,
    mode, setMode: chooseMode, campaignChange,
    specialist, setSpecialist,
    guided, setGuided,
    fastResolve, setFastResolve,
    actionScope, setActionScope,
    actionIntensity, setActionIntensity,
    challengeInput, setChallengeInput,
    challengeMessage,
    telemetry,
    soundEnabled, setSoundEnabled,
    musicEnabled,
    voiceEnabled, setVoiceEnabled: setVoice,
    voiceHistory,
    voiceDecision,
    hapticsEnabled, setHapticsEnabled,
    highContrast, setHighContrast,
    shortcutsEnabled, setShortcutsEnabled,
    reflectionEnabled, setReflectionEnabled,
    botEnabled, setBotEnabled,
    botRun,
    botActive,
    botPaused,
    botStatus,
    // Turn, report and decision state
    selected, setSelected,
    rolling,
    dieSettled,
    procedureReceipt,
    die,
    report, setReport,
    inlineReport, setInlineReport,
    pendingUndo,
    meterPulse,
    ended,
    // Interface state
    rules, setRules,
    settings, setSettings,
    newConfirm, setNewConfirm,
    missionBriefing, setMissionBriefing,
    debrief, setDebrief,
    tutorial,
    question, setQuestion,
    answer,
    activeWorkspace, setActiveWorkspace,
    storageNotice, setStorageNotice,
    backupInput, setBackupInput,
    backupMessage,
    // Live regions
    announcement,
    criticalAnnouncement,
    // Derived readouts
    activeScenario,
    ScenarioIcon,
    proc,
    config,
    decision,
    guidance,
    trainingPrompt,
    responseProfile,
    outcome,
    activeHypothesis,
    procedureAligned,
    currentAct,
    currentStory,
    currentRouteId,
    currentRoute,
    assignmentCampaign, invest, previewReproducible,
    previewVariant,
    finalEnding,
    challengeCode,
    // Transitions
    start,
    resume,
    run,
    decide,
    chooseHypothesis,
    respond,
    reportLearningFailure,
    command,
    sectorDecision,
    focusInfrastructure,
    mapAction,
    undo,
    correlate,
    chooseCaseTheory,
    loadChallengeCode,
    generateSeed,
    exportProgress,
    importProgress,
    discardSavedSession,
    dismissReport,
    resetToBriefing,
    lastOperation,
    playRecommended,
    ledger,
    replay,
    replayWithBot,
    dismissTutorial,
    restartTutorial,
    clearLocalRecord,
    setMusic,
    toggleBotPause,
    takeControl,
  };
}

export type GameSession = ReturnType<typeof useGameSession>;
