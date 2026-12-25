import { useState } from "react";
import { useMessages } from "@/hooks/use-messages";
import { register } from "@/lib/i18n";
import { challengeBoardMessages } from "@/lib/i18n/en/challenge-board";
import { challengeResults, compareResults, readOpponent, resultLine, type Result } from "@/lib/challenge-board";
import { scenarios, difficulties } from "@/lib/scenarios";
import type { LedgerEntry } from "@/lib/ledger";
import styles from "./challenge-board.module.css";

register(challengeBoardMessages);

type Download = (name: string, text: string, type: string) => void;

export function ChallengeBoard({ entries, download }: { entries: LedgerEntry[]; download: Download }) {
  const { t } = useMessages("challengeBoard");
  const [mode, setMode] = useState<"daily" | "weekly">("daily");
  const [count, setCount] = useState(5);
  const rows = challengeResults(entries, mode);
  const wins = rows.filter(row => row.outcome === "won");
  const mean = Math.round(rows.reduce((total, row) => total + row.score, 0) / (rows.length || 1));
  const cases = new Set(wins.map(row => row.scenario)).size;
  return <div className={styles.board}>
    <div role="group" aria-label={t("period")}>
      {(["daily", "weekly"] as const).map(id => <button key={id} aria-pressed={mode === id} onClick={() => { setMode(id); setCount(5); }}>{id === "daily" ? t("daily") : t("weekly")}</button>)}
    </div>
    <p>{t("local")}</p>
    {!rows.length ? <p>{t("empty")}</p> : <>
      <p role="status">{t("stats", { count: rows.length, wins: wins.length, mean })}</p>
      <strong>{t("achievements")}</strong>
      <ul>{[
        [t("first"), wins.length > 0],
        [t("distinction"), wins.some(row => row.score >= 90)],
        [t("range", { cases: Math.min(3, cases) }), cases >= 3],
      ].map(([label, earned]) => <li key={String(label)}>{label} · {earned ? t("earned") : t("open")}</li>)}</ul>
      <ol>{rows.slice(0, count).map(row => <li key={row.code}>
        <strong>{scenarios[row.scenario].title}</strong> · {difficulties[row.difficulty].title}
        <p>{row.outcome === "won" ? t("won") : t("lost")} · {t("points", { score: row.score, turns: row.turns })}</p>
        <Compare entry={row} download={download} />
      </li>)}</ol>
      {rows.length > count && <button onClick={() => setCount(count + 5)}>{t("more")}</button>}
    </>}
  </div>;
}

function Compare({ entry, download }: { entry: Result & LedgerEntry; download: Download }) {
  const { t } = useMessages("challengeBoard");
  const [input, setInput] = useState("");
  const other = readOpponent(input, entry.code);
  const order = other && compareResults(entry, other);
  return <details>
    <summary>{t("share")}</summary>
    <label>{t("report")}<textarea readOnly rows={2} value={resultLine(entry)} onFocus={event => event.currentTarget.select()} /></label>
    <button onClick={() => download("breach-command-result.txt", [
      scenarios[entry.scenario].title, difficulties[entry.difficulty].title,
      t("points", { score: entry.score, turns: entry.turns }),
      t("detail", { stages: entry.stages, reading: entry.hypothesis }), resultLine(entry),
    ].join("\n"), "text/plain")}>{t("download")}</button>
    <p>{t("private")}</p>
    <label>{t("paste")}<input maxLength={120} value={input} onChange={event => setInput(event.target.value)} /></label>
    <p role="status">{input.trim() && (order === null ? t("invalid") : order === 0 ? t("draw") : order < 0 ? t("ahead") : t("behind"))}</p>
  </details>;
}
