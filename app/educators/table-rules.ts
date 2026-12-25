export type Vote = "contain" | "verify" | "continue";
export const orders: Vote[] = ["contain", "verify", "continue"];
export type Round = { counts: Record<Vote, number>; action: Vote; risk: number; service: number; evidence: number; tie: boolean };
export type Table = { seats: number; risk: number; service: number; evidence: number; rounds: Round[]; votes: Vote[] };

export function startTable(seats: number): Table {
  if (![2, 3, 4].includes(seats)) throw new RangeError("Invalid seat count");
  return { seats, risk: 4, service: 6, evidence: 0, rounds: [], votes: [] };
}

export function vote(table: Table, action: Vote) {
  if (!orders.includes(action) || table.votes.length >= table.seats || table.rounds.length >= 3) return table;
  return { ...table, votes: [...table.votes, action] };
}

export function tally(table: Table) {
  const counts = { contain: 0, verify: 0, continue: 0 };
  for (const action of table.votes) counts[action]++;
  const top = Math.max(...Object.values(counts));
  return { counts, leaders: orders.filter(action => counts[action] === top) };
}

const limit = (n: number) => Math.max(0, Math.min(10, n));
export function settleRound(table: Table, action: Vote): Table {
  const { counts, leaders } = tally(table);
  if (table.rounds.length >= 3 || table.votes.length !== table.seats || !leaders.includes(action)) return table;
  const risk = limit(table.risk + (action === "contain" ? -3 : action === "verify" ? -1 : 2));
  const service = limit(table.service + (action === "contain" ? table.evidence ? -1 : -3 : action === "continue" ? 2 : -1));
  const evidence = table.evidence + Number(action === "verify");
  const record = { counts, action, risk, service, evidence, tie: leaders.length > 1 };
  return { ...table, risk, service, evidence, votes: [], rounds: [...table.rounds, record] };
}
