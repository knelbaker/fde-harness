export const steps = [
  [0, "Run initialized"],
  [0, "Indexed 3 source documents"],
  [1, "Parsed 6 invoices and 4 shipments"],
  [1, "Detected duplicate invoice I-02"],
  [1, "Mapped invoice and shipment fields"],
  [1, "Identified missing variance policy"],
  [2, "Waiting for operator approval"],
  [3, "Variance policy approved"],
  [3, "Generated reconciliation adapter"],
  [4, "Running public checks"],
  [4, "Initial checks finished"],
  [3, "Deduplicated IDs and fixed inclusive tolerance"],
  [4, "Final checks finished"],
  [5, "Handoff report ready"],
] as const;
export const waiting = 6,
  done = steps.length - 1;
export type Run = {
  live?: import("../server/live.ts").Live;
  id: number;
  step: number;
  cents: number;
  times: number[];
  cancelled?: number;
  scores?: number[];
  failed?: boolean;
  executions?: import("../server/sandbox.ts").Execution[];
  evaluations?: import("../server/grader.ts").Attempt[];
  inputs?: State["docs"];
  output?: ReturnType<typeof report>;
};
export type State = { runs: Run[]; docs: Record<string, string> };
export function status(r: Run) {
  if (r.cancelled) return "Cancelled";
  if (r.live?.paused) return "Paused";
  if (r.failed) return "Failed";
  if (r.step === done) return "Completed";
  return r.step === waiting ? "Awaiting approval" : "Running";
}
export function exportHandoff(r: Run) {
  const build = r.live?.candidates.at(-1);
  if (
    status(r) !== "Completed" ||
    !r.live?.frozen ||
    !build ||
    !r.inputs ||
    !r.output
  )
    throw Error("A completed live run is required for handoff.");
  return JSON.stringify(
    {
      inputs: r.inputs,
      cents: r.cents,
      plan: r.live.plan,
      approval: r.live.approval,
      frozen: r.live.frozen,
      build,
      rows: r.output,
      instructions:
        "From this repository with Docker and node:24-alpine, run npm run verify -- run-" +
        r.id +
        ".json",
    },
    null,
    2,
  );
}
export function report(docs: State["docs"], cents: number, initial = false) {
  const rows = (name: string) =>
    docs[name]
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.split(","));
  const shipments = new Map(
    rows("shipments.csv").map(([id, cost]) => [id, cost] as const),
  );
  const seen = new Set<string>();
  return rows("invoices.csv")
    .filter(([id]) => {
      if (!initial && seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map(([id, shipment, amount]) => {
      const billed = Number(amount.replace(".", ""));
      const delta = shipments.has(shipment)
        ? billed - Number(shipments.get(shipment))
        : null;
      const reason =
        delta === null
          ? "unknown_shipment"
          : (initial ? Math.abs(delta) >= cents : Math.abs(delta) > cents)
            ? "variance"
            : "within_tolerance";
      return {
        id,
        billed,
        delta,
        reason,
        status: reason === "within_tolerance" ? "match" : "review",
      };
    });
}
