import { catalogue } from "../catalogue.ts";

export const strategyMessages = catalogue({ strategy: {
  title: "Strategic command · Reserves left {count}",
  rule: "Clearing each case for the first time earns one reserve. Spending it permanently changes campaign standing. Shared codes start fresh.",
  readiness: "Train responders", leadership: "Brief leadership", threads: "Close lingering access",
  readinessEffect: "Readiness {before} → {after}. At 75 you gain a turn.",
  trustEffect: "Trust {before} → {after}. At 75 you start with less impact.",
  threadEffect: "Open threads {before} → {after}. Fewer threads reduce starting pressure.",
  commit: "Spend one reserve", saved: "Reserve committed.", failed: "Could not commit. Check storage and other open operations, then retry.",
} });
