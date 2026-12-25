import { registerContent } from "./i18n/content/registry.ts";
// The fatigue at which a specialist's bonus stops applying. The roll, its
// preview and the deployment screen all read it here; it sits with the
// specialists so the assignment screen reads it without the engine.
export const SPECIALIST_EXHAUSTED_AT = 5;

export type GameMode = "campaign" | "daily" | "weekly" | "ironman" | "escalation" | "expert" | "parallel";
export type SpecialistId = "hunter" | "forensics" | "identity" | "ot" | "continuity" | "communications";
export type ProcedureScope = "focused" | "enterprise";
export type ProcedureIntensity = "rapid" | "balanced" | "exhaustive";
export type ProcedurePlan = { scope: ProcedureScope; intensity: ProcedureIntensity; parallel?: import("./parallel.ts").ParallelOrder };
export type AdversaryObjectiveId = "exfiltration" | "disruption" | "fraud" | "espionage" | "preposition";

export const gameModes: Record<GameMode, { title: string; description: string; reward: number }> = {
  campaign: { title: "Campaign", description: "Persistent readiness, trust and team fatigue carry between incidents.", reward: 1 },
  daily: { title: "Daily operation", description: "A fixed incident seed gives every commander the same case today.", reward: 1.15 },
  weekly: { title: "Weekly operation", description: "One case and seed at Operational for the whole week, so a week's commanders can compare results by its code.", reward: 1.2 },
  ironman: { title: "Ironman", description: "No mid-incident save and one fewer turn. Decisions are final.", reward: 1.35 },
  escalation: { title: "Escalation", description: "Begin under pressure against an actor already moving.", reward: 1.4 },
  expert: { title: "Expert", description: "No coaching or suggested evidence, and every roll is one harder (−1).", reward: 1.5 },
  parallel: { title: "Parallel incidents", description: "Work a second alert alongside this case. Trace a badge and a permit, then judge the alert on your third check.", reward: 1 },
};

export const specialists = {
  hunter: { title: "Threat hunter", role: "Cross-source behaviour", procedures: ["hunt", "network", "intel"], ability: "+1 when using hunting, network or intelligence evidence." },
  forensics: { title: "Forensics lead", role: "Host and artefact reconstruction", procedures: ["forensic", "endpoint", "server"], ability: "+1 when using endpoint, server or forensic evidence." },
  identity: { title: "Identity specialist", role: "Accounts, tokens and trust", procedures: ["identity", "cloud", "email"], ability: "+1 when using identity, cloud or email evidence." },
  ot: { title: "OT security engineer", role: "Operational technology boundaries", procedures: ["network", "firewall", "server"], ability: "+1 on boundary evidence and reduces sector degradation." },
  continuity: { title: "Continuity lead", role: "Service consequence management", procedures: ["server", "cloud", "network"], ability: "Reduces continuity and sector-health losses from investigative delay." },
  communications: { title: "Communications lead", role: "Leadership and stakeholder confidence", procedures: ["intel", "email", "identity"], ability: "Reduces business pressure and improves leadership decisions." },
} as const;

export const procedureScopes = {
  focused: { title: "Focused", description: "Test the reading with no extra roll penalty.", modifier: 0, impact: 0, objective: -2 },
  enterprise: { title: "Enterprise", description: "Reduce actor progress further; add business pressure and a roll penalty.", modifier: -1, impact: 4, objective: -5 },
} as const;

export const procedureIntensities = {
  rapid: { title: "Rapid", description: "Less immediate business pressure, but a roll penalty. Still one turn.", modifier: -1, impact: -2, cooldown: 0 },
  balanced: { title: "Balanced", description: "No extra roll or pressure cost.", modifier: 0, impact: 0, cooldown: 0 },
  exhaustive: { title: "Exhaustive", description: "Increase confidence, but consume time and specialist capacity.", modifier: 2, impact: 5, cooldown: 1 },
} as const;

// `outbound` explains how the confirmed outbound stage serves the assessed
// objective. Without it a chain ending in exfiltration can look disconnected
// from an objective of disruption or pre-positioning, when in practice the same
// channel carries the operator's commands and the information used to time the
// effect.
export const adversaryObjectives = {
  exfiltration: { title: "Strategic data theft", tell: "The actor is staging and moving high-value information.", pressure: "DATA EXPOSURE", outbound: "The outbound stage is the objective itself: the channel carries the collected material out, and its volume and timing are the measure of what was lost." },
  disruption: { title: "Service disruption", tell: "The actor is positioning to interrupt an essential service.", pressure: "DISRUPTION READINESS", outbound: "The outbound stage serves disruption twice over: it carries the operator's commands to the systems that will be interrupted, and it removes the configuration and scheduling detail needed to time the interruption for maximum effect." },
  fraud: { title: "Financial manipulation", tell: "The actor is seeking trusted transactions and approval paths.", pressure: "FRAUD POSITION", outbound: "The outbound stage carries approval patterns, counterparty detail and timing out, and carries instructions back in, so the manipulation can be made to look routine." },
  espionage: { title: "Long-term collection", tell: "The actor values durable access and low-noise collection.", pressure: "COLLECTION POSITION", outbound: "The outbound stage is the collection pipeline: low and slow by design, sized to stay under the thresholds that would expose it." },
  preposition: { title: "Strategic pre-positioning", tell: "The actor is mapping dependencies for later operational effect.", pressure: "PRE-POSITIONING", outbound: "The outbound stage is reconnaissance leaving, not value: dependency maps, contact paths and operating schedules that make a later effect precise. Its modest volume is the point, not a reassurance." },
} as const;

