import { readFileSync } from "node:fs";
const initial = false;
const read = (file: string) => readFileSync("/input/" + file, "utf8").trim();
const table = (file: string) =>
  read(file)
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(","));
const prices = new Map(
  table("shipments.csv").map(([id, cost]) => [id, Number(cost)]),
);
const cents = Number(read("cents.txt"));
const seen = new Set<string>();
const rows = [];
for (const [id, shipment, amount] of table("invoices.csv")) {
  if (!initial && seen.has(id)) continue;
  seen.add(id);
  const billed = Number(amount.replace(".", ""));
  const delta = prices.has(shipment) ? billed - prices.get(shipment)! : null;
  const reason =
    delta === null
      ? "unknown_shipment"
      : (initial ? Math.abs(delta) >= cents : Math.abs(delta) > cents)
        ? "variance"
        : "within_tolerance";
  rows.push({
    id,
    billed,
    delta,
    reason,
    status: reason === "within_tolerance" ? "match" : "review",
  });
}
console.log(JSON.stringify(rows));
