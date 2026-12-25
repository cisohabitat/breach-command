import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { newGame } from "../lib/advanced-game.ts";
import { MAX_SAVE_CHARS, parseSaveJson } from "../lib/safe-json.ts";
import { parseSession, serialiseSession } from "../lib/session.ts";
import { isMessage, level, lit, MAX_MESSAGE_OUTPUT, msg, ref, resolveRef, say, type Message } from "../lib/i18n/message.ts";
import { interpolate, register, registered, translate, type MessageKey } from "../lib/i18n/index.ts";
import { ledgerCsv, parseLedger } from "../lib/ledger.ts";

test("untrusted saves have bounded structure and cannot carry prototype keys", () => {
  for (const key of ["__proto__", "constructor", "prototype"]) {
    assert.throws(() => parseSaveJson(`{"nested":{"${key}":{}}}`));
  }
  assert.throws(() => parseSaveJson(JSON.stringify("x".repeat(MAX_SAVE_CHARS))));
  assert.throws(() => parseSaveJson("[".repeat(34) + "0" + "]".repeat(34)));
  assert.throws(() => parseSaveJson(JSON.stringify(Array(5001).fill(0))));
  assert.deepEqual(parseSaveJson('{"message":"<script>text only</script>"}'), { message: "<script>text only</script>" });
  const sound = newGame(0, "training", () => 0);
  const saved = JSON.parse(serialiseSession(sound, true, false));
  for (const override of [{ difficulty: "constructor" }, { hypothesis: "toString" }, { campaignRoute: "toString" }, { caseTheory: "__proto__" }, { turns: [{ number: 1, raw: 10, modifier: 0, total: 10, procedure: "network", plan: { scope: "toString", intensity: "rapid" } }] }, { injectDeck: [999] }, { adversaryMemory: {} }, { hypothesisHistory: [null] }, { lastUsed: { email: {} } }]) {
    assert.equal(parseSession(JSON.stringify({ ...saved, game: { ...sound, ...override } })), null);
  }
  assert.ok(parseSession(JSON.stringify(saved)), "ordinary saves still migrate");
});

test("saved messages validate their entire tree before rendering", () => {
  for (const bad of [{ key: null }, { ref: [] }, { text: 4 }, { key: "legacy.text", params: { text: null } }, { key: "legacy.text", params: [] }, { text: "ok", form: "invalid" }, { key: "legacy.text", text: "ambiguous" }]) assert.equal(isMessage(bad), false);
  const cycle = { key: "legacy.text", params: {} as Record<string, unknown> };
  cycle.params.text = cycle;
  assert.equal(isMessage(cycle), false);
  const good = msg("legacy.text", { text: msg("legacy.text", { text: "<img src=x onerror=alert(1)>" }) });
  assert.ok(isMessage(good));
  assert.equal(say(good), "<img src=x onerror=alert(1)>", "text remains text for React to escape");
  for (const key of ["constructor", "toString", "__proto__"]) {
    assert.equal(registered(key), false);
    assert.equal(translate("en", key as MessageKey), key);
    assert.equal(resolveRef(`attacks.${key}`), undefined);
    assert.equal(say(level(key)), key);
  }
  assert.equal(interpolate("en", "{constructor} {toString}"), "{constructor} {toString}");
});

test("nested save records cannot fault evidence, history or response views", () => {
  const sound = newGame(0, "training", () => 0);
  const saved = JSON.parse(serialiseSession(sound, true, false));
  const malformed = [
    { evidence: [{ id: {}, turn: 1, confidence: "HIGH" }] },
    { evidence: [{ id: "E1-network", turn: 1, confidence: "invalid" }] },
    { correlations: [{}] },
    { correlations: [{ evidence: "E1-network" }] },
    { correlations: [{ evidence: ["missing", "other"] }] },
    { mapHistory: [{ node: {}, action: "monitor", turn: 1 }] },
    { hypothesisHistory: [{ turn: 1, id: "toString" }] },
    { caseTheoryHistory: [{ turn: 1, objective: "toString" }] },
    { turns: [{ number: 1, raw: {}, modifier: 0, total: 1, procedure: "network" }] },
    { status: "response", revealed: sound.chain, responseChoices: ["missing-choice"] },
  ];
  for (const override of malformed) assert.equal(parseSession(JSON.stringify({ ...saved, game: { ...sound, ...override } })), null);
});