// Each sector now combines a distinct base loss with its own mechanical terms,
// so the rule text describes real behaviour: how fast the sector decays, what
// relieves it, and how containment and scope affect it.
export type SectorSystem = {
  title: string; unit: string; rule: string;
  // The same meter in plain words, for the mission brief: what it measures for
  // the people who depend on it, before any of the mechanics in `rule`.
  plain: string; baseLoss: number; transmissions: string[];
  tempoWeight: number; revealRelief: number; failureCost: number; exposureBias: number;
  boundaryRelief: number; lateBias: number; enterpriseBias: number; focusedBias: number;
  enterpriseObjective: number; commsRecovery: number; exhaustiveContinuity: number;
  containmentCost: number; monitoringRecovery: number;
};

export const sectorSystems: SectorSystem[] = [
  { title: "Business confidence margin", unit: "BUSINESS CONFIDENCE", rule: "Identity and cloud exposure erodes business confidence fastest; monitoring restores a little, while isolating a control path adds administrative cost.", plain: "How far the business still trusts its shared IT services: sign-in, email and the applications staff rely on.", baseLoss: 4, tempoWeight: 1, revealRelief: 5, failureCost: 2, exposureBias: 2, boundaryRelief: 0, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 2, monitoringRecovery: 2, transmissions: ["Payroll owners request a confidence assessment.", "Privileged access owners begin an emergency review."] },
  { title: "Clinical service margin", unit: "PATIENT SERVICE MARGIN", rule: "Containment cuts deepest here: every isolation costs clinical margin, failed analysis costs more, and exhaustive analysis taxes continuity.", plain: "How much room the hospital has left to keep treating patients safely while systems are disrupted.", baseLoss: 5, tempoWeight: 1, revealRelief: 4, failureCost: 3, exposureBias: 0, boundaryRelief: 0, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 3, containmentCost: 4, monitoringRecovery: 1, transmissions: ["Clinical operations asks whether scheduling can remain online.", "The duty manager reports growing workstation delays."] },
  { title: "Operational support integrity", unit: "OT SUPPORT INTEGRITY", rule: "Successful boundary investigation protects support integrity and monitoring recovers it fastest, but any isolation erodes engineering support.", plain: "Whether the engineers who support the plant's control systems can still do so safely.", baseLoss: 4, tempoWeight: 1, revealRelief: 4, failureCost: 2, exposureBias: 0, boundaryRelief: 2, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 3, monitoringRecovery: 3, transmissions: ["Plant operations confirms generation remains stable.", "The supplier cannot validate the remote session."] },
  { title: "Terminal schedule margin", unit: "TERMINAL SCHEDULE", rule: "The schedule margin runs down quickly: adversary tempo counts double and capacity falls faster from the fourth turn onward.", plain: "How much of the port's working window is left to move cargo before vessels are delayed.", baseLoss: 5, tempoWeight: 2, revealRelief: 3, failureCost: 2, exposureBias: 0, boundaryRelief: 0, lateBias: 1, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 3, monitoringRecovery: 2, transmissions: ["Vessel planners ask whether partner bookings remain trusted.", "The terminal approaches its next operating cut-off."] },
  { title: "Tenant trust boundary", unit: "TENANT TRUST", rule: "Control-plane and identity exposure widens tenant risk fastest; enterprise-scope hunting advances the attacker objective and monitoring reassures little.", plain: "How confident the customers who share the cloud platform can be that they are kept apart from one another.", baseLoss: 5, tempoWeight: 1, revealRelief: 5, failureCost: 2, exposureBias: 3, boundaryRelief: 0, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 3, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 2, monitoringRecovery: 1, transmissions: ["A second tenant reports an unusual control-plane event.", "Transfer volume continues to rise without a deployment record."] },
  { title: "Shared-service confidence", unit: "DEPENDENCY CONFIDENCE", rule: "Unverified trust propagates to dependent organisations: failed analysis costs the most confidence, and a focus too narrow for the shared path loses more.", plain: "How far the organisations that depend on this shared service still trust it.", baseLoss: 5, tempoWeight: 1, revealRelief: 4, failureCost: 3, exposureBias: 0, boundaryRelief: 1, lateBias: 0, enterpriseBias: 0, focusedBias: 2, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 2, monitoringRecovery: 2, transmissions: ["A dependent organisation requests confirmed indicators.", "Shared support teams report conflicting identity records."] },
  { title: "Public transaction capacity", unit: "PUBLIC SERVICE CAPACITY", rule: "Public demand constrains disruptive containment: a communications lead protects capacity, while isolation is more disruptive than usual.", plain: "How much of the public service people can still use to complete their transactions.", baseLoss: 4, tempoWeight: 1, revealRelief: 5, failureCost: 2, exposureBias: 0, boundaryRelief: 0, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 2, exhaustiveContinuity: 0, containmentCost: 3, monitoringRecovery: 2, transmissions: ["The public transaction peak begins in forty minutes.", "Two agencies request a common operating picture."] },
  { title: "Core network stability", unit: "NETWORK STABILITY", rule: "Core stability decays fastest of all sectors, but successful network, firewall or DNS analysis restores it quickly.", plain: "How stable the core network is for the customers whose calls and data cross it.", baseLoss: 7, tempoWeight: 1, revealRelief: 4, failureCost: 2, exposureBias: 0, boundaryRelief: 3, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 3, monitoringRecovery: 2, transmissions: ["Network operations sees instability in a neighbouring domain.", "Customer-impact indicators begin to rise."] },
  { title: "Process safety margin", unit: "PROCESS SAFETY MARGIN", rule: "The safety margin is the most resilient to delay, but enterprise-scope actions and any isolation erode it sharply.", plain: "How much safety margin the treatment process has before water quality is put at risk.", baseLoss: 3, tempoWeight: 1, revealRelief: 5, failureCost: 2, exposureBias: 0, boundaryRelief: 1, lateBias: 0, enterpriseBias: 3, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 4, monitoringRecovery: 3, transmissions: ["Operators move one process area to manual supervision.", "Engineering requests confirmation that safety logic is unaffected."] },
  { title: "Clearing-window integrity", unit: "CLEARING INTEGRITY", rule: "Integrity erodes with delay and failure: adversary tempo counts double and every failed procedure adds an extra integrity cost.", plain: "Whether payments can still be settled correctly before the clearing window closes.", baseLoss: 6, tempoWeight: 2, revealRelief: 3, failureCost: 3, exposureBias: 0, boundaryRelief: 0, lateBias: 0, enterpriseBias: 0, focusedBias: 0, enterpriseObjective: 0, commsRecovery: 0, exhaustiveContinuity: 0, containmentCost: 2, monitoringRecovery: 1, transmissions: ["Fraud operations identifies several unusual approvals.", "The clearing cut-off is approaching."] },
];

