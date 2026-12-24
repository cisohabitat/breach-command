import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { getOutcome, newGame, playTurn, resolveDecision, resolveResponse, responseOptionsFor } from "../../lib/advanced-game";
import { captainVoiceMessages } from "../../lib/i18n/en/captain-voice";
import { captainDebriefFor } from "../../lib/captain-debrief";
import { openWithSave, pendingDecisionGame, responsePhaseGame, twoStagesGame } from "./fixtures";

declare global {
  interface Window {
    captainSpeechProbe: { lines: string[]; cancellations: number; refuse: boolean; finish: () => void };
  }
}

async function mockSpeech(page: Page, available = true) {
  const lines = Object.fromEntries(Object.entries(captainVoiceMessages).map(([key, text]) => [key.replace("captainVoice.", ""), text]));
  await page.addInitScript(({ available, lines }) => {
    window.captainSpeechProbe = { lines: [], cancellations: 0, refuse: false, finish: () => {} };
    class Audio {
      src: string;
      volume = 1;
      onplaying: (() => void) | null = null;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(src: string) { this.src = src; }
      play() {
        if (!available || window.captainSpeechProbe.refuse) return Promise.reject(new Error("playback refused"));
        if (this.src.endsWith("captain-ready.wav")) return Promise.resolve();
        const cue = this.src.split("/").at(-1)!.replace(".mp3", "");
        window.captainSpeechProbe.lines.push(lines[cue]);
        window.captainSpeechProbe.finish = () => this.onended?.();
        this.onplaying?.();
        return Promise.resolve();
      }
      pause() { if (!this.src.endsWith("captain-ready.wav")) window.captainSpeechProbe.cancellations++; }
      removeAttribute() {}
      load() {}
    }
    Object.defineProperty(window, "Audio", { configurable: true, value: Audio });
  }, { available, lines });
}

const voicePreferences = { voice: true, music: false, sound: false, haptics: false };

test("native music ducks during voice and restores without reviving mute", async ({ page }) => {
  await page.addInitScript(() => {
    // Retain the AudioParam wrappers themselves: WebKit can collect a wrapper
    // while retaining its GainNode, losing an instance's observation hook.
    const gains: AudioParam[] = [];
    const targets: number[] = [];
    Object.defineProperty(window, "musicMixGains", { value: gains });
    Object.defineProperty(window, "musicMixTargets", { value: targets });
    const create = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = create.call(this), index = gains.length;
      const parameter = gain.gain;
      gains.push(parameter);
      const target = parameter.setTargetAtTime.bind(parameter);
      parameter.setTargetAtTime = (value, at, time) => { targets[index] = value; return target(value, at, time); };
      return gain;
    };
  });
  await openWithSave(page, null, false, voicePreferences);
  await page.getByRole("button", { name: "Game settings" }).click();
  await page.locator("#music-setting").click();
  const level = () => page.evaluate(() => (window as typeof window & { musicMixGains: AudioParam[] }).musicMixGains[2]?.value ?? 0);
  await expect.poll(level).toBeGreaterThan(0.02);
  const sample = page.getByRole("region", { name: "Test voice", exact: true });
  await sample.getByRole("button", { name: "Test voice", exact: true }).click();
  await expect(sample.getByRole("status")).toHaveText("Captain speaking");
  await expect.poll(level).toBeLessThan(0.009);
  await expect.poll(level).toBeGreaterThan(0.003);
  await sample.getByRole("button", { name: "Stop voice test", exact: true }).click();
  await expect.poll(level).toBeGreaterThan(0.02);
  await sample.getByRole("button", { name: "Test voice", exact: true }).click();
  await expect(sample.getByRole("status")).toHaveText("Captain speaking");
  await page.requestGC();
  await page.locator("#music-setting").click();
  await sample.getByRole("button", { name: "Stop voice test", exact: true }).click();
  // Once muted pads stop, a native idle graph can stop advancing AudioParam
  // values. Check the actual native bus's final scheduled target instead.
  await expect(page.locator("#music-setting")).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => page.evaluate(() => (window as typeof window & { musicMixTargets: number[] }).musicMixTargets[2])).toBe(0.0001);
});
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

