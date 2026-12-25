import { ParallelPanel } from "./parallel-panel";
import { useRef, useState, type ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { describePart, getDiscriminatingRead, getModifierBreakdown, procedureIntensities, procedureScopes, readyForTheory, readyToCorrelate, sectorSystems, type ProcedureIntensity, type ProcedureScope, meterEffect, type Effect } from "@/lib/advanced-game";
import type { GameSession } from "@/hooks/use-game-session";
import { Glossed } from "@/components/game/glossed";
import { EffectList } from "@/components/game/effect-list";
import { useMessages } from "@/hooks/use-messages";
import { actionSheetMessages } from "@/lib/i18n/en/action-sheet";
import { register } from "@/lib/i18n";

register(actionSheetMessages);

// A plan's change to this roll, in the words EffectList reads.
const rollLine = (modifier: number): Effect => ({ kind: "roll", which: "this", amount: modifier, cap: null });

export function ActionSheet({ session }: { session: GameSession }) {
  const { t, rich, say } = useMessages("actionSheet");
  const {
    proc, rolling, setSelected, game, run,
    actionScope, setActionScope, actionIntensity, setActionIntensity, procedureAligned, config,
  } = session;
  const [choice, setChoice] = useState<{ game: NonNullable<typeof game>; order: import("@/lib/parallel").ParallelOrder }>();
  const parallel = game?.mode === "parallel" && game.turns.length < 3;
  const order = parallel && choice?.game === game ? choice?.order : undefined;
  const content = useRef<HTMLDivElement>(null);

  // Expert operations disable guidance entirely, so the read is withheld there.
  const read = proc && game && game.mode !== "expert" ? getDiscriminatingRead(game, proc.id) : null;
  const breakdown = proc && game ? getModifierBreakdown(game, proc.id, { scope: actionScope, intensity: actionIntensity }) : null;
  const opening = game && session.guidance === "training" && game.turns.length < 2 && !readyForTheory(game) && !readyToCorrelate(game);
  const planner = game && <div className="procedure-planner">
    <div role="group" aria-label={t("scope2")}><span className="eyebrow">{t("scope2")}</span><div>{(Object.keys(procedureScopes) as ProcedureScope[]).map(id => <button key={id} type="button" aria-pressed={actionScope === id} className={actionScope === id ? "active" : ""} onClick={() => setActionScope(id)}><strong>{procedureScopes[id].title}{actionScope === id && <b className="plan-selected">{t("selected")}</b>}</strong><small>{procedureScopes[id].description}</small><EffectList className="plan-effects" items={[rollLine(procedureScopes[id].modifier), meterEffect(game, "impact", procedureScopes[id].impact), meterEffect(game, "objective", procedureScopes[id].objective)]} /></button>)}</div></div>
    <div role="group" aria-label={t("intensity")}><span className="eyebrow">{t("intensity")}</span><div>{(Object.keys(procedureIntensities) as ProcedureIntensity[]).map(id => <button key={id} type="button" aria-pressed={actionIntensity === id} className={actionIntensity === id ? "active" : ""} onClick={() => setActionIntensity(id)}><strong>{procedureIntensities[id].title}{actionIntensity === id && <b className="plan-selected">{t("selected")}</b>}</strong><small>{procedureIntensities[id].description}</small><EffectList className="plan-effects" items={[rollLine(procedureIntensities[id].modifier), meterEffect(game, "impact", procedureIntensities[id].impact), !!procedureIntensities[id].cooldown && t("sourceRestsLonger", { count: procedureIntensities[id].cooldown })]} /></button>)}</div></div>
  </div>;

  return (
    <Sheet open={!!proc && !rolling} onOpenChange={open => { if (!open) setSelected(null); }}>
      <SheetContent
        ref={content}
        className="action-sheet"
        data-procedure={proc?.id}
        side="right"
        // The first tabbable control in this sheet is a plan toggle, so the dialog's own
        // autofocus would put the keys used to read a dialog — Space to scroll, Tab to
        // browse — onto controls that silently change the plan. Rapid sits two tabs away.
        onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus(); }}
        onFocusCapture={event => {
          const target = event.target;
          // Native Tab scrolling knows the sheet's edge, but not the footer
          // covering it. Wait for that scroll, then reveal keyboard focus above
          // the actual footer height, including long translations and zoom.
          requestAnimationFrame(() => {
            const sheet = content.current;
            const footer = sheet?.querySelector<HTMLElement>(".procedure-commit");
            if (!sheet || !footer || target === sheet || document.activeElement !== target || footer.contains(target) || !target.matches(":focus-visible")) return;
            const covered = target.getBoundingClientRect().bottom - footer.getBoundingClientRect().top + 8;
            if (covered > 0) sheet.scrollTop += covered;
          });
        }}
      >
        <SheetHeader><SheetTitle>{proc?.title}</SheetTitle><SheetDescription>{proc && <Glossed text={proc.description} />}</SheetDescription></SheetHeader>
        {proc && game && <p className="carried-plan" role="status">{game.turns.length ? t("carriedFromYour") : t("startingPlan")}<strong>{procedureScopes[actionScope].title}{t("scope")}</strong>{t("and")}<strong>{procedureIntensities[actionIntensity].title}{t("analysis")}</strong>. {game.turns.length ? t("theseStaySelected") : t("changeThemIn")}</p>}
        {breakdown?.adaptation && <p className="relationship-helper" role="status"><strong>{say(describePart(breakdown.adaptation))}. </strong>{say(breakdown.adaptation.detail)}</p>}
        {proc && game && game.mode !== "expert" && (game.scenario === 3 || game.scenario === 9) && <p className="relationship-helper collection-guidance">{sectorSystems[game.scenario].rule}</p>}
        {proc && game && <>
          <div className="action-note"><span className="eyebrow">{t("hypothesisCheck")}</span><p><Glossed text={proc.question} /></p></div>
          <div className={`alignment-notice ${procedureAligned ? "aligned" : ""} ${read ? `level-${read.level}` : ""}`}>
            <span>
              {read && <strong>{say(read.label)}. </strong>}
              {read ? say(read.detail) : procedureAligned ? t("thisProcedureTests") : t("thisProcedureDoes")}
            </span>
          </div>
          {/* What the roll needs sits above the plan that changes it: below the
              planner it was under the pinned run button on a tablet. */}
          {/* One typed line of the procedure form, not a row of big-number tiles. */}
          <p className="roll-preview">{t("roll")}<b>d20 {(breakdown?.total ?? 0) < 0 ? "−" : "+"} {Math.abs(breakdown?.total ?? 0)}</b>{rich("needBB", { threshold: config.threshold }, { b: chunk => <b>{chunk}</b> })}</p>
          {breakdown && (
            <details className="modifier-details">
              <summary>{t("howThisModifier")}<span>{breakdown.parts.filter(part => part.value !== 0 || part.shown).map(part => say(describePart(part))).join(", ") || (breakdown.parts.some(part => part.suppressed) ? t("oneBonusIs") : t("nothingApplies"))}</span></summary>
              <ul className="modifier-breakdown">
                {breakdown.parts.filter(part => part.value !== 0 || part.suppressed || part.shown).map(part => (
                  <li key={say(part.label)} className={part.suppressed ? "suppressed" : ""}><span>{say(part.label)}</span><strong>{part.suppressed ? "—" : `${part.value < 0 ? "−" : "+"}${Math.abs(part.value)}`}</strong><small>{say(part.detail)}</small></li>
                ))}
                {breakdown.parts.every(part => part.value === 0 && !part.suppressed && !part.shown) && <li><span>{t("noModifiersApply")}</span><strong>0</strong><small>{t("thisIsPlain")}</small></li>}
              </ul>
            </details>
          )}
          {opening ? <OpeningPlan key={proc.id} expanded={actionScope !== "focused" || actionIntensity !== "balanced"}>{planner}</OpeningPlan> : planner}
          <details className="modifier-details" key={proc.id}>
            <summary>{t("checkDetails")}</summary>
            <p className="muted small">{t("successRevealsStage")}</p>
            <p className="relationship-helper">{t("evidenceConfidence")}</p>
          </details>
          {parallel && game && <ParallelPanel game={game} order={order} choose={order => setChoice({ game, order })} />}
          <div className="procedure-commit">
            <strong>{proc.title}</strong>
            <small>{t("commitPlan", { scope: procedureScopes[actionScope].title, intensity: procedureIntensities[actionIntensity].title })}</small>
            <p id="procedure-turn-cost">{t("turnCost")}</p>
            <button className="primary-button full" aria-describedby="procedure-turn-cost" disabled={parallel && !order} onClick={() => run(proc.id, order ? { scope: actionScope, intensity: actionIntensity, parallel: order } : undefined)}>{t("runProcedure")}</button>
          </div>
        </>}
      </SheetContent>
    </Sheet>
  );
}

function OpeningPlan({ expanded, children }: { expanded: boolean; children: ReactNode }) {
  const { t } = useMessages("actionSheet");
  // Seed once from the carried plan; returning to defaults must not close a
  // disclosure around the focused control. Thereafter the player owns it.
  const [open, setOpen] = useState(expanded);
  return <details className="modifier-details plan-options" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("optionalPlan")}</summary><p className="muted small">{t("openingPlan")}</p>{children}
  </details>;
}
