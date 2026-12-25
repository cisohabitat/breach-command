"use client";

import { useState } from "react";
import { difficulties, scenarios, type Difficulty } from "@/lib/scenarios";
import { encodeChallenge } from "@/lib/challenge";

const levels = ["training", "operational", "crisis"] as const;
const outcomes = ["Won", "Lost", "Exercise", "Stopped"] as const;
type Row = { code: string; level: Difficulty; minutes: number; outcome: typeof outcomes[number]; independent: boolean; evidence: boolean; tradeoff: boolean };

function nextLevel(row: Row) {
  const index = levels.indexOf(row.level);
  if (!row.independent || !row.evidence) return levels[Math.max(0, index - 1)];
  if (row.tradeoff && row.outcome === "Won") return levels[Math.min(2, index + 1)];
  return row.level;
}

function exportResults(rows: Row[]) {
  const header = "Group,Code,Difficulty,Minutes,Outcome,Independent start,Evidence explained,Tradeoff explained,Suggested difficulty";
  const lines = rows.map((r, i) => [i + 1, r.code, r.level, r.minutes, r.outcome, r.independent, r.evidence, r.tradeoff, nextLevel(r)].join(","));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([[header, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" }));
  link.download = "breach-command-workshop.csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Workshop() {
  const [level, setLevel] = useState<Difficulty>("training");
  const [scenario, setScenario] = useState(0);
  const [number, setNumber] = useState("1");
  const [rows, setRows] = useState<Row[]>([]);
  const code = /^[1-9]\d{0,5}$/.test(number) ? encodeChallenge({ mode: "campaign", scenario, difficulty: level, seed: Number(number), specialist: "hunter" }) : null;
  return <section className="workshop" aria-labelledby="workshop-title">
    <h2 id="workshop-title">Facilitator worksheet</h2>
    <p>Give each group the same case and code. In Advanced operation settings, load the code before beginning. Use separate devices for first attempts. Keep this worksheet open in its own tab.</p>
    <div className="workshop-controls">
      <label>Case<select value={scenario} onChange={e => setScenario(Number(e.target.value))}>{scenarios.map((item, i) => <option key={i} value={i}>{item.title}</option>)}</select></label>
      <label>Difficulty<select value={level} onChange={e => setLevel(e.target.value as Difficulty)}>{levels.map(id => <option key={id} value={id}>{difficulties[id].title}</option>)}</select></label>
      <label>Exercise number (1–999999)<input type="number" min={1} max={999999} value={number} onChange={e => setNumber(e.target.value)} /></label>
    </div>
    <p role="status">Group code · <code>{code ?? "Enter a whole number from 1 to 999999."}</code></p>
    <h3>Observe before coaching</h3>
    <p>Ask the group to start unaided. At the second confirmed stage ask which evidence changed their reading. Before recovery ask what service cost they would accept and why. Mark only what you observed.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!code) return;
      const form = event.currentTarget;
      const data = new FormData(form);
      const outcome = outcomes.find(item => item === data.get("outcome"));
      const minutes = Number(data.get("minutes"));
      if (!outcome || !Number.isInteger(minutes) || minutes < 1 || minutes > 240) return;
      setRows(previous => [...previous, { code, level, minutes, outcome, independent: data.has("independent"), evidence: data.has("evidence"), tradeoff: data.has("tradeoff") }]);
      form.reset();
    }}>
      <fieldset>
        <legend>Group {rows.length + 1}</legend>
        <label>Minutes played<input name="minutes" type="number" min={1} max={240} required /></label>
        <label>Outcome<select name="outcome" defaultValue="" required><option value="" disabled>Choose outcome</option>{outcomes.map(item => <option key={item}>{item}</option>)}</select></label>
        <label><input type="checkbox" name="independent" /> Started without help</label>
        <label><input type="checkbox" name="evidence" /> Explained the evidence</label>
        <label><input type="checkbox" name="tradeoff" /> Explained a service trade-off</label>
        <button disabled={!code}>Record group</button>
      </fieldset>
    </form>
    <p>These anonymous rows disappear on reload. Save the CSV before leaving. The suggested level is a teaching aid. Step down for a guided start or unclear reasoning. Step up after an independent win with both explanations. Otherwise repeat at the same level.</p>
    <div aria-live="polite">
      {rows.length > 0 && <><h3>Groups recorded · {rows.length}</h3><ol>{rows.map((row, index) => <li key={index}>
        <code>{row.code}</code> · {row.minutes} min · {row.outcome} · Next session: <strong>{difficulties[nextLevel(row)].title}</strong>
      </li>)}</ol></>}
    </div>
    <button disabled={!rows.length} onClick={() => exportResults(rows)}>Save observations as CSV</button>
    <button disabled={!rows.length} onClick={() => setRows(rows.slice(0, -1))}>Undo last group</button>
    <button onClick={() => window.print()}>Print educator pack</button>
  </section>;
}