test("voice status explains decision silence and actual speaking", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, pendingDecisionGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  const voice = page.getByRole("region", { name: "Incident Captain" });
  await expect(voice.getByRole("status")).toContainText("Waiting for your decision");
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect(voice.getByRole("status")).toHaveText("Captain speaking");
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await expect(voice.getByRole("status")).toContainText("Waiting for your decision");
});

test("Settings tests native voice without an operation and cancels on mute or dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await observeGesturePlayback(page);
  await openWithSave(page, null, false, voicePreferences);
  await page.getByRole("button", { name: "Game settings" }).click();
  const sample = page.getByRole("region", { name: "Test voice", exact: true });
  await expect(sample.locator("details")).toHaveJSProperty("open", false);
  await expect(sample.getByRole("button", { name: "Test voice", exact: true })).toBeInViewport({ ratio: 1 });
  await sample.getByRole("button", { name: "Test voice", exact: true }).click();
  await expect(sample.getByRole("status")).toHaveText("Captain speaking");
  await expect(sample.locator("details")).toHaveJSProperty("open", true);
  await page.addScriptTag({ content: axeSource });
  expect(await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("breach-command.session"))).toBeNull();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => (window as typeof window & { captainNativePlayback: { audio: HTMLMediaElement } }).captainNativePlayback.audio.paused)).toBe(true);
  await page.getByRole("button", { name: "Game settings" }).click();
  await sample.getByRole("button", { name: "Test voice", exact: true }).click();
  await expect(sample.getByRole("status")).toHaveText("Captain speaking");
  await page.locator("#voice-setting").click();
  await expect(sample).toHaveCount(0);
  expect(await page.evaluate(() => (window as typeof window & { captainNativePlayback: { audio: HTMLMediaElement } }).captainNativePlayback.audio.paused)).toBe(true);
});

// Keep real decoding/events, but enforce Safari's per-element gesture gate even
// on runners whose autoplay policy otherwise allows every delayed play().
async function observeGesturePlayback(page: Page) {
  await page.addInitScript(() => {
    const allowed = new WeakSet<HTMLMediaElement>();
    let gesture = false;
    for (const event of ["pointerdown", "keydown", "click"]) document.addEventListener(event, () => {
      gesture = true;
      setTimeout(() => { gesture = false; }, 0);
    }, true);
    const nativePlay = HTMLMediaElement.prototype.play;
    Object.defineProperty(window, "captainNativePlayback", { value: { calls: 0, blocked: 0, audio: null }, configurable: true });
    HTMLMediaElement.prototype.play = function () {
      const probe = (window as typeof window & { captainNativePlayback: { calls: number; blocked: number; audio: HTMLMediaElement | null } }).captainNativePlayback;
      probe.calls++;
      if (gesture) allowed.add(this);
      if (!allowed.has(this)) {
        probe.blocked++;
        return Promise.reject(new DOMException("Gesture required for this player", "NotAllowedError"));
      }
      if (this.src.includes("/audio/captain/")) probe.audio = this;
      return nativePlay.call(this);
    };
  });
}

