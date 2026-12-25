import { catalogue } from "../catalogue.ts";

export const parallelIncidentMessages = catalogue({ parallelIncident: {
  title: "Parallel alert · {asset} · {shift}",
  payroll: "Payroll", contracts: "Contracts", roster: "Staff roster", night: "Night shift", day: "Day shift",
  start: "A staff badge opened the records room. Give one order alongside each check. Decide on check three.",
  opened: "The badge holder opened the register. One enquiry remains before the decision.",
  queued: "A copy is queued for dispatch. Decide on check three.",
  rule: "A badge mismatch means theft, even with a permit. A match means staff use. Only a valid permit authorises it.",
  permit: "Read work permit (+{cost} impact)", badge: "Verify badge holder (+{cost} impact)",
  staff: "The approvals desk is short of staff.", guard: "Security is covering two buildings.",
  wait: "Skip enquiry (free)", defer: "Leave unresolved (+12 impact)",
  matched: "Security confirmed the assigned employee used the badge.", mismatch: "Security saw a different person use the badge.",
  approved: "A permit covers this copy.", denied: "No permit covers this copy.",
  clear: "Authorised work", insider: "Insider misuse", stolen: "Stolen badge",
  risk: "Correct decisions are free. Blocking authorised work costs 10 continuity. Missing a threat adds 12 impact.",
  order: "Choose an order to enable the procedure", decide: "Classify the alert to enable the procedure",
  result: "Finding — {finding}. Your order — {order}.",
  right: "Correct decision. No additional cost.", disruption: "Legitimate work stopped (−10 continuity).", missed: "Dispatch went unchecked (+12 impact).",
  closed: "The main investigation ended before dispatch. No verdict was recorded.",
} });
