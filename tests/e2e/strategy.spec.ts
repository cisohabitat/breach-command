import { test, expect } from "@playwright/test";
import { CAMPAIGN_KEY, defaultCampaign } from "../../lib/campaign";

test("command investment persists after a reload", async ({ page }) => {
  await page.goto("/play");
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key, value);
    localStorage.setItem("breach-command.tutorial-complete", "true");
  }, [CAMPAIGN_KEY, JSON.stringify({ ...defaultCampaign, completed: [0] })]);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".advanced-setup > summary").click();
  await page.getByRole("button", { name: /Train responders/ }).click();
  await page.getByRole("button", { name: "Spend one reserve" }).click();
  await expect(page.getByText("Reserve committed.")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".advanced-setup > summary").click();
  await expect(page.getByText(/Reserves left 0/)).toBeVisible();
});
