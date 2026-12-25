import { catalogue } from "../catalogue.ts";

export const intelligenceMessages = catalogue({ intelligence: {
  title: "Operator analysis", cadence: "After every third check the operator compares the last two collection plans. A repeated setting can attract a diversion on the next check.",
  history: "Check {check} · {axis} · {result}", scope: "Scope", intensity: "Intensity",
  repeat: "anticipated (−1)", counter: "countered (+1)", none: "No diversion on record.",
  idle: "No active diversion.", signal: "Checks {first} and {second} both used {setting}. The operator is watching {axis}.",
  try: "Rehearse a plan. Only the diversion modifier is shown. Your actual plan stays unchanged.",
  preview: "Diversion modifier · {result}",
} });
