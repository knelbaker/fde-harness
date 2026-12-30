import { readFileSync } from "node:fs";
import type { Run } from "../shared/engine.ts";
import { grade, heldOut, type Attempt } from "./grader.ts";
import { execute, type Execution } from "./sandbox.ts";

const source = readFileSync("scenarios/northline/adapter.mts", "utf8");
export function fixture(initial: boolean) {
  return initial
    ? source.replace("const initial = false", "const initial = true")
    : source;
}

export async function runAttempt(
  run: Run,
  initial: boolean,
  signal: AbortSignal,
) {
  const adapter = fixture(initial);
  const executions: Execution[] = [];
  const attempt: Attempt = {
    initial,
    created: Date.now(),
    results: [],
    rows: [],
    reconstructed: false,
    executions,
  };
  for (const suite of ["Public", "Held-out"] as const) {
    const docs = suite === "Public" ? run.inputs! : heldOut(run.id, run.cents);
    const { execution, rows } = await execute(
      adapter,
      docs,
      run.cents,
      suite,
      signal,
    );
    executions.push(execution);
    if (execution.reason !== "Completed" || !rows || signal.aborted)
      return { executions };
    if (suite === "Public") attempt.rows = rows;
    attempt.results.push(...grade(docs, run.cents, rows, suite));
    if (initial) break;
  }
  return { attempt, executions };
}