test("imported messages cannot turn identifiers into expanding templates", () => {
  let payload: Message = { text: "x".repeat(64) };
  for (let depth = 0; depth < 4; depth++) payload = { key: "{text}".repeat(10) as MessageKey, params: { text: payload } };
  assert.equal(isMessage(payload), false);
  assert.equal(say(payload), "{text}".repeat(10), "an unknown key stays literal");
  assert.equal(say(ref("{text}{text}", { text: "expanded" })), "{text}{text}", "an unresolved reference stays literal");
  assert.equal(isMessage(ref("{text}{text}")), false);
  const saved = JSON.parse(serialiseSession(newGame(0, "training", () => 0), true, false));
  saved.game.adversaryEvent = payload;
  assert.equal(say(parseSession(JSON.stringify(saved))!.game.adversaryEvent!), "", "the import substitutes safe fallback text");
  // Even a trusted catalogue can legitimately reuse a parameter. Recursive
  // messages must not amplify that reuse beyond the per-result bound.
  register({ "security.repeat": "{text}{text}" });
  let repeated: Message = { text: "x".repeat(64) };
  for (let depth = 0; depth < 10; depth++) repeated = msg("security.repeat" as MessageKey, { text: repeated });
  assert.ok(isMessage(repeated));
  assert.equal(say(repeated).length, MAX_MESSAGE_OUTPUT);
  assert.equal(say(repeated, "en-XA").length, MAX_MESSAGE_OUTPUT);
  assert.equal(say(lit("İ".repeat(MAX_MESSAGE_OUTPUT), "lower")).length, MAX_MESSAGE_OUTPUT, "case folding cannot expand past the bound");
});

test("CSV exports neutralise spreadsheet formulas from imported records", () => {
  for (const formula of ["=1+1", "+1+1", "-1+1", "@SUM(1)", "\t=1+1", "\r=1+1", "\n=1+1", "  =1+1"]) {
    const records = parseLedger([{ at: 0, scenario: 0, difficulty: "training", mode: formula, outcome: "won", score: 80, hypothesis: 5, stages: 4, turns: 8, code: formula }], 10);
    assert.equal(records.length, 1);
    const csv = ledgerCsv(records, () => "Case");
    assert.ok(csv.includes(`'${formula}`));
    assert.ok(!csv.includes(`,${formula},`));
  }
});

