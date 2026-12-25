import { expect, test } from "@playwright/test";
import { encodeChallenge } from "../../lib/challenge";
import { worksheet } from "../../app/educators/organisation";

test("report restore previews replacement and keeps rows on invalid input", async ({ page }) => {
  await page.goto("/educators", { waitUntil: "networkidle" });
  const code = encodeChallenge({ seed: 42, scenario: 3, difficulty: "training", mode: "campaign", specialist: "hunter" });
  const csv = worksheet([{ code, minutes: 18, outcome: "Lost", level: "training", independent: true, evidence: false, tradeoff: true }]);
  const input = page.getByLabel("Restore worksheet CSV");
  const upload = (content: string) => input.setInputFiles({ name: "rows.csv", mimeType: "text/csv", buffer: Buffer.from(content) });
  await upload(csv);
  await expect(page.getByText("Replace observations")).toBeVisible();
  await expect(page.locator("article")).toHaveCount(0);
  await page.getByText("Cancel restore").click();
  await upload(csv);
  await page.getByText("Replace observations").click();
  await expect(page.locator("article")).toContainText("Evidence explained 0/1");
  await upload(csv + ",unknown");
  await expect(page.getByText(/Existing observations are intact/)).toBeVisible();
  await expect(page.locator("article")).toContainText(code);
});
