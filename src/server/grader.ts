import { report, type State, type Run } from "../shared/engine.ts";
type Docs = State["docs"];
type Row = ReturnType<typeof report>[number];
type Field = { name: string; expected: string; actual: string };
export type Result = {
  suite: "Public" | "Held-out";
  id: string;
  title: string;
  passed: boolean;
  fields: Field[];
  inputs: string[];
  description: string;
};
export type Attempt = {
  executions?: import("./sandbox.ts").Execution[];
  created: number;
  initial: boolean;
  results: Result[];
  reconstructed: boolean;
  rows: Row[];
};

// Independent oracle: look up the first occurrence of each invoice, convert
// dollars and cents separately and compare against a closed price interval.
export function reference(docs: Docs, limit: number): Row[] {
  const prices: Record<string, number> = Object.create(null);
  for (const line of docs["shipments.csv"].trim().split(/\r?\n/).slice(1)) {
    const [shipment, booked] = line.split(",");
    prices[shipment] = Number(booked);
  }
  const unique = new Map<string, Row>();
  for (const line of docs["invoices.csv"].trim().split(/\r?\n/).slice(1)) {
    const [id, shipment, amount] = line.split(",");
    if (unique.has(id)) continue;
    const [whole, fraction] = amount.split(".");
    const billed = Number(whole) * 100 + Number(fraction);
    const price = prices[shipment];
    const known = price !== undefined;
    const match = known && billed >= price - limit && billed <= price + limit;
    unique.set(id, {
      id,
      billed,
      delta: known ? billed - price : null,
      status: match ? "match" : "review",
      reason: match
        ? "within_tolerance"
        : known
          ? "variance"
          : "unknown_shipment",
    });
  }
  return [...unique.values()];
}

export function heldOut(seed: number, cents: number): Docs {
  const invoices = ["invoice_id,shipment_id,billed_usd"],
    shipments = ["shipment_id,booked_cents"];
  const differences = [cents, -cents, cents + 1, -cents - 1, 0, null];
  differences.forEach((delta, i) => {
    const booked = cents + 10000 + ((seed * 7919 + i * 239) % 25000);
    const shipment = "T-" + (i + 1);
    if (delta !== null) shipments.push(shipment + "," + booked);
    invoices.push(
      [
        "H-" + (i + 1),
        shipment,
        ((booked + (delta ?? 0)) / 100).toFixed(2),
      ].join(","),
    );
  });
  invoices.push(invoices[1]);
  return {
    "invoices.csv": invoices.join("\n"),
    "shipments.csv": shipments.join("\n"),
  };
}

