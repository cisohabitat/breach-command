import type { CampaignState } from "./campaign.ts";

export const investments = ["readiness", "leadershipTrust", "unresolvedThreads"] as const;
export type Investment = typeof investments[number];

export function remaining(state: CampaignState) {
  return Math.max(0, state.completed.length - (state.reservesSpent ?? 0));
}

export function allocate(state: CampaignState, key: Investment): CampaignState {
  if (!remaining(state) || !investments.includes(key)) return state;
  const value = key === "unresolvedThreads" ? Math.max(0, state[key] - 1) : Math.min(100, state[key] + 10);
  if (value === state[key]) return state;
  return { ...state, [key]: value, reservesSpent: (state.reservesSpent ?? 0) + 1 };
}