for (const entry of ["begin", "resume", "enable"] as const) test(`Captain auto-plays native audio after ${entry}, without Listen or other sound`, async ({ page }) => {
  await observeGesturePlayback(page);
  await openWithSave(page, entry === "enable" ? twoStagesGame() : entry === "resume" ? pendingDecisionGame() : null, false, { ...voicePreferences, voice: entry !== "enable" });
  await page.getByRole("button", { name: entry !== "begin" ? /^Resume “.+”$/ : /Begin investigation/i }).click();
  if (entry === "resume") await page.locator(".evidence-decision button[data-response]").first().click();
  if (entry === "enable") {
    expect(await page.evaluate(() => (window as typeof window & { captainNativePlayback: { calls: number } }).captainNativePlayback.calls)).toBe(0);
    await page.getByRole("button", { name: "Game settings" }).click();
    await page.locator("#voice-setting").click();
    await page.keyboard.press("Escape");
    await compareFindings(page);
  }
  await expect.poll(() => page.evaluate(() => {
    const probe = (window as typeof window & { captainNativePlayback: { audio: HTMLMediaElement | null } }).captainNativePlayback;
    return probe.audio?.currentTime ?? 0;
  })).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as typeof window & { captainNativePlayback: { blocked: number } }).captainNativePlayback.blocked)).toBe(0);
  await expect(page.locator(".captain-voice-status").filter({ hasText: "Voice is unavailable" })).toHaveCount(0);
});

