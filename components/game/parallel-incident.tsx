import type { Game } from "@/lib/advanced-game";
import { parallelRead, validOrder, type ParallelOrder } from "@/lib/parallel";
import { useMessages } from "@/hooks/use-messages";
import { register } from "@/lib/i18n";
import { parallelIncidentMessages } from "@/lib/i18n/en/parallel-incident";

register(parallelIncidentMessages);

export default function ParallelIncident({ game, through = game.turns.length, order, choose }: {
  game: Game; through?: number; order?: ParallelOrder; choose?: (order: ParallelOrder) => void;
}) {
  const { t } = useMessages("parallelIncident");
  const { asset, night, costs, matched, approved, decision, finding } = parallelRead(game, through);
  const choices: ParallelOrder[] = through < 2 ? ["badge", "permit", "wait"] : ["clear", "insider", "stolen", "wait"];
  function label(value: ParallelOrder) {
    if (value === "badge" || value === "permit") return t(value === "badge" ? "badge" : "permit", { cost: costs[value] });
    if (value === "wait") return t(through >= 2 ? "defer" : "wait");
    return t(value === "clear" ? "clear" : value === "insider" ? "insider" : "stolen");
  }
  return <section className="procedure-planner">
    <strong>{t("title", { asset: t(asset === 0 ? "payroll" : asset === 1 ? "contracts" : "roster"), shift: t(night ? "night" : "day") })}</strong>
    {!finding && <p>{game.status !== "playing" && through === game.turns.length ? t("closed") : t(through === 0 ? "start" : through === 1 ? "opened" : "queued")}</p>}
    {matched !== null && <p>{t(matched ? "matched" : "mismatch")}</p>}
    {approved !== null && <p>{t(approved ? "approved" : "denied")}</p>}
    {finding && decision && <>
      <p>{t("result", { finding: label(finding), order: label(decision) })}</p>
      <strong>{t(finding === decision ? "right" : finding === "clear" && decision !== "wait" ? "disruption" : "missed")}</strong>
    </>}
    {choose && <>
      <p>{t("rule")}</p>
      <p>{through === 2 ? t("risk") : t(costs.badge > 1 ? "guard" : "staff")}</p>
      <div role="group" aria-label={t(through === 2 ? "decide" : "order")}>
        <span className="eyebrow">{t(through === 2 ? "decide" : "order")}</span>
        <div>{choices.filter(value => validOrder(game, value)).map(value =>
          <button key={value} type="button" aria-pressed={value === order} className={order === value ? "active" : ""} onClick={() => choose(value)}><strong>{label(value)}</strong></button>)}</div>
      </div>
    </>}
  </section>;
}
