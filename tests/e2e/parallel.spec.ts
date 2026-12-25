import { expect, test } from "@playwright/test";
import { newGame, setHypothesis } from "../../lib/advanced-game";
import { openWithSave } from "./fixtures";

test("a parallel order is required and its observation arrives only in the report", async ({ page }) => {
  await openWithSave(page, setHypothesis(newGame(0, "operational", () => 0, { mode: "parallel", seed: 42 }), "identity"));
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.getByRole("button", { name: /^Investigate/ }).click();
  await page.locator('button[data-procedure="server"]').click();
  const sheet = page.locator(".action-sheet");
  const run = sheet.getByRole("button", { name: "Run procedure", exact: true });
  await expect(run).toBeDisabled();
  await sheet.getByRole("button", { name: /Verify badge holder/ }).click();
  await expect(sheet).not.toContainText("Security confirmed");
  await run.click();
  await expect(page.locator(".report-dialog")).toContainText("Security confirmed");
});
