import { useState } from "react";
import type { GameSession } from "@/hooks/use-game-session";
import { allocate, investments, remaining, type Investment } from "@/lib/strategy";
import { useMessages } from "@/hooks/use-messages";
import { register } from "@/lib/i18n";
import { strategyMessages } from "@/lib/i18n/en/strategy";

register(strategyMessages);

export default function Strategy({ session: { campaign, invest } }: { session: GameSession }) {
  const { t } = useMessages("strategy");
  const [selected, select] = useState<Investment>();
  const [result, setResult] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  async function commit() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      setResult(await invest(state => remaining(state) === remaining(campaign) && state[selected] === campaign[selected] ? allocate(state, selected) : state));
    } catch { setResult(false); }
    finally { select(undefined); setBusy(false); }
  }
  return <section className="challenge-console">
    <strong>{t("title", { count: remaining(campaign) })}</strong>
    <p>{t("rule")}</p>
    {remaining(campaign) > 0 && <>
      <section className="procedure-planner"><div><div>{investments.map(key => {
        const next = allocate(campaign, key);
        return <button key={key} disabled={busy || next === campaign} aria-pressed={selected === key} className={selected === key ? "active" : ""} onClick={() => { select(key); setResult(undefined); }}>
          <strong>{t(key === "readiness" ? "readiness" : key === "leadershipTrust" ? "leadership" : "threads")}</strong>
          <small>{t(key === "readiness" ? "readinessEffect" : key === "leadershipTrust" ? "trustEffect" : "threadEffect", { before: campaign[key], after: next[key] })}</small>
        </button>;
      })}</div></div></section>
      <button className="secondary-button" disabled={busy || !selected || allocate(campaign, selected) === campaign} onClick={commit}>{t("commit")}</button>
    </>}
    <p role="status">{result !== undefined && t(result ? "saved" : "failed")}</p>
  </section>;
}
