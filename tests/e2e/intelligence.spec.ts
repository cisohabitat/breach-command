import { expect, test } from "@playwright/test";
import { availableIn, newGame, playTurn, proceduresFor, resolveCommand, resolveDecision, resolveSetPiece, type Game } from "../../lib/advanced-game";
import { openWithSave } from "./fixtures";

test("rehearse a diversion in Briefing without committing a turn", async ({ page }) => {
  let game: Game = { ...newGame(0, "operational", () => 0), injectDeck: [], adversaryProfile: "ghost" };
  for (let n = 0; n < 3; n++) {
    game = playTurn(game, proceduresFor(game).find(p => !availableIn(game, p.id))!.id, 8);
    if (game.pendingDecision) game = resolveDecision(game, "observe");
    if (game.pendingCommand) game = resolveCommand(game, "a");
    if (game.pendingSetPiece) game = resolveSetPiece(game, "a");
  }
  await openWithSave(page, game);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.getByRole("button", { name: /^Briefing/ }).click();
  await page.getByText("Operator analysis", { exact: true }).click();
  const panel = page.locator("details.adversary-read");
  await expect(panel.getByRole("status")).toContainText("anticipated");
  await panel.getByRole("button", { name: "Enterprise" }).click();
  await expect(panel.getByRole("status")).toContainText("countered");
});
