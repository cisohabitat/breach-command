import { useState } from "react";
import { cohortReport, restoreWorksheet, type Row } from "./organisation";

export function OrganisationReport({ rows, replace }: { rows: Row[]; replace: (next: Row[]) => void }) {
  const [pending, preview] = useState<Row[]>();
  const [loading, setLoading] = useState(false);
  const [message, notify] = useState("");
  async function read(file: File) {
    preview(undefined);
    notify("");
    setLoading(true);
    try {
      const data = file.size <= 100_000 && restoreWorksheet(await file.text());
      if (!data) notify("Choose an unchanged current worksheet CSV with 1–500 groups. Existing observations are intact.");
      else preview(data);
    } catch { notify("The file could not be read. Existing observations are intact."); }
    finally { setLoading(false); }
  }
  return <section aria-labelledby="report-title">
    <h3 id="report-title">Organisation report</h3>
    <p>Compare groups within the same exercise code. Counts describe observations, not individual proficiency. Print the educator pack to keep this report.</p>
    {rows.length === 500 && <p role="status">Worksheet full. Save the CSV before starting a new worksheet.</p>}
    {cohortReport(rows).map(group => <article key={group.code}>
      <h4>Exercise <code>{group.code}</code></h4>
      <p>{group.groups} groups · Mean duration {group.minutes} min</p>
      <p>{group.counts.map(row => row.outcome + " " + row.count).join(" · ")}</p>
      <p>Independent starts {group.independent}/{group.groups} · Evidence explained {group.evidence}/{group.groups} · Trade-offs explained {group.tradeoff}/{group.groups}</p>
      <p>Next exercise · {group.independent < group.groups ? "Practise the opening without prompts." : group.evidence < group.groups ? "Ask each group to name evidence that could change its reading." : group.tradeoff < group.groups ? "Compare the service costs of two responses." : "Repeat on a new case to test transfer."}</p>
    </article>)}
    <label>Restore worksheet CSV<input type="file" accept=".csv,text/csv" disabled={loading} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void read(file);
    }} /></label>
    <p role="status">{loading ? "Reading worksheet…" : message}</p>
    {pending && <>
      <p>Replace {rows.length} current observations with {pending.length} from {cohortReport(pending).length} exercise codes? Save existing rows first. Replacement cannot be undone.</p>
      <button onClick={() => { replace(pending); preview(undefined); notify("Worksheet restored in this tab."); }}>Replace observations</button>
      <button onClick={() => preview(undefined)}>Cancel restore</button>
    </>}
  </section>;
}
