import { expect, test } from "@playwright/test";
import { newGame, scenarios, type Game } from "../../lib/advanced-game";
import { PARKED_SESSION_KEY, SESSION_KEY, SESSION_VERSION, serialiseSession } from "../../lib/session";
import { CAMPAIGN_KEY, defaultCampaign } from "../../lib/campaign";
import { encodeChallenge } from "../../lib/challenge";
import { say } from "../../lib/i18n/message";
import { openWithSave, responsePhaseGame } from "./fixtures";

const PREFERENCES = "breach-command.preferences";

test("Bot Commander replay neither changes campaign progress nor repeats the human rewards", async ({ page }) => {
  test.setTimeout(90_000);
  await openWithSave(page, responsePhaseGame(true), false, { sound: false, voice: false, music: false });
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  for (let phase = 0; phase < 3; phase++) await page.locator(".response-options > button").first().click();
  await page.getByRole("button", { name: "Open after-action review", exact: true }).click();
  await expect(page.locator(".campaign-change")).toContainText("Experience +");
  const before = await page.evaluate(key => localStorage.getItem(key), CAMPAIGN_KEY);
  await page.getByRole("button", { name: "Replay with the Bot Commander", exact: true }).click();
  await page.getByRole("button", { name: "Begin investigation", exact: true }).click();
  await page.getByRole("button", { name: "Assume command", exact: true }).click();
  // Let the visible-evidence operator finish a real replay, including the first
  // roll ceremony. The suite's default is 30 seconds, so give this test its run.
  await expect(page.locator(".resolution")).toBeVisible({ timeout: 75_000 });
  const openReview = page.getByRole("button", { name: "Open after-action review", exact: true });
  if (await openReview.isVisible()) await openReview.click();
  await expect(page.locator(".debrief-dialog")).toBeVisible();
  await expect(page.locator(".campaign-change")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), CAMPAIGN_KEY)).toBe(before);
});

