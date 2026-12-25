import { useState } from "react";
import { getAdversaryProfile, procedureIntensities, procedureScopes, type Game, type ProcedurePlan } from "@/lib/advanced-game";
import { operatorRead } from "@/lib/intelligence";
import { register } from "@/lib/i18n";
import { useMessages } from "@/hooks/use-messages";
import { intelligenceMessages } from "@/lib/i18n/en/intelligence";

register(intelligenceMessages);

export default function Intelligence({ game }: { game: Game }) {
  const { t } = useMessages("intelligence");
  const [plan, setPlan] = useState<ProcedurePlan>(game.turns.at(-1)?.plan ?? { scope: "focused", intensity: "balanced" });
  const { history, active } = operatorRead(game, plan);
  const actor = getAdversaryProfile(game);
  const result = (repeat: boolean) => t(repeat ? "repeat" : "counter");
  return <details className="adversary-read">
    <summary>{t("title")}</summary>
    <strong>{actor.title} · {actor.signature}</strong>
    <p>{actor.counterplay}</p>
    <p>{t("cadence")}</p>
    {history.length ? <ol>{history.map(row => <li key={row.check}>{t("history", { check: row.check, axis: t(row.axis === "scope" ? "scope" : "intensity"), result: result(row.repeated) })}</li>)}</ol> : <p>{t("none")}</p>}
    {!active ? <p>{t("idle")}</p> : <>
      <p>{t("signal", { first: game.turns.length - 1, second: game.turns.length, setting: active.axis === "scope" ? procedureScopes[active.last.scope].title : procedureIntensities[active.last.intensity].title, axis: t(active.axis === "scope" ? "scope" : "intensity") })}</p>
      <p>{t("try")}</p>
      <div className="procedure-planner">
        {(["scope", "intensity"] as const).map(axis => <div role="group" key={axis} aria-label={t(axis === "scope" ? "scope" : "intensity")}><div>
          {Object.entries(axis === "scope" ? procedureScopes : procedureIntensities).map(([value, option]) =>
            <button key={value} type="button" aria-pressed={plan[axis] === value} className={plan[axis] === value ? "active" : ""} onClick={() => setPlan({ ...plan, [axis]: value })}>{option.title}</button>)}
        </div></div>)}
      </div>
      <p role="status">{t("preview", { result: result(active.repeated) })}</p>
    </>}
  </details>;
}
