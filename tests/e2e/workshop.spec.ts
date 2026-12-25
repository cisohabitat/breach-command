import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { decodeChallenge } from "../../lib/challenge";

for (const width of [320, 820]) {
  test(`facilitator worksheet generates a case, scores observations and exports anonymous groups at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/educators", { waitUntil: "networkidle" });
    const kit = page.getByRole("region", { name: "Facilitator worksheet" });
    const number = kit.getByLabel("Exercise number");
    await number.fill("0");
    await expect(kit.getByText("Record group")).toBeDisabled();
    await number.fill("17");
    await kit.getByRole("combobox", { name: "Case", exact: true }).selectOption("2");
    await kit.getByRole("combobox", { name: "Difficulty" }).selectOption("operational");
    const code = await kit.locator("code").first().innerText();
    expect(decodeChallenge(code)).toMatchObject({ scenario: 2, difficulty: "operational", mode: "campaign", seed: 17 });
    await kit.getByLabel("Minutes played").fill("21");
    await kit.getByRole("combobox", { name: "Outcome" }).selectOption("Won");
    for (const box of await kit.getByRole("checkbox").all()) await box.check();
    await kit.getByText("Record group").click();
    await expect(kit.locator("ol")).toContainText("Next session: Crisis");
    await kit.getByLabel("Minutes played").fill("34");
    await kit.getByRole("combobox", { name: "Outcome" }).selectOption("Lost");
    await kit.getByText("Record group").click();
    await expect(kit.locator("ol")).toContainText("Next session: Training");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const pending = page.waitForEvent("download");
    await kit.getByText("Save observations as CSV").click();
    const file = await pending;
    expect(readFileSync(await file.path(), "utf8")).toContain(`1,${code},operational,21,Won,true,true,true,crisis\r\n2,${code},operational,34,Lost,false,false,false,training`);
    await kit.getByText("Undo last group").click();
    await expect(kit.locator("ol li")).toHaveCount(1);
    await page.emulateMedia({ media: "print" });
    await expect(kit.getByText("Record group")).toBeHidden();
    await expect(kit.locator("ol li")).toBeVisible();
    await page.reload();
    await expect(kit.locator("ol li")).toHaveCount(0);
  });
}
