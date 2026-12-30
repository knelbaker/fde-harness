import { readFileSync } from "node:fs";
import {
  budget,
  scenarios,
  trial,
  files,
  schedule,
  regrade,
} from "../server/benchmark.ts";
import { execute } from "../server/sandbox.ts";

const args = process.argv.slice(2);
const model = args[0] === "--local" ? args[1] : undefined;
const path = args[0] === "--regrade" ? args[1] : undefined;
const jobs =
  args.length === 4 && model
    ? schedule().filter((r) => r.name === args[2] && String(r.seed) === args[3])
    : schedule();
if (
  args.length &&
  !(args.length === 2 && (model?.trim() || path)) &&
  !(args.length === 4 && model?.trim() && jobs.length === 2)
)
  throw Error(
    "Usage: npm run bench -- [--local model-id [scenario seed] | --regrade file.jsonl]",
  );
if (model) {
  const { execution } = await execute(
    'console.log("[]")',
    files("northline"),
    500,
    "Public",
    new AbortController().signal,
  );
  if (execution.reason !== "Completed")
    throw Error("Docker preflight failed: " + execution.reason);
}
const records = path ? regrade(readFileSync(path, "utf8")) : [];
if (!path)
  for (const { name, seed, arm } of jobs) {
    const record = await trial(name, seed, arm, model);
    records.push(record);
    console.log(JSON.stringify(record));
  }
console.error(
  JSON.stringify({
    budget: path ? undefined : budget,
    model: records[0].model,
    mode: path
      ? "offline regrade"
      : model
        ? "local model"
        : "synthetic fault injection",
  }),
);
for (const name of scenarios)
  for (const arm of ["baseline", "harness"]) {
    const group = records.filter((r) => r.name === name && r.arm === arm);
    if (!group.length) continue;
    const calls = group.flatMap((r) => r.usage);
    const total = (values: (number | null)[]) =>
      values.some((x) => x === null)
        ? null
        : values.reduce<number>((sum, x) => sum + x!, 0);
    console.error(
      JSON.stringify({
        name,
        arm,
        trials: group.length,
        passes: group.filter((r) => r.passed).length,
        discovered: group.filter((r) => r.discovered).length,
        graded: group.filter((r) => r.missed !== null).length,
        missed: total(group.map((r) => r.missed)),
        falseAlarms: total(group.map((r) => r.falseAlarms)),
        reviews: total(group.map((r) => r.reviews)),
        ms: total(group.map((r) => r.ms)),
        tokens: total(calls.map((c) => c.tokens)),
        cost: total(calls.map((c) => c.cost)),
        interventions: total(group.map((r) => r.interventions)),
      }),
    );
  }
