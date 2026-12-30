import { budget, scenarios, trial, files } from "../server/benchmark.ts";
import { execute } from "../server/sandbox.ts";

const args = process.argv.slice(2);
const model = args[0] === "--local" ? args[1] : undefined;
if (args.length && (!model || args.length !== 2))
  throw Error("Usage: npm run bench -- [--local model-id]");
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
const records = [];
for (const name of scenarios)
  for (let seed = 1; seed <= 5; seed++) {
    const arms = ["baseline", "harness"] as const;
    for (const arm of seed % 2 ? arms : [...arms].reverse()) {
      const record = await trial(name, seed, arm, model);
      records.push(record);
      console.log(JSON.stringify(record));
    }
  }
console.error(
  JSON.stringify({
    budget,
    mode: model ? "local model" : "synthetic fault injection",
  }),
);
for (const name of scenarios)
  for (const arm of ["baseline", "harness"]) {
    const group = records.filter((r) => r.name === name && r.arm === arm);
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
