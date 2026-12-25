import { catalogue } from "../catalogue.ts";

// The strings of components/game/command-workspace.tsx (app/page.tsx for page), loaded with it.
export const commandWorkspaceMessages = catalogue({
  commandWorkspace: {
    "trace": "Trace the investigation",
    "checkOf": "Check {index} of {last}",
    "selectCheck": "Review check",
    "deskNote": "Captain’s log",
    "extraFinding": "A separate report confirmed a stage. Keep its source distinct from the check.",
    "confirmedNote": "We have a confirmed stage. The order we found it in does not establish the order of events.",
    "boundedNote": "The check held up, but it added no stage. Keep the other explanations open.",
    "failedNote": "Keep the current reading provisional. Check an independent source before ruling it out.",
    "currentIntelligence": "Current intelligence",
    "nextAction": "Next action",
    "openInvestigate": "Open Investigate ",
    "attackChain": "Attack chain",
    "unknownTechnique": "Unknown technique",
    "confirmed": "Confirmed",
    "currentStage": "Investigating now",
    "awaitingEvidence": "Awaiting evidence",
    "of4Revealed2": "{revealed} of 4 revealed",
    "strongBuildAnd": "<strong>Choose or revise your working reading, then test it.</strong> Run a source that can test the current stage; use the result to keep or change your explanation.",
    "campaignRouteSmall": "Campaign route<small>{campaignRoutesTitle}</small>",
  },
  briefingWorkspace: {
    "situation": "Situation",
  },
});
