# Saved-session corpus

Version 22 adds optional scoring model 2, reconciled turn-meter calculations and
actual evidence-decision snapshots. Older operations retain their original score
model and receive no invented history. The version 22 opening exercises both new
record types; malformed calculations and out-of-range context are rejected.

Version 23 adds rules version 2 (`docs/design/REVIEW-FIXES-2026-10-25.md`).
Older operations keep their rules; its canonical opening was written by the
code that introduced it.

One saved operation from each `SESSION_VERSION` since 10, each written by the
code of its own era: the last commit at that version played the same opening
(Energy support, Operational, two turns, a revision between them) with its own
engine and serialised it with its own `serialiseSession`. `tests/saves.test.ts`
asserts that every one still migrates, keeps its turns and plays on to an
ending in today's engine.

When `SESSION_VERSION` moves, add the save the outgoing version writes before
the change lands: check out the last commit at that version, run the opening in
`tests/saves.test.ts`'s header comment against it, and save the output here as
`session-vN.json`. A migration bug is otherwise found by a player.

`../full/full-v18.json` is a whole operation, not an opening: the Bot
Commander's campaign operation on the energy-support case from seed 1, with injects,
an adaptation, map actions, comparisons, a command event and a crisis, saved
by version 18 with the setup that reproduces it. `tests/full-save.test.ts`
plays the same seed with today's engine and requires every sentence it stores
to read as version 18's did, and the old save to migrate and read as it did.
It was made when version 19 moved what the engine writes into messages; make
another the same way when the stored text changes shape again.

Version 20 adds challenge-generator metadata for reproducible operations. Older
saves without it keep their chain and dice but cannot issue a current-version
replay code. The canonical unseeded opening remains unseeded; challenge-version
round trips are checked separately in `tests/challenge-diversity.test.ts`.

Version 21 adds comparison-model metadata, public action-record references and
actual clamped comparison effects. Its canonical opening exercises the new
model; versions 10–20 retain the legacy comparison model without invented
references. `tests/correlation-records.test.ts` covers provenance and effects
validation, round trips, independent rewards and clamped reward consumption.

Version 25 adds adaptiveRules to new operations. Earlier saves retain their
original plans and modifiers. The canonical opening ends one check before
the first possible diversion. See tests/adaptation.test.ts for the active
diversion round trip and the version 24 migration.

Version 26 supports parallel incident orders. The canonical campaign has no secondary alert. See tests/parallel.test.ts for active orders.
