import { test, expect } from "@playwright/test";

test("two players pass the screen and resolve a tie at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 790 });
  await page.goto("/educators#tabletop", { waitUntil: "networkidle" });
  const table = page.locator("#tabletop");
  await table.getByLabel("Players").selectOption("2");
  await table.getByText("Start tabletop").click();
  for (const order of ["Verify records", "Restrict access", "Keep service open"]) {
    for (const seat of [1, 2]) {
      await table.getByText("Pass to player " + seat, { exact: false }).click();
      await expect(table.locator("legend")).toContainText("Player " + seat);
      await table.getByText("Vote · " + (seat === 1 ? order : "Restrict access")).click();
      await expect(table.locator("legend")).toHaveCount(0);
    }
    await table.getByText("Commit · " + order).click();
  }
  await expect(table.getByText("Handover secured")).toBeVisible();
  await expect(table.locator("li")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await table.getByText("Reset tabletop").click();
  await table.getByText("Clear tabletop results").click();
  await expect(table.getByText("Start tabletop")).toBeVisible();
});