export const objectiveRotation: AdversaryObjectiveId[][] = [
  ["espionage", "exfiltration"], ["disruption", "espionage"], ["preposition", "disruption"], ["exfiltration", "disruption"], ["exfiltration", "espionage"],
  ["preposition", "espionage"], ["disruption", "espionage"], ["disruption", "preposition"], ["preposition", "disruption"], ["fraud", "exfiltration"],
];

export function objectiveForScenario(scenario: number, pick: number): AdversaryObjectiveId {
  const choices = objectiveRotation[scenario] ?? objectiveRotation[0];
  return choices[pick % choices.length];
}

export function modeRandom(mode: GameMode, scenario: number, now = new Date()) {
  if (mode !== "daily") return undefined;
  const stamp = Number(`${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`) + scenario * 997;
  let state = stamp >>> 0;
  return (max: number) => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state % max;
  };
}

// The week's operation, chosen from the week that began on the most recent
// Monday (UTC). Its seed cannot meet a daily seed, which is a plain date, and
// its case steps through the ten in order, a different one each week.
export function weekStart(now: Date) {
  const day = (now.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
}

export function weeklyOperation(now: Date, cases: number) {
  const monday = weekStart(now);
  const stamp = `${monday.getUTCFullYear()}${String(monday.getUTCMonth() + 1).padStart(2, "0")}${String(monday.getUTCDate()).padStart(2, "0")}`;
  const week = Math.floor(monday.getTime() / (7 * 86400000));
  return { seed: Number(`7${stamp}`), scenario: ((week % cases) + cases) % cases, difficulty: "operational" as const, startsOn: stamp };
}

// The words of these tables are a locale's to replace (lib/i18n/content/).
// The specialists by name, as the deployment screen and the debrief address them.
export const namedSpecialists: Record<SpecialistId, { name: string; callsign: string; voice: string }> = {
  hunter: { name: "Maya Chen", callsign: "TRACE", voice: "I will test behaviour across the evidence boundary." },
  forensics: { name: "Elias Ward", callsign: "ARCHIVE", voice: "Preserve the sequence before the system changes again." },
  identity: { name: "Noor Rahman", callsign: "TRUST", voice: "A valid credential is not the same as a valid action." },
  ot: { name: "Daniel Koh", callsign: "RELAY", voice: "Keep cyber action inside the safe operating envelope." },
  continuity: { name: "Sofia Reyes", callsign: "ANCHOR", voice: "Protect the service while the team reduces uncertainty." },
  communications: { name: "Marcus Bell", callsign: "SIGNAL", voice: "I will keep decisions clear, factual and timely." },
};

registerContent({ gameModes, specialists, namedSpecialists, procedureScopes, procedureIntensities, adversaryObjectives, sectorSystems });
