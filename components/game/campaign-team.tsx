import { useMessages } from "@/hooks/use-messages";
import { register } from "@/lib/i18n";
import { campaignTeamMessages } from "@/lib/i18n/en/campaign-team";
import { specialistArc, specialistReaction } from "@/lib/specialist-notes";
import { namedSpecialists } from "@/lib/phase8";
import { adversaryProfiles, type Game } from "@/lib/advanced-game";
import type { CampaignState } from "@/lib/campaign";

register(campaignTeamMessages);

export function CampaignTeam({ game, campaign, score }: { game: Game; campaign: CampaignState; score: number }) {
  const { t, say } = useMessages("campaignTeam");
  const { specialist, adversaryProfile: id } = game;
  const bond = campaign.specialistBonds[specialist] ?? 35;
  const fatigue = campaign.specialistFatigue[specialist] ?? 0;
  const arc = specialistArc(specialist, bond);
  const wins = campaign.rivalWins?.[id] ?? 0;
  const losses = campaign.rivalLosses?.[id] ?? 0;
  const { observe, act } = campaign.commandPosture;
  const strained = campaign.readiness < 30 || campaign.leadershipTrust < 40;
  const mentors = Object.values(campaign.specialistBonds).filter(value => value >= 65).length;
  return <section className="specialist-reaction">
    <span className="eyebrow">{t("rapport", { name: namedSpecialists[specialist].name, bond })}</span>
    <p>{say(specialistReaction(specialist, game.status !== "lost", score, bond))}</p>
    {arc && <p className="specialist-arc">{arc}</p>}
    <p>{t("rest", { fatigue })}</p>
    <p><strong>{t("morale")}</strong> {strained ? t("tired") : mentors >= 2 ? t("strong") : t("steady")}</p>
    {game.mode === "campaign" && game.seed === null && game.status !== "exercise" && wins + losses > 0 && <>
      <strong>{t("record", { name: adversaryProfiles[id].title, wins, losses })}</strong>
      <p>{wins + losses === 1 ? t("first") : wins > losses ? t("ahead") : losses > wins ? t("behind") : t("even")}</p>
      <p>{observe > act + 2 ? t("watching") : act > observe + 2 ? t("acting") : t("shared")}</p>
    </>}
    {campaign.completed.length >= 10 && <><strong>{t("ending")}</strong><p>{strained ? t("rebuild") : mentors >= 2 ? t("mentors") : t("rotation")}</p></>}
  </section>;
}