// Two effects run on mount: one reads the stored settings, one writes them. For
// a long time the write went first and put the defaults straight over whatever
// the player had chosen, so nothing ever survived a reload. These check the
// order from the outside, where the bug actually showed.
test.describe("local persistence", () => {
  test("stored settings survive a page load", async ({ page }) => {
    await page.addInitScript(() => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem("breach-command.preferences", JSON.stringify({ sound: false, music: false, haptics: false, highContrast: true }));
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    });
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".briefing-screen")).toBeVisible();
    await page.waitForTimeout(500);

    const stored = await page.evaluate(key => localStorage.getItem(key), PREFERENCES);
    expect(JSON.parse(stored ?? "{}"), "the page must not overwrite settings it has not read yet").toEqual({
      sound: false, music: false, voice: true, haptics: false, highContrast: true, shortcuts: true, reflection: false,
    });
    // High contrast is applied, not merely remembered — on the document root as
    // well, where the dialogs and sheets rendered outside the shell inherit it.
    await expect(page.locator(".app-shell.high-contrast")).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/high-contrast/);
  });

  test("a changed setting is still set after a reload", async ({ page }) => {
    await page.addInitScript(() => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    });
    await page.goto("/play", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Game settings" }).click();
    const toggle = page.getByRole("switch").first();
    await expect(toggle).toBeVisible();
    const before = await toggle.getAttribute("aria-checked");
    await toggle.click();
    const after = await toggle.getAttribute("aria-checked");
    expect(after).not.toEqual(before);

    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Game settings" }).click();
    await expect(page.getByRole("switch").first()).toHaveAttribute("aria-checked", after ?? "false");
  });

  test("a finished operation is not offered for resume", async ({ page }) => {
    const finished = { ...newGame(0, "operational", () => 0), status: "lost", turns: [] } as Game;
    await page.addInitScript(([key, value]) => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem(key, value);
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    }, [SESSION_KEY, serialiseSession(finished, true, false)] as const);
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".briefing-screen")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY), "an ended operation's save is cleared").toBeNull();
  });

  test("a save from a newer build is left in place", async ({ page }) => {
    const newer = JSON.stringify({ version: SESSION_VERSION + 1, savedAt: new Date().toISOString(), game: newGame(0, "operational", () => 0), guided: true, fastResolve: false });
    await page.addInitScript(([key, value]) => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem(key, value);
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    }, [SESSION_KEY, newer] as const);
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/written by a newer version/)).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY), "a newer build's save is not deleted").toEqual(newer);
  });

  test("a newer build's save is parked, not overwritten, when an operation begins", async ({ page }) => {
    const newer = JSON.stringify({ version: SESSION_VERSION + 1, savedAt: new Date().toISOString(), game: newGame(0, "operational", () => 0), guided: true, fastResolve: false });
    await page.addInitScript(([key, value]) => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem(key, value);
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    }, [SESSION_KEY, newer] as const);
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/written by a newer version/)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /Begin investigation/ }).click();
    await page.getByRole("button", { name: /Assume command/ }).click();
    await page.waitForTimeout(300);
    const [parked, current] = await page.evaluate(([parkedKey, sessionKey]) => [localStorage.getItem(parkedKey), localStorage.getItem(sessionKey)], [PARKED_SESSION_KEY, SESSION_KEY] as const);
    expect(parked, "the newer save is kept aside").toEqual(newer);
    expect(current, "and the new operation has the save slot").not.toEqual(newer);
  });

  test("a parked save this build can read is offered again", async ({ page }) => {
    const inProgress = serialiseSession(newGame(0, "operational", () => 0), true, false);
    await page.addInitScript(([key, value]) => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem(key, value);
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    }, [PARKED_SESSION_KEY, inProgress] as const);
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), PARKED_SESSION_KEY), "it leaves the parking slot").toBeNull();
  });

  test("failed parking protects the original save through play and retries when storage recovers", async ({ page }) => {
    const newer = JSON.stringify({ version: SESSION_VERSION + 1, game: newGame(0, "operational", () => 0) });
    await page.addInitScript(([key, value, parkedKey]) => {
      localStorage.clear();
      localStorage.setItem("breach-command.tutorial-complete", "true");
      localStorage.setItem(key, value);
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, content) {
        if (name === parkedKey && !localStorage.getItem("breach-command.parking-recovered")) throw new DOMException("Full quota", "QuotaExceededError");
        return original.call(this, name, content);
      };
    }, [SESSION_KEY, newer, PARKED_SESSION_KEY] as const);
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByText(/written by a newer version/)).toBeVisible();
    await page.getByRole("button", { name: /Begin investigation/ }).click();
    await page.getByRole("button", { name: /Assume command/ }).click();
    await expect(page.getByText(/being played from memory only/)).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).toEqual(newer);
    expect(await page.evaluate(key => localStorage.getItem(key), PARKED_SESSION_KEY)).toBeNull();
    await page.getByRole("button", { name: "New incident", exact: true }).click();
    await page.getByRole("button", { name: "Choose a new incident" }).click();
    await expect(page.locator(".briefing-screen")).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).toEqual(newer);
    await page.getByRole("button", { name: /Begin investigation/ }).click();
    await page.getByRole("button", { name: /Assume command/ }).click();
    await page.evaluate(() => localStorage.setItem("breach-command.parking-recovered", "true"));
    await page.keyboard.press("g");
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), PARKED_SESSION_KEY)).toEqual(newer);
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).not.toEqual(newer);
  });

  test("exporting before resume carries the saved operation into the backup", async ({ page }) => {
    const saved = serialiseSession(newGame(4, "crisis", () => 0), false, true);
    await page.addInitScript(([key, value]) => {
      localStorage.clear();
      localStorage.setItem("breach-command.tutorial-complete", "true");
      localStorage.setItem(key, value);
    }, [SESSION_KEY, saved] as const);
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const backup = JSON.parse(await page.getByRole("textbox", { name: "Progress backup" }).inputValue());
    const operation = JSON.parse(backup.session);
    expect(operation.game).toEqual(JSON.parse(saved).game);
    expect(operation.guided).toBe(false);
    expect(operation.fastResolve).toBe(true);
  });
  test("malformed campaign backups leave every existing progress record intact", async ({ page }) => {
    const saved = serialiseSession(newGame(0, "training", () => 0), true, false);
    const campaign = JSON.stringify({ ...defaultCampaign, completed: [0, 1], xp: 300, operations: 5 });
    await page.addInitScript(({ saved, campaign }) => {
      localStorage.setItem("breach-command.session", saved);
      localStorage.setItem("breach-command.campaign", campaign);
      localStorage.setItem("breach-command.telemetry", "{}");
      localStorage.setItem("breach-command.ledger", "[]");
    }, { saved, campaign });
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    await page.getByRole("button", { name: "Game settings" }).click();
    for (const damaged of [{}, { completed: "damaged", xp: "broken", operations: "broken" }, { ...defaultCampaign, commandPosture: { observe: "many" } }]) {
      await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({ format: "breach-command-backup", version: 1, campaign: damaged, telemetry: { wins: 99 }, ledger: [], session: serialiseSession(newGame(4, "training", () => 0), true, false) }));
      await page.getByRole("button", { name: "Restore backup" }).click();
      await page.getByRole("button", { name: "Replace this device’s progress" }).click();
      await expect(page.locator(".backup-console").first()).toContainText("not recognised");
      expect(await page.evaluate(() => ["breach-command.session", "breach-command.campaign", "breach-command.telemetry", "breach-command.ledger"].map(key => localStorage.getItem(key)))).toEqual([saved, campaign, "{}", "[]"]);
    }
  });

  test("a failed restored-session write is reported even when the campaign was saved", async ({ page }) => {
    const previous = serialiseSession(newGame(0, "training", () => 0), true, false);
    const restored = serialiseSession(newGame(4, "crisis", () => 0), false, true);
    await page.addInitScript(([key, value]) => {
      if (!localStorage.getItem("breach-command.seeded")) {
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem(key, value);
        localStorage.setItem("breach-command.seeded", "1");
      }
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, content) {
        if (name === key) throw new DOMException("Full quota", "QuotaExceededError");
        return original.call(this, name, content);
      };
    }, [SESSION_KEY, previous] as const);
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    await page.getByRole("button", { name: "Game settings" }).click();
    const campaign = { ...defaultCampaign, xp: 75 };
    await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({ format: "breach-command-backup", version: 1, campaign, session: restored }));
    await page.getByRole("button", { name: "Restore backup" }).click();
    await page.getByRole("button", { name: "Replace this device’s progress" }).click();
    await expect(page.locator(".backup-console").first()).toContainText("not allowing saved data");
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).toBe(previous);
    expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key)!, CAMPAIGN_KEY)).xp).toBe(75);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
    await expect(page.locator(".game-screen")).toBeVisible();
    await expect(page.locator(".game-screen")).toContainText(scenarios[4].title);
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).game.scenario, SESSION_KEY)).toBe(0);
  });

  test("a backup with malformed evidence records preserves the existing operation", async ({ page }) => {
    const previous = serialiseSession(newGame(0, "training", () => 0), true, false);
    const malformed = JSON.stringify({ ...JSON.parse(previous), game: { ...newGame(4, "crisis", () => 0), correlations: [{}] } });
    await page.addInitScript(([key, value]) => {
      localStorage.clear();
      localStorage.setItem("breach-command.tutorial-complete", "true");
      localStorage.setItem(key, value);
    }, [SESSION_KEY, previous] as const);
    await page.goto("/play", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /^Resume “.+”$/ })).toBeVisible();
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({ format: "breach-command-backup", version: 1, campaign: { ...defaultCampaign, xp: 75 }, session: malformed }));
    await page.getByRole("button", { name: "Restore backup" }).click();
    await page.getByRole("button", { name: "Replace this device’s progress" }).click();
    await expect(page.locator(".backup-console").first()).toContainText("could not be read and was left out");
    expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).toBe(previous);
    expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key)!, CAMPAIGN_KEY)).xp).toBe(75);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
    await expect(page.locator(".game-screen")).toContainText(scenarios[0].title);
  });

  test("a backup cannot amplify an imported message into huge rendered text", async ({ page }) => {
    let message: unknown = { text: "x".repeat(64) };
    for (let depth = 0; depth < 4; depth++) message = { key: "{text}".repeat(10), params: { text: message } };
    const game = newGame(0, "training", () => 0);
    const session = JSON.stringify({ version: SESSION_VERSION, game: { ...game, variant: { ...game.variant, title: message } }, guided: true, fastResolve: false });
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem("breach-command.tutorial-complete", "true");
    });
    await page.goto("/play", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({ format: "breach-command-backup", version: 1, campaign: defaultCampaign, session }));
    await page.getByRole("button", { name: "Restore backup" }).click();
    await page.getByRole("button", { name: "Replace this device’s progress" }).click();
    await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null")?.game.variant.title.key, SESSION_KEY)).toBe("engine.variant.standardTitle");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
    await expect(page.locator(".game-screen")).toContainText(scenarios[0].title);
    expect((await page.locator("body").innerText()).length).toBeLessThan(100_000);
  });

  test("the first operation's record survives a reload and travels in the backup", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await page.addInitScript(() => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem("breach-command.balance", JSON.stringify({ operationsStarted: 1, turns: 3, revisions: 1, firstSession: { startedAt: 1000, firstProcedureAt: 81000, firstRevisionAt: 141000, endedAt: null, outcome: null } }));
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    });
    await page.goto("/play", { waitUntil: "networkidle" });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Game settings" }).click();
    const record = page.getByRole("list", { name: "First operation on this device" });
    await expect(record).toContainText("First procedure ran 1 min 20 s after the first operation began.");
    await expect(record).toContainText("The first operation has not ended.");
    await page.getByRole("button", { name: "Export" }).click();
    const backup = JSON.parse(await page.getByRole("textbox", { name: "Progress backup" }).inputValue());
    expect(backup.telemetry.firstSession.firstProcedureAt).toBe(81000);
  });
});