test("service worker isolates game caches and only stores public assets", async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const deleted: string[] = [];
  const opened: string[] = [];
  const puts: string[] = [];
  const cache = { match: async (key: unknown) => key === "/" ? "current shell" : undefined, put: async (request: { url: string }) => { puts.push(request.url); } };
  const scope = {
    URL, Response,
    self: { location: new URL("https://game.test/sw.js?v=test"), clients: { claim: async () => {} }, addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; } },
    caches: { keys: async () => ["other-app", "breach-command-old", "breach-command-test"], delete: async (key: string) => { deleted.push(key); }, open: async (key: string) => { opened.push(key); return cache; } },
    fetch: async () => { throw new Error("offline"); },
  };
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const api = runInNewContext(source + "\n({ cacheableRequest, worthCaching })", scope);
  let lifetime: Promise<unknown> = Promise.resolve();
  handlers.activate({ waitUntil: (promise: Promise<unknown>) => { lifetime = promise; } });
  await lifetime;
  assert.deepEqual(deleted, ["breach-command-old"]);
  const request = (path: string, mode = "cors", headers = {}) => ({ url: new URL(path, "https://game.test").href, method: "GET", mode, headers: new Headers(headers) });
  const response = { ok: true, status: 200, type: "basic", redirected: false, headers: new Headers() };
  for (const path of ["/_next/static/a.js", "/art/sectors/quiet-office.webp", "/audio/captain/reviewReading.mp3", "/art/title/phone.jpg", "/art/title/portrait.jpg", "/art/title/landscape.jpg"]) assert.ok(api.worthCaching(request(path), response));
  for (const path of ["/api/session", "/private", "/_next/static/a.js?secret=1", "/art/title/phone.jpg?token=x", "/art/title/private.jpg", "https://other.test/a.js"]) assert.equal(api.cacheableRequest(request(path)), false);
  for (const headers of [{ authorization: "Bearer private" }, { range: "bytes=0-10" }, { rsc: "1" }]) assert.equal(api.cacheableRequest(request("/", "navigate", headers)), false);
  for (const change of [{ status: 206 }, { redirected: true }, { headers: new Headers({ "cache-control": "private, max-age=60" }) }, { headers: new Headers({ "cache-control": "no-store" }) }]) assert.equal(api.worthCaching(request("/", "navigate"), { ...response, ...change }), false);
  assert.equal(api.worthCaching(request("/?locale=en-XA", "navigate"), response), false);
  let answer: Promise<unknown> = Promise.resolve();
  handlers.fetch({ request: request("/?locale=en-XA", "navigate"), waitUntil: (p: Promise<unknown>) => { lifetime = p; }, respondWith: (p: Promise<unknown>) => { answer = p; } });
  assert.equal(await answer, "current shell");
  await lifetime;
  assert.deepEqual(opened, ["breach-command-test"]);
  assert.deepEqual(puts, []);
  runInNewContext(source, { ...scope, fetch: async () => ({ ...response, clone: () => response }) });
  handlers.fetch({ request: request("/_next/static/loaded.js"), waitUntil: (p: Promise<unknown>) => { lifetime = p; }, respondWith: (p: Promise<unknown>) => { answer = p; } });
  await answer;
  await lifetime;
  assert.deepEqual(puts, ["https://game.test/_next/static/loaded.js"], "the lifetime promise includes successful cache writes");
});

test("practice warm-up accepts only its fixed public shell and clean hashed assets", async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const fetched: string[] = [], kept: string[] = [];
  const response = { ok: true, status: 200, type: "basic", redirected: false, headers: new Headers(), clone: () => ({ text: async () => '<script src="/_next/static/practice.js"></script><script src="/_next/static/secret.js?token=x"></script>' }) };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    URL, Response,
    self: { location: new URL("https://game.test/sw.js?v=test"), addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; } },
    caches: { open: async () => ({ put: async (key: string) => { kept.push(key); } }) },
    fetch: async (path: string) => { fetched.push(path); return response; },
  });
  let lifetime = Promise.resolve();
  const waitUntil = (p: Promise<void>) => { lifetime = p; };
  handlers.message({ data: { path: "/private" }, source: { url: "https://game.test/practice" }, waitUntil });
  handlers.message({ data: "cache-practice", source: { url: "https://other.test/practice" }, waitUntil });
  assert.deepEqual(fetched, []);
  handlers.message({ data: "cache-practice", source: { url: "https://game.test/practice?lesson=signal" }, waitUntil });
  await lifetime;
  assert.deepEqual(fetched, ["/practice", "/_next/static/practice.js"]);
  assert.deepEqual(kept, ["/_next/static/practice.js", "/practice"]);
  const replies: boolean[] = [];
  handlers.message({ data: "cache-educators", source: { url: "https://game.test/educators?group=1" }, ports: [{ postMessage: (ok: boolean) => replies.push(ok) }], waitUntil });
  await lifetime;
  assert.deepEqual(replies, [true]);
  assert.deepEqual(kept.slice(2), ["/_next/static/practice.js", "/educators"]);
});
