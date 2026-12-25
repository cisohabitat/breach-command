import { catalogue } from "../catalogue.ts";
export const challengeBoardMessages = catalogue({ challengeBoard: {
  period: "Choose leaderboard", daily: "Daily", weekly: "Weekly",
  local: "This device only. The first recorded result per current challenge code counts. Exercises are excluded. Wins rank first, then higher scores, then fewer checks.",
  empty: "Finish a challenge in this mode to start your board. Choose it in Advanced operation settings.",
  stats: "Recorded challenges: {count} · Wins: {wins} · Mean score: {mean}/100",
  achievements: "Achievements", first: "First victory", distinction: "Win with 90 points", range: "Win across three cases ({cases}/3)",
  earned: "Earned", open: "In progress", won: "Won", lost: "Lost", points: "{score}/100 · Checks: {turns}",
  more: "Show more results", share: "Share or compare", report: "Copy this result line (code, outcome, score, checks)",
  download: "Download result report", detail: "Stages confirmed: {stages}/4 · Reading score: {reading}/10",
  private: "Send the line yourself. Comparisons are self-reported, temporary and do not affect your record.",
  paste: "Paste a result for this code", invalid: "Use a complete result line with the same challenge code.",
  draw: "The results are tied.", ahead: "Your result ranks higher.", behind: "The other result ranks higher.",
} });