const field = (name: string, e: unknown, a: unknown): Field => ({
  name,
  expected: String(e ?? "—"),
  actual: String(a ?? "—"),
});
export function grade(
  docs: Docs,
  cents: number,
  actual: Row[],
  suite: Result["suite"],
  policyMode: "absolute" | "overcharge" = "absolute",
): Result[] {
  const expected = reference(docs, cents);
  if (policyMode === "overcharge")
    for (const row of expected)
      if (row.delta !== null && row.delta < 0) {
        row.status = "match";
        row.reason = "within_tolerance";
      }
  const results: Result[] = [];
  function add(
    id: string,
    title: string,
    description: string,
    fields: Field[],
    inputs: string[],
  ) {
    results.push({
      id,
      title,
      suite,
      description,
      inputs,
      fields,
      passed: fields.every((x) => x.expected === x.actual),
    });
  }
  const raw = docs["invoices.csv"].trim().split(/\r?\n/).slice(1);
  for (const id of new Set([...expected, ...actual].map((x) => x.id))) {
    const e = expected.find((x) => x.id === id);
    const found = actual.filter((x) => x.id === id);
    const a = found[0];
    const lines = raw.filter((x) => x.split(",")[0] === id);
    const shipment = lines[0]?.split(",")[1];
    const price = docs["shipments.csv"]
      .split(/\r?\n/)
      .find((x) => x.split(",")[0] === shipment)
      ?.split(",")[1];
    const duplicate = lines.length > 1;
    const title = !e
      ? "Unexpected invoice"
      : duplicate
        ? "Duplicate invoice"
        : e.delta === null
          ? "Unknown shipment"
          : Math.abs(e.delta) === cents
            ? "Exact tolerance boundary"
            : e.delta === 0
              ? "Exact price match"
              : e.delta > 0
                ? "Positive variance"
                : "Negative variance";
    const policy = !e
      ? "Only return invoices present in the input."
      : e.delta === null
        ? "Missing shipments always require review and a blank delta."
        : (policyMode === "absolute"
            ? "Accept an absolute difference of "
            : "Accept discounts and overcharges of ") +
          cents +
          " cents or less. " +
          (e.status === "match"
            ? "This charge is within tolerance."
            : "This charge requires review.");
    add(
      id,
      title,
      (duplicate ? "Repeated invoice IDs must produce one output row. " : "") +
        policy,
      [
        field("Output rows", e ? 1 : 0, found.length),
        field("Status", e?.status, a?.status),
        field("Reason", e?.reason, a?.reason),
        field("Delta (¢)", e?.delta, a?.delta),
        field("Billed (¢)", e?.billed, a?.billed),
      ],
      [
        ...lines.map((line) => {
          const [invoice, booking, amount] = line.split(",");
          return invoice + "  /  " + booking + "  /  $" + amount;
        }),
        ...(shipment
          ? [shipment + "  /  " + (price ? price + "¢ booked" : "no booking")]
          : []),
      ],
    );
  }
  const summary = (rows: Row[]) => ({
    count: rows.length,
    total: rows.reduce((n, x) => n + x.billed, 0),
    review: rows.filter((x) => x.status === "review").length,
  });
  const e = summary(expected),
    a = summary(actual);
  const ids = actual.map((x) => x.id);
  const inputs = [
    "Input rows: " + raw.length,
    "Output IDs: " + ids.join(", "),
    "Billed cents: " + actual.map((x) => x.billed).join(" + "),
  ];
  add(
    "SUM-1",
    "Invoice count",
    "Expect one output per distinct invoice ID.",
    [field("Rows", e.count, a.count)],
    inputs,
  );
  add(
    "SUM-2",
    "Total billed",
    "Add billed cents once per invoice. Repeated charges inflate this total.",
    [field("Total (¢)", e.total, a.total)],
    inputs,
  );
  add(
    "SUM-3",
    "Review queue",
    "Compare the review queue with the reference decisions, including missing shipments.",
    [field("Review rows", e.review, a.review)],
    [
      "Expected: " +
        expected
          .filter((x) => x.status === "review")
          .map((x) => x.id)
          .join(", "),
      "Actual: " +
        actual
          .filter((x) => x.status === "review")
          .map((x) => x.id)
          .join(", "),
    ],
  );
  return results;
}
export function evaluate(
  docs: Docs,
  r: Run,
  initial: boolean,
  reconstructed = false,
): Attempt {
  const rows = report(docs, r.cents, initial);
  const results = grade(docs, r.cents, rows, "Public");
  if (!initial) {
    const hidden = heldOut(r.id, r.cents);
    results.push(
      ...grade(hidden, r.cents, report(hidden, r.cents), "Held-out"),
    );
  }
  return { created: Date.now(), initial, results, reconstructed, rows };
}
export function capture(r: Run, docs: Docs, reconstructed = false) {
  if (r.step < 10) return;
  r.evaluations ??= [];
  for (const initial of r.step >= 12 ? [true, false] : [true]) {
    if (!r.evaluations.some((a) => a.initial === initial))
      r.evaluations.push(evaluate(docs, r, initial, reconstructed));
  }
  r.scores = r.evaluations.map(
    (a) => a.results.filter((x) => !x.passed).length,
  );
  r.failed = r.step >= 12 && r.scores[1] > 0;
}