test.describe("replayability records", () => {
  test("the same Daily or Weekly code starts the same operation regardless of campaign history", async ({ page }) => {
    const veteran = { ...defaultCampaign, xp: 900, operations: 10, completed: [0, 1, 2], readiness: 20, leadershipTrust: 25, unresolvedThreads: 5, specialistFatigue: { hunter: 6 }, commandPosture: { observe: 0, act: 8 } };
    for (const mode of ["daily", "weekly"] as const) {
      const code = encodeChallenge({ scenario: 0, difficulty: "operational", mode, specialist: "hunter", seed: 4242 });
      const states: Game[] = [];
      for (const campaign of [defaultCampaign, veteran]) {
        await page.goto("/play", { waitUntil: "networkidle" });
        await page.evaluate(([key, value]) => {
          localStorage.clear();
          localStorage.setItem("breach-command.tutorial-complete", "true");
          localStorage.setItem(key, value);
        }, [CAMPAIGN_KEY, JSON.stringify(campaign)] as const);
        await page.reload({ waitUntil: "networkidle" });
        await page.locator(".advanced-setup > summary").click();
        await page.getByRole("textbox", { name: "Challenge code" }).fill(code);
        await page.getByRole("button", { name: "Load", exact: true }).click();
        await expect(page.locator(".specialist-roster button.active")).toContainText("fatigue 0 of 6");
        const variant = await page.locator(".variant-brief").innerText();
        await page.getByRole("button", { name: /Begin investigation/ }).click();
        await page.getByRole("button", { name: /Assume command/ }).click();
        await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null")?.game.mode, SESSION_KEY)).toBe(mode);
        const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).game as Game, SESSION_KEY);
        states.push(saved);
        await page.getByRole("button", { name: "Game settings" }).click();
        await page.getByRole("button", { name: "Export", exact: true }).click();
        const backup = JSON.parse(await page.getByRole("textbox", { name: "Progress backup" }).inputValue());
        expect(JSON.parse(backup.session).game).toEqual(saved);
        expect(variant).toContain(say(saved.variant.title));
      }
      expect(states[0]).toEqual(states[1]);
    }
  });

  test("the ladder, the personal record and the weekly code survive a reload and travel in the backup", async ({ page }) => {
    const entry = { at: 1_790_000_000_000, scenario: 0, difficulty: "operational", mode: "campaign", outcome: "won", score: 74, hypothesis: 6, stages: 4, turns: 8, code: null };
    await page.addInitScript(([recorded]) => {
      try {
        if (localStorage.getItem("breach-command.seeded")) return;
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem("breach-command.campaign", JSON.stringify({ completed: [0], xp: 90, ladder: { "0": ["crisis", "expert"] } }));
        localStorage.setItem("breach-command.ledger", JSON.stringify([recorded, { ...recorded, at: recorded.at + 1, hypothesis: 8 }]));
        localStorage.setItem("breach-command.seeded", "1");
      } catch {}
    }, [entry] as const);
    await page.goto("/play", { waitUntil: "networkidle" });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^The quiet intrusion/ }).click();
    await expect(page.locator(".slip-ladder")).toContainText("Mastery ladder, 2 of 5: won at Crisis, won in Expert.");
    const record = page.getByRole("region", { name: "Your record" });
    await expect(record).toContainText("2 operations recorded");
    await expect(record).toContainText("over the last 2: 7 of 10");

    await page.getByText("Advanced operation settings").click();
    await page.getByRole("button", { name: /^Weekly operation/ }).click();
    const code = await page.locator(".challenge-console code").innerText();
    expect(code).toMatch(/^BC\d+-\d+-1-5-/);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Advanced operation settings").click();
    await page.getByRole("button", { name: /^Weekly operation/ }).click();
    await expect(page.locator(".challenge-console code")).toHaveText(code);

    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("button", { name: "Export" }).click();
    const text = await page.getByRole("textbox", { name: "Progress backup" }).inputValue();
    const backup = JSON.parse(text);
    expect(backup.ledger).toHaveLength(2);
    expect(backup.campaign.ladder["0"]).toEqual(["crisis", "expert"]);

    await page.evaluate(() => { localStorage.removeItem("breach-command.ledger"); localStorage.setItem("breach-command.campaign", JSON.stringify({ completed: [] })); });
    await page.getByRole("textbox", { name: "Progress backup" }).fill(text);
    await page.getByRole("button", { name: "Restore backup" }).click();
    await page.getByRole("button", { name: "Replace this device’s progress" }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("breach-command.ledger") ?? "[]"))).toHaveLength(2);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem("breach-command.campaign") ?? "{}")).ladder["0"]).toEqual(["crisis", "expert"]);
  });
});

