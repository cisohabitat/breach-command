import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { glossary } from "@/lib/i18n/shared-text";
import type { GameSession } from "@/hooks/use-game-session";
import { useMessages } from "@/hooks/use-messages";
import { fieldGuideDialogMessages } from "@/lib/i18n/en/field-guide-dialog";
import { register } from "@/lib/i18n";

register(fieldGuideDialogMessages);

function topic(title: string, description: string) {
  return <section><h3>{title}</h3><p>{description}</p></section>;
}

export function FieldGuideDialog({ session }: { session: GameSession }) {
  const { glossaryTerms, plainLanguage } = glossary();
  const { t, rich } = useMessages("fieldGuideDialog");
  const { rules, setRules } = session;

  return (
    <Dialog open={rules} onOpenChange={setRules}>
      <DialogContent className="game-dialog wide-dialog paper-dialog">
        <DialogHeader><div className="eyebrow">{rich("formBc0022", {  }, { span: chunk => <span className="separator">{chunk}</span>, span2: chunk => <span>{chunk}</span> })}</div><DialogTitle>{t("howAnOperation")}</DialogTitle><DialogDescription>{t("aCompleteSolo")}</DialogDescription></DialogHeader>
        <div className="rules-content">
          <section className="quick-start-guide" aria-label={t("briefingScreen.quickStart")}>
            <div><span>1</span><p>{rich("strongFormA", {  }, { strong: chunk => <strong>{chunk}</strong> })}</p></div>
            <div><span>2</span><p>{rich("strongTestIt", {  }, { strong: chunk => <strong>{chunk}</strong> })}</p></div>
            <div><span>3</span><p>{rich("strongDecideStrong", {  }, { strong: chunk => <strong>{chunk}</strong> })}</p></div>
            <div><span>4</span><p>{rich("strongRespondStrong", {  }, { strong: chunk => <strong>{chunk}</strong> })}</p></div>
          </section>
          <section className="plain-language" aria-label={t("plainLanguage")}>
            <h3>{t("plainLanguage")}</h3>
            <p>{t("theInterfaceUses")}</p>
            <dl>
              {Object.entries(plainLanguage).map(([term, meaning]) => (
                <div key={term}><dt>{glossaryTerms[term]}</dt><dd>{meaning}</dd></div>
              ))}
            </dl>
          </section>
          <div className="rules-grid">
            {topic(t("objective"), t("revealFourHidden"))}
            {topic(t("hypothesesEvidence"), t("recordOneExplanation"))}
            {topic(t("adaptiveAdversary"), t("theActorEscalates"))}
            {topic(t("contextualDecisions"), t("eachDiscoveryOffers"))}
            {topic(t("consequences"), t("evidenceDecisionsDescribe"))}
            {topic(t("scoreRecovery"), t("the100PointReview"))}
            {topic(t("savedSessions"), t("yourCurrentInvestigation"))}
            {topic(t("briefingScreen.fastResolution"), t("afterTurnOne"))}
            {topic(t("commandEvents"), t("operationalInterruptionsTest"))}
            {topic(t("campaignProgression"), t("completedIncidentsBest"))}
            {topic(t("sectorCondition"), t("everySectorHas"))}
            {topic(t("teamDeployment"), t("selectOneSpecialist"))}
            {topic(t("scopeIntensity"), t("focusedChecksAre"))}
            {topic(t("advancedModes"), t("dailyWeeklyIronman"))}
            {topic(t("infrastructureActions"), t("selectingNodeChanges"))}
            {topic(t("evidenceCorrelation"), t("successfulProceduresPreserve"))}
            {topic(t("sectorSetPieces"), t("eachIncidentHas"))}
            {topic(t("campaignActs"), t("tenIncidentsForm"))}
            {topic(t("evidenceWorkspace.caseTheory"), t("declareWhatThe"))}
            {topic(t("campaignDirector"), t("yourCommandPosture"))}
            {topic(t("mitreAttCk"), t("everyTechniqueIn"))}
            <section><h3>{t("runningItWith")}</h3><p>{rich("theAEducator", {  }, { a: chunk => <a href="/educators" target="_blank" rel="noopener">{chunk}</a> })}</p></section>
            {topic(t("portableBackup"), t("settingsCanExport"))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
