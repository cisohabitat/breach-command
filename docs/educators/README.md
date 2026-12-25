# Educator pack

The pack is a page of the game itself, at `/educators`, linked from the field
guide. It is built from the tables the game reads (`lib/educators.ts` for the
session plan's question sets and what each difficulty teaches,
`plainLanguage` for the vocabulary, `difficulties` for the turn counts), so a
handout never disagrees with the screen. It prints on A4 or Letter.

The review's **Print facilitator sheet** prints one operation for a trainer:
the hidden chain with each stage's ATT&CK technique, the turn-by-turn ledger,
the decisions, what might have changed, and the question set that fits the
outcome. It gives the answer away, which the review says beside the button.

To change a question or a difficulty's description, edit `lib/educators.ts`;
both the page and the sheet follow.

## Running a repeatable workshop

1. Open the facilitator worksheet in its own tab. Choose the case, level
   and exercise number. The code fixes the incident, specialist and rolls.
   Have each team load the same code on a separate device. Check that the
   version on each device matches.
2. Ask each team to appoint a duty lead, a service owner and an evidence
   recorder. Rotate roles on the second run. Use fictional details only.
3. Before intervening, record whether the team can start unaided. Ask for
   the evidence behind a revised reading and one service cost they would
   accept. Record only demonstrated skills. Mark an interrupted attempt
   as stopped and discuss the interruption before changing difficulty.
4. Save the anonymous CSV before closing or refreshing the tab. Compare
   groups on the same code. Separate first attempts from known replays,
   drills and stopped sessions. Look for a common point of confusion
   before treating a low win rate as a difficulty problem.
5. With a new exercise number, try the suggested level and repeat the
   questions. Use the suggestions as a starting point for instruction.
   They do not adjust live game settings or assess employee performance.

For independent newcomer testing use the [playtest protocol](../playtests/PROTOCOL.md)
and [observation template](../playtests/TEMPLATE.md). A coached workshop
and automated simulations cannot establish newcomer completion rates.

## Shared tablet and local reporting

Open the educator pack online before a session. Wait for the offline-ready
message and check a disconnected reload before recording observations. For the
three-round tabletop, seat two to four participants around one device. Hand
the device over before revealing the next role. Discuss the tally and let
the rotating chair resolve ties.

For a campaign workshop, generate a common code and record one row for each
group. Use the organisation report to compare groups within each code. Print
or save the worksheet CSV before reloading. Import accepts unchanged current
exports and asks before replacing the rows. See the [release guide](../V1.md).