test.describe("diagnostics", () => {
  test("Copy diagnostics names the build and storage, and nothing the player stored", async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.clear();
        localStorage.setItem("breach-command.tutorial-complete", "true");
        localStorage.setItem("breach-command.campaign", JSON.stringify({ completed: [0, 1], xp: 120, bestScores: { "0": 88, "diagnostics-private-score": 99 } }));
      } catch {}
    });
    await page.goto("/play", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("button", { name: "Copy diagnostics" }).click();
    const text = await page.getByRole("textbox", { name: "Diagnostics" }).inputValue();
    expect(text).toMatch(/^Breach Command diagnostics\nVersion: \d+\.\d+\.\d+, build \S+/);
    expect(text).toContain("Storage: writable");
    expect(text).toMatch(/campaign \d+ B/);
    expect(text).not.toContain("bestScores");
    // A short number can legitimately occur in the build id, user agent or
    // storage sizes. A distinctive stored marker tests disclosure instead.
    expect(text).not.toContain("diagnostics-private-score");
  });
});

test("another tab cannot resume or discard a live operation", async ({ page, context }) => {
  await openWithSave(page, responsePhaseGame());
  const resume = { name: /^Resume “/ };
  await page.getByRole("button", resume).click();
  await expect(page.locator(".game-screen")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/play", { waitUntil: "networkidle" });
  const before = await page.evaluate(key => localStorage.getItem(key), SESSION_KEY);
  await other.getByRole("button", resume).click();
  await expect(other.locator(".storage-notice")).toContainText("Another tab");
  await other.getByRole("button", { name: "Discard", exact: true }).click();
  await other.getByRole("button", { name: "Discard it" }).click();
  await expect(other.getByRole("button", resume)).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY)).toBe(before);
  await page.close();
  await other.getByRole("button", resume).click();
  await expect(other.locator(".game-screen")).toBeVisible();
});

