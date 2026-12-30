import { readFileSync } from "node:fs";
import { candidate, checkTests, digest } from "../server/live.ts";
import { grade } from "../server/grader.ts";
import { execute } from "../server/sandbox.ts";
import { isDeepStrictEqual } from "node:util";

const bundle = JSON.parse(readFileSync(process.argv[2], "utf8"));
const build = candidate(JSON.stringify(bundle.build), bundle.inputs);
if (
  !Number.isSafeInteger(bundle.cents) ||
  bundle.cents < 0 ||
  digest(build) !== bundle.frozen
)
  throw Error("Invalid handoff or changed build");
const { execution, rows } = await execute(
  build.adapter,
  bundle.inputs,
  bundle.cents,
  "Public",
  new AbortController().signal,
);
if (execution.reason !== "Completed" || !rows) throw Error(execution.reason);
if (
  !isDeepStrictEqual(rows, bundle.rows) ||
  checkTests(build, rows).length ||
  grade(bundle.inputs, bundle.cents, rows, "Public").some((x) => !x.passed)
)
  throw Error("Report or test mismatch");
console.log("Public report reproduced · " + rows.length + " invoices");
