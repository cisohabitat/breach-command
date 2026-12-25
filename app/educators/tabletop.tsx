"use client";

import { useState } from "react";
import { orders, settleRound, startTable, tally, vote, type Table } from "./table-rules";

const roles = [
  ["Incident lead", "The last handover was incomplete. Ask what would justify narrowing the response."],
  ["Service owner", "A manual queue can cover one short outage. Ask who will keep essential work moving."],
  ["Investigator", "An independent record is available for comparison. Ask what would rule out ordinary maintenance."],
  ["Duty executive", "The next update goes to leadership. Ask which claims the evidence actually supports."],
];
const labels = { contain: "Restrict access", verify: "Verify records", continue: "Keep service open" };
const incidents = [
  "An overnight change has no matching entry in the duty log. An essential service is still running.",
  "A second team reports a queue of delayed requests. The service owner wants an update before the next shift.",
  "The handover deadline arrives. Decide how much access to leave open while the investigation continues.",
];

export function Tabletop() {
  const [table, setTable] = useState<Table>();
  const [revealed, reveal] = useState(false);
  const [reset, confirmReset] = useState(false);
  const [seats, setSeats] = useState(3);
  const stage = table?.rounds.length ?? 0;
  const seat = table?.votes.length ?? 0;
  const poll = table && seat === table.seats ? tally(table) : null;
  const finished = stage === incidents.length;
  return <section className="workshop" id="tabletop" aria-labelledby="table-title">
    <h2 id="table-title">Shared-device tabletop</h2>
    <p>Two to four people share one screen. Pass it around for private role prompts and votes, then discuss the tally. The chair rotates and breaks ties. Finish three rounds with risk at most 3, service at least 3 and at least one verified record. Scores stay in this tab until reset or reload.</p>
    {!table ? <>
      <label>Players<select value={seats} onChange={event => setSeats(Number(event.target.value))}>{[2, 3, 4].map(n => <option key={n}>{n}</option>)}</select></label>
      <button onClick={() => setTable(startTable(seats))}>Start tabletop</button>
    </> : <>
      <p><strong>Risk {table.risk}/10 · Service {table.service}/10 · Records {table.evidence}</strong></p>
      <div aria-live="polite">
        {finished ? <>
          <h3>{table.risk <= 3 && table.service >= 3 && table.evidence ? "Handover secured" : "Handover needs review"}</h3>
          <p>Which vote changed your course? How would verifying earlier have changed the cost of restricting access?</p>
        </> : <>
          <h3>Round {stage + 1} · {roles[stage % table.seats][0]} chairs</h3>
          <p>{incidents[stage]}</p>
          <p>Restricting access cuts risk by 3 and costs {table.evidence ? 1 : 3} service. Verification adds a record, reduces risk and service by 1 each, and lowers future restriction costs. Keeping service open adds 2 to both risk and service. Meters stop at 0 and 10.</p>
          {poll ? <>
            <p>{orders.map(order => labels[order] + " · " + poll.counts[order]).join(" / ")}</p>
            <p>{poll.leaders.length > 1 ? "Tie. The chair chooses between the leading orders." : "Discuss the leading order before committing."}</p>
            {poll.leaders.map(action => <button key={action} onClick={() => setTable(settleRound(table, action))}>Commit · {labels[action]}</button>)}
          </> : !revealed ? <button onClick={() => reveal(true)}>Pass to player {seat + 1} · Reveal role</button> : <fieldset>
            <legend>Player {seat + 1} · {roles[seat][0]}</legend>
            <p>{roles[seat][1]}</p>
            {orders.map(action => <button key={action} onClick={() => { setTable(vote(table, action)); reveal(false); }}>Vote · {labels[action]}</button>)}
          </fieldset>}
        </>}
      </div>
      {stage > 0 && <>
        <h3>Decision record</h3>
        <ol>{table.rounds.map((row, index) => <li key={index}>
          <strong>{labels[row.action]}</strong> · {row.counts[row.action]} of {table.seats} votes{row.tie && " · chair decided"} · Risk {row.risk} · Service {row.service} · Records {row.evidence}
        </li>)}</ol>
      </>}
      {reset ? <>
        <button onClick={() => { setTable(undefined); reveal(false); confirmReset(false); }}>Clear tabletop results</button>
        <button onClick={() => confirmReset(false)}>Keep playing</button>
      </> : <button onClick={() => confirmReset(true)}>Reset tabletop</button>}
    </>}
  </section>;
}