test("an active Ironman marker survives another tab until the owner closes", async ({ page, context }) => {
  const game = responsePhaseGame();
  game.mode = "ironman";
  await openWithSave(page, game);
  await page.getByRole("button", { name: /^Resume “/ }).click();
  const marker = "breach-command.ironman-open";
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), marker)).not.toBeNull();
  const other = await context.newPage();
  await other.goto("/play", { waitUntil: "networkidle" });
  expect(await other.evaluate(key => localStorage.getItem(key), marker)).not.toBeNull();
  await page.close();
  await expect.poll(() => other.evaluate(async () => (await navigator.locks.query()).held?.some(lock => lock.name === "breach-command.operation"))).toBe(false);
  await other.reload({ waitUntil: "networkidle" });
  await expect(other.locator(".storage-notice")).toContainText("An Ironman operation left unfinished");
  expect(await other.evaluate(key => JSON.parse(localStorage.getItem(key)!).operations, CAMPAIGN_KEY)).toBe(1);
});

for (const key of ["breach-command.ledger", "breach-command.balance"]) {
  test(`restore reports a failed write to ${key}`, async ({ page }) => {
    await openWithSave(page, null);
    await page.evaluate(blocked => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === blocked) throw new DOMException("Full", "QuotaExceededError");
        original.call(this, name, value);
      };
    }, key);
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({
      format: "breach-command-backup", version: 1, campaign: defaultCampaign, ledger: [], telemetry: {},
    }));
    await page.getByRole("button", { name: "Restore backup" }).click();
    await page.getByRole("button", { name: "Replace this device’s progress" }).click();
    await expect(page.locator(".backup-console").first()).toContainText("not allowing saved data");
  });
}