for (const cue of ["opening", "confidenceStrengthened", "decisionNotify"]) test(`the bundled Captain ${cue} recording decodes and plays in the browser`, async ({ page }) => {
  await openWithSave(page, null, false, voicePreferences);
  await page.evaluate(cue => {
    const audio = new Audio(`/audio/captain/${cue}.mp3`);
    audio.id = "captain-real-audio";
    const button = document.createElement("button");
    button.textContent = "Play Captain test recording";
    button.onclick = () => { void audio.play(); };
    document.body.append(audio, button);
  }, cue);
  await page.getByRole("button", { name: "Play Captain test recording" }).click();
  await expect.poll(() => page.locator("#captain-real-audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
  const duration = await page.locator("#captain-real-audio").evaluate((audio: HTMLAudioElement) => { audio.pause(); return audio.duration; });
  expect(duration).toBeGreaterThan(8);
  expect(duration).toBeLessThan(15);
});

async function compareFindings(page: Page, assessment: "causal" | "coincidental" = "causal") {
  const reference = page.locator(".reference-fold");
  if (!(await reference.evaluate(element => (element as HTMLDetailsElement).open))) await reference.locator(":scope > summary").click();
  await page.locator(".evidence-detail").evaluate(element => { (element as HTMLDetailsElement).open = true; });
  const findings = page.locator(".evidence-cards button").filter({ has: page.locator('[data-signal="strong"]') });
  await findings.nth(0).click();
  await findings.nth(1).click();
  await page.getByRole("button", { name: assessment === "causal" ? "Causal sequence" : "Link not established", exact: true }).click();
  await page.getByRole("button", { name: "Test assessment", exact: true }).click();
}

for (const width of [320, 375, 430, 768, 810, 820, 834, 1024, 1080, 1194, 1280]) test(`confidence feedback explains and narrates the actual gain at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 });
  await mockSpeech(page);
  await openWithSave(page, twoStagesGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await expect(page.locator(".confidence-change")).toHaveCount(0);
  await compareFindings(page);
  const notice = page.locator(".confidence-change");
  await expect(notice).toContainText("2 findings changed from weak to strong confidence");
  await expect(notice).toContainText("Supporting sources:");
  await expect(notice).toContainText("Signal strength is unchanged");
  await expect(page.locator(".confidence-strengthened")).toHaveCount(2);
  expect(await page.locator(".confidence-strengthened").first().evaluate(element => getComputedStyle(element).animationName)).toBe("none");
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toContain(captainVoiceMessages["captainVoice.confidenceStrengthened"]);
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await notice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(2);
  await notice.getByRole("button", { name: "Skip voice", exact: true }).click();
  await notice.screenshot({ path: info.outputPath("confidence-feedback.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations);
  expect(violations).toEqual([]);
  const resumed = await page.context().newPage();
  await page.close(); // Release the operation before resuming in the fresh tab.
  await resumed.goto("/play", { waitUntil: "networkidle" });
  await resumed.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await expect(resumed.locator(".evidence-cards [data-confidence=strong]")).toHaveCount(2);
  await expect(resumed.locator(".confidence-change")).toHaveCount(0);
  await resumed.close();
});

test("confidence gain animates when motion is allowed and stays visible with voice off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockSpeech(page);
  await openWithSave(page, twoStagesGame(), false, { ...voicePreferences, voice: false });
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await compareFindings(page);
  await expect(page.locator(".confidence-change")).toContainText("Confidence strengthened");
  expect(await page.locator(".confidence-strengthened").first().evaluate(element => getComputedStyle(element).animationName)).toBe("confidence-strengthened");
  await page.keyboard.press("Tab");
  const highlighted = page.locator(".confidence-strengthened").first();
  await highlighted.focus();
  // Focus recovery uses animation frames. Check after both frames so a delayed
  // recovery cannot take the player's focus back after an immediate assertion.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(highlighted).toBeFocused();
  await expect.poll(() => highlighted.evaluate(element => element.matches(":focus-visible") && getComputedStyle(element).outlineStyle === "solid")).toBe(true);
  await expect(page.locator(".confidence-change .captain-voice")).toHaveCount(0);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
});

test("an unsupported assessment never announces a confidence gain", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, twoStagesGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await compareFindings(page, "coincidental");
  await expect(page.locator(".correlation-results")).toContainText("Assessment challenged");
  await expect(page.locator(".confidence-change")).toHaveCount(0);
  await expect(page.locator(".confidence-strengthened")).toHaveCount(0);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
});

test("voice defaults on, explicit opt-out survives reload, and recordings can be replayed", async ({ page }) => {
  await mockSpeech(page);
  await page.addInitScript(() => {
    if (localStorage.getItem("captain-test-seeded")) return;
    localStorage.clear();
    localStorage.setItem("breach-command.tutorial-complete", "true");
    localStorage.setItem("captain-test-seeded", "true");
  });
  await page.goto("/play", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Game settings" }).click();
  await expect(page.locator("#voice-setting")).toHaveAttribute("aria-checked", "true");
  await page.locator("#voice-setting").click();
  await page.keyboard.press("Escape");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Game settings" }).click();
  await expect(page.locator("#voice-setting")).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("breach-command.preferences") ?? "{}").voice)).toBe(false);
  await page.locator("#voice-setting").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Begin investigation/i }).first().click();
  const voice = page.getByRole("region", { name: "Incident Captain" });
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.opening"]);
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([captainVoiceMessages["captainVoice.opening"]]);
  await voice.getByRole("button", { name: "Skip voice" }).focus();
  await page.keyboard.press("Enter");
  await expect(voice.getByRole("button", { name: "Skip voice" })).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.cancellations)).toBeGreaterThan(0);
  await expect(voice.getByRole("button", { name: "Listen" })).toHaveAttribute("aria-disabled", "false");
  await voice.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(2);
  await page.getByRole("button", { name: "Assume command", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.cancellations)).toBe(2);
});

test("routine findings wait during a decision, Listen works, and M mutes voice", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, pendingDecisionGame(), true, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  const voice = page.getByRole("region", { name: "Incident Captain" });
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.firstFinding"]);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.firstFinding"]);
  await page.keyboard.press("m");
  await expect(voice).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("breach-command.preferences") ?? "{}").voice)).toBe(false);
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.cancellations)).toBeGreaterThan(0);
});

test("an urgent pressure warning speaks even while an evidence decision is pending", async ({ page }) => {
  await mockSpeech(page);
  const game = pendingDecisionGame();
  game.impact = 76;
  game.turns.at(-1)!.impactChange = 8;
  delete game.turns.at(-1)!.movement; // This synthetic pressure history has no recorded calculation.
  await openWithSave(page, game, true, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await expect(page.locator(".report-gate")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([captainVoiceMessages["captainVoice.pressure"]]);
  await page.getByRole("button", { name: "Skip voice", exact: true }).click();
  await page.locator(".evidence-decision button").first().click();
  await expect(page.locator(".report-gate")).toHaveCount(0);
});

test("a recorded evidence choice receives a reaction after its decision is resolved", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, pendingDecisionGame(), true, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.getByRole("button", { name: "Skip voice", exact: true }).waitFor();
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await page.locator(".evidence-decision button").first().click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([captainVoiceMessages["captainVoice.decisionObserve"]]);
});

test("a quick evidence choice cannot replace an unheard pressure warning", async ({ page }) => {
  await mockSpeech(page);
  const game = pendingDecisionGame();
  game.impact = 76;
  game.turns.at(-1)!.impactChange = 8;
  delete game.turns.at(-1)!.movement;
  await openWithSave(page, game, true, voicePreferences);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await expect(page.locator(".report-gate")).toBeVisible();
  await expect(page.getByRole("region", { name: "Incident Captain" })).toContainText(captainVoiceMessages["captainVoice.pressure"]);
  await page.locator(".evidence-decision button").first().click();
  await page.clock.runFor(500);
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toContain(captainVoiceMessages["captainVoice.pressure"]);
});

test("unavailable recordings leaves the text and game controls usable", async ({ page }) => {
  await mockSpeech(page, false);
  await openWithSave(page, pendingDecisionGame(), true, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  const voice = page.getByRole("region", { name: "Incident Captain" });
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect(voice.getByRole("status")).toContainText("Voice is unavailable");
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.firstFinding"]);
  await expect(page.locator(".evidence-decision button").first()).toBeEnabled();
  await page.locator(".evidence-decision button").first().click();
  await expect(page.locator(".report-gate")).toHaveCount(0);
});

test("a browser that refuses audio playback still accepts the evidence decision", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, pendingDecisionGame(), true, voicePreferences);
  await page.evaluate(() => { window.captainSpeechProbe.refuse = true; });
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.getByRole("button", { name: "Listen", exact: true }).click();
  await expect(page.locator(".captain-voice-status")).toContainText("Voice is unavailable");
  await page.locator(".evidence-decision button").first().click();
  await expect(page.locator(".report-gate")).toHaveCount(0);
});

test("Bot Commander practice does not speak", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, null, false, voicePreferences);
  await page.locator(".advanced-setup > summary").click();
  await page.locator("#bot-start").click();
  await page.getByRole("button", { name: /Begin investigation/i }).first().click();
  await expect(page.getByRole("button", { name: "Assume command", exact: true })).toBeVisible();
  await expect(page.locator(".captain-voice")).toHaveCount(0);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
});

test("an unavailable optional voice download never blocks the operation", async ({ page }) => {
  await openWithSave(page, null, false, { voice: false, music: false, sound: false, haptics: false });
  await page.getByRole("button", { name: "Game settings" }).click();
  // Settings is loaded; block the optional player before enabling its test.
  await page.route("**/_next/static/**/*.js", route => route.abort());
  await page.locator("#voice-setting").click();
  await expect(page.getByRole("status").filter({ hasText: "Captain voice is unavailable" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Begin investigation/i }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "Captain voice is unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Assume command", exact: true }).click();
  await expect(page.locator(".game-screen")).toBeVisible();
});

test("evidence choices get a matching reaction once, with replay and skip", async ({ page }) => {
  test.setTimeout(90_000);
  await mockSpeech(page);
  for (const [index, cue] of ["decisionObserve", "decisionAct", "decisionAttribute", "decisionContain", "decisionNotify"].entries()) {
    await openWithSave(page, pendingDecisionGame(), false, voicePreferences);
    await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
    await expect(page.locator(".evidence-decision button[data-response]")).toHaveCount(5);
    await page.locator(".evidence-decision button[data-response]").nth(index).click();
    await expect(page.locator(".report-gate")).toHaveCount(0);
    const voice = page.getByRole("region", { name: "Incident Captain" });
    const text = captainVoiceMessages[`captainVoice.${cue}` as keyof typeof captainVoiceMessages];
    await expect(voice).toContainText(text);
    await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(text);
    await voice.getByRole("button", { name: "Skip voice" }).click();
    const count = await page.evaluate(() => window.captainSpeechProbe.lines.length);
    await page.getByRole("button", { name: "Continue investigation", exact: true }).click();
    if (cue === "decisionNotify") {
      for (const width of [320, 375, 430, 768, 810, 820, 834, 1024, 1080, 1194, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(voice).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await page.addScriptTag({ content: axeSource });
      const violations = await page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (context: string, options: unknown) => Promise<{ violations: unknown[] }> } }).axe;
        return (await axe.run(".investigation-actions", { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations;
      });
      expect(violations).toEqual([]);
    }
    await page.getByRole("button", { name: /^Briefing/ }).click();
    await page.getByRole("button", { name: /^Investigate/ }).click();
    await expect(voice).toContainText(text);
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(count);
    await voice.getByRole("button", { name: "Listen" }).click();
    await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(count + 1);
  }
});

test("response guidance waits for Listen while closing assessments play once", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, responsePhaseGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await page.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.response"]);
  await page.locator(".response-options > button").first().click();
  await page.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.containmentLow"]);
  await page.locator(".response-options > button").first().click();
  await page.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.assuranceLow"]);
  await page.locator(".response-options > button").first().click();
  await expect(page.locator(".resolution")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(4);
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.recoveryLow"]);
  await page.locator(".end-banner button").click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(5);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(5);
});

test("response reactions describe accepted risk without interrupting the next decision", async ({ page }) => {
  await mockSpeech(page);
  await openWithSave(page, responsePhaseGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  const voice = page.getByRole("region", { name: "Incident Captain" });
  await page.locator(".response-options > button").nth(2).click();
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.containmentHigh"]);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.containmentHigh"]);
  await page.locator(".response-options > button").nth(2).click();
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.assuranceModerate"]);
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.assuranceModerate"]);
  await page.locator(".response-options > button").nth(2).click();
  await expect(page.locator(".resolution-lost")).toContainText("Access survived recovery");
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.lost"]);

  // Quickly advancing never starts stale reaction speech from an earlier phase.
  await openWithSave(page, responsePhaseGame(), false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.locator(".response-options > button").first().click();
  await page.locator(".response-options > button").first().click();
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.assuranceLow"]);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
  await voice.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([captainVoiceMessages["captainVoice.assuranceLow"]]);

  // The same patch after isolation and verification succeeds.
  await page.locator(".response-options > button").nth(2).click();
  await expect(page.locator(".resolution-won")).toBeVisible();
  await expect(voice).toContainText(captainVoiceMessages["captainVoice.recoveryModerate"]);
});

test("resuming historical evidence choices does not replay their reactions", async ({ page }) => {
  await mockSpeech(page);
  const game = resolveDecision(pendingDecisionGame(), "observe");
  await openWithSave(page, game, false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await expect(page.locator(".investigation-actions .captain-voice")).toHaveCount(0);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines)).toEqual([]);
});

test("spoken debrief follows the result, plays three segments, and respects skip and replay", async ({ page }) => {
  const initial = responsePhaseGame();
  const finished = ["isolate", "preserve", "rebuild"].reduce((game, choice) => resolveResponse(game, choice), initial);
  const risk = responseOptionsFor(finished).recovery.find(option => option.id === finished.responseChoices[2])?.residual;
  const lines = captainDebriefFor(finished, getOutcome(finished).grade, risk).map(cue => captainVoiceMessages[`captainVoice.${cue}` as keyof typeof captainVoiceMessages]);
  await mockSpeech(page);
  await openWithSave(page, initial, false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  for (let phase = 0; phase < 3; phase++) await page.locator(".response-options > button").first().click();
  await page.locator(".end-banner button").click();
  const voice = page.getByRole("dialog").getByRole("region", { name: "Incident Captain" });
  await expect(voice).toContainText(lines.join(" "));
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(lines[0]);
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(lines[1]);
  await voice.getByRole("button", { name: "Skip voice" }).click();
  await page.evaluate(() => window.captainSpeechProbe.finish());
  expect(await page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(lines[1]);
  await voice.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(lines[0]);
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(lines[2]);
  await page.evaluate(() => window.captainSpeechProbe.finish());
  await expect(voice.getByRole("button", { name: "Listen" })).toHaveAttribute("aria-disabled", "false");
  const count = await page.evaluate(() => window.captainSpeechProbe.lines.length);
  await page.keyboard.press("Escape");
  await page.locator(".end-banner button").click();
  await page.waitForTimeout(1100);
  expect(await page.evaluate(() => window.captainSpeechProbe.lines.length)).toBe(count);
});

test("all cases receive matching voiced findings and their own opening", async ({ page }) => {
  test.setTimeout(90_000);
  await mockSpeech(page);
  const other = { ...pendingDecisionGame(), scenario: 1 };
  await openWithSave(page, other, true, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  await page.getByRole("button", { name: "Listen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.firstFinding"]);
  for (let scenario = 0; scenario < 10; scenario++) {
    await openWithSave(page, null, false, voicePreferences);
    await page.locator(".mission-selector button").nth(scenario).click();
    await page.getByRole("button", { name: /Begin investigation/i }).first().click();
    const key = scenario === 0 ? "captainVoice.opening" : `captainVoice.opening${scenario}` as keyof typeof captainVoiceMessages;
    await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages[key]);
  }
});

test("an unsuccessful investigation check gets guidance without blocking another action", async ({ page }) => {
  const opening = { ...newGame(0, "training", () => 0), injectDeck: [] };
  const failed = playTurn(opening, "dns", 1);
  expect(failed.turns.at(-1)?.success).toBe(false);
  await mockSpeech(page);
  await openWithSave(page, failed, false, voicePreferences);
  await page.getByRole("button", { name: /^Resume “.+”$/ }).click();
  // Reopen the latest report from the investigation record.
  await page.getByRole("button", { name: /^Briefing/ }).first().click();
  await page.locator(".log-entry").first().click();
  await expect.poll(() => page.evaluate(() => window.captainSpeechProbe.lines.at(-1))).toBe(captainVoiceMessages["captainVoice.failedCheck"]);
});

test("voice controls and captions fit phones and tablets", async ({ page }) => {
  test.setTimeout(90_000);
  await mockSpeech(page);
  const finished = ["isolate", "preserve", "rebuild"].reduce((game, choice) => resolveResponse(game, choice), responsePhaseGame());
  // Finished saves are deliberately not resumable, so exercise the closing
  // surface by completing a response fixture in the browser instead.
  expect(finished.status).toBe("won");
  await openWithSave(page, responsePhaseGame(), false, voicePreferences, "/play?locale=en-XA");
  await page.locator(".resume-card button").first().click();
  for (const surface of ["response", "debrief"]) {
    if (surface === "debrief") {
      for (let phase = 0; phase < 3; phase++) await page.locator(".response-options > button").first().click();
      await page.locator(".end-banner button").click();
    }
    for (const width of [320, 375, 430, 768, 810, 820, 834, 1024, 1080, 1194, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const voice = page.locator(".captain-voice");
    await expect(voice).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const button of await voice.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations);
    expect(violations, `voice surface at ${width}px`).toEqual([]);
    if (width === 375 || width === 1280) await page.screenshot({ path: test.info().outputPath(`voice-${surface}-${width}.png`), fullPage: true });
    }
  }
});