test("returning after a restore charges the withdrawal and preserves the imported operation", async ({ page }) => {
  await openWithSave(page, responsePhaseGame());
  const resume = { name: /^Resume “/ };
  await page.getByRole("button", resume).click();
  await expect(page.locator(".game-screen")).toBeVisible();
  await page.getByRole("button", { name: "Game settings" }).click();
  const session = serialiseSession(newGame(4, "training", () => 0), false, false);
  await page.getByRole("textbox", { name: "Progress backup" }).fill(JSON.stringify({
    format: "breach-command-backup", version: 1, campaign: defaultCampaign, session,
  }));
  await page.getByRole("button", { name: "Restore backup" }).click();
  await page.getByRole("button", { name: "Replace this device’s progress" }).click();
  await expect(page.locator(".backup-console").first()).toContainText("Return to assignments");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New incident" }).click();
  await page.getByRole("button", { name: "Choose a new incident" }).click();
  await page.getByRole("button", resume).click();
  await expect(page.locator(".game-screen")).toContainText(scenarios[4].title);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).leadershipTrust, CAMPAIGN_KEY)).toBe(42);
});

test("a campaign review opens a rival file and reports team morale", async ({ page }) => {
  await openWithSave(page, responsePhaseGame(), false, { voice: false });
  await page.getByRole("button", { name: /^Resume “/ }).click();
  for (let i = 0; i < 3; i++) await page.locator(".response-options > button").first().click();
  await page.getByRole("button", { name: "Open after-action review" }).click();
  await page.locator("#debrief-campaign > summary").click();
  const team = page.locator(".specialist-reaction");
  await expect(team).toBeVisible();
  await expect(team).toContainText("Team morale");
  await expect(team).toContainText("opened a file");
});

test("challenge boards compare a daily result locally and export a text report", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const setup = { mode: "daily" as const, seed: 412, specialist: "hunter" as const, scenario: 0, difficulty: "operational" as const };
  const code = encodeChallenge(setup);
  const data = JSON.stringify([{ ...setup, code, at: 123456, score: 91, stages: 4, turns: 6, hypothesis: 8, outcome: "won" }]);
  await page.addInitScript(record => {
    localStorage.setItem("breach-command.tutorial-complete", "true");
    localStorage.setItem("breach-command.ledger", record);
  }, data);
  await page.goto("/play", { waitUntil: "networkidle" });
  await page.getByText("Challenge boards and achievements").click();
  const board = page.getByRole("region", { name: "Your record" });
  await expect(board).toContainText("Win with 90 points · Earned");
  await board.getByText("Share or compare").click();
  await board.getByLabel("Paste a result for this code").fill(code + " / won / 84 / 6");
  await expect(board).toContainText("Your result ranks higher");
  const saved = page.waitForEvent("download");
  await board.getByRole("button", { name: "Download result report" }).click();
  expect((await saved).suggestedFilename()).toBe("breach-command-result.txt");
  await board.getByRole("button", { name: "Weekly", exact: true }).click();
  await expect(board).toContainText("Finish a challenge");
  expect(await page.evaluate(() => localStorage.getItem("breach-command.ledger"))).toBe(data);
});
