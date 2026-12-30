import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { report, type State } from "../shared/engine.ts";
import { grade, heldOut, type Attempt } from "./grader.ts";
import {
  digest,
  buildPrompt,
  candidate,
  checkTests,
  readPlan,
  type Candidate,
} from "./live.ts";
import { endpoint, ollamaOutputLimit, request } from "./providers.ts";
import { execute } from "./sandbox.ts";

export const scenarios = ["northline", "harbor"] as const;
type Scenario = (typeof scenarios)[number];
type Arm = "baseline" | "harness";
type Rows = Attempt["rows"];
const threshold = { northline: 500, harbor: 200 };
export function files(name: Scenario, seed?: number) {
  if (seed === undefined)
    return Object.fromEntries(
      ["invoices.csv", "shipments.csv", "brief.md"].map((f) => [
        f,
        readFileSync("scenarios/" + name + "/" + f, "utf8").replaceAll(
          "\r\n",
          "\n",
        ),
      ]),
    );
  const docs = heldOut(seed, threshold[name]);
  if (name === "harbor") {
    docs["invoices.csv"] = docs["invoices.csv"].replace(
      "invoice_id,shipment_id,billed_usd",
      "charge_id,reservation,fee_usd",
    );
    docs["shipments.csv"] = docs["shipments.csv"].replace(
      "shipment_id,booked_cents",
      "reservation,quote_cents",
    );
  }
  return docs;
}
export function score(
  name: Scenario,
  docs: State["docs"],
  rows: Rows,
  suite: "Public" | "Held-out",
) {
  const checks = grade(
    docs,
    threshold[name],
    rows,
    suite,
    name === "harbor" ? "overcharge" : "absolute",
  );
  const classifications = checks.flatMap((x) =>
    x.fields.filter((f) => f.name === "Status"),
  );
  return {
    failures: checks
      .filter((x) => !x.passed)
      .map((x) => ({
        id: x.id,
        fields: x.fields.filter((f) => f.actual !== f.expected),
      })),
    missed: classifications.filter(
      (x) => x.expected === "review" && x.actual !== "review",
    ).length,
    falseAlarms: classifications.filter(
      (x) => x.expected !== "review" && x.actual === "review",
    ).length,
    reviews: rows.filter((x) => x.status === "review").length,
  };
}
// Trusted simulation only. The same fault schedule applies to both arms.
function scripted(name: Scenario, docs: State["docs"], version: string) {
  const rows = report(docs, threshold[name], version === "initial");
  for (const row of rows) {
    if (row.delta === null) continue;
    if (name === "harbor" && row.delta < 0) {
      row.reason = "within_tolerance";
      row.status = "match";
    }
    if (
      version === "boundary-mutant" &&
      row.delta === threshold[name] + 1 &&
      row.billed > 15000
    ) {
      row.reason = "within_tolerance";
      row.status = "match";
    }
  }
  return rows;
}
export const budget = {
  discoveryCalls: 1,
  buildCalls: 3,
  secondsPerCall: 900,
  outputTokensPerCall: ollamaOutputLimit,
  secondsPerTrial: 3690,
};
export function schedule() {
  const trials: { name: Scenario; seed: number; arm: Arm }[] = [];
  for (const name of scenarios)
    for (let seed = 1; seed <= 5; seed++) {
      const arms = ["baseline", "harness"] as const;
      for (const arm of seed % 2 ? arms : [...arms].reverse())
        trials.push({ name, seed, arm });
    }
  return trials;
}

// Recompute held-out scores from saved rows. Discovery and timing are
// observations from the original run and cannot be recovered from the rows.
export function regrade(jsonl: string) {
  const records: Awaited<ReturnType<typeof trial>>[] = jsonl
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  const expected = schedule();
  assert.equal(
    records.length,
    expected.length,
    "Expected a complete paired run",
  );
  for (const { name, seed, arm } of expected) {
    const tag = [name, seed, arm].join("/");
    const row = records.find(
      (r) => r.name === name && r.seed === seed && r.arm === arm,
    );
    assert(row, "Missing trial " + tag);
    assert(row.model && row.model === records[0].model, tag);
    assert(
      typeof row.discovered === "boolean" &&
        Number.isFinite(row.ms) &&
        row.ms >= 0,
      tag,
    );
    assert(
      Array.isArray(row.usage) &&
        row.usage.length <= budget.discoveryCalls + budget.buildCalls,
      tag,
    );
    if ("actual" in row) {
      assert(Array.isArray(row.actual), tag);
      assert.match(row.frozen ?? "", /^[a-f0-9]{64}$/, tag);
      const metrics = score(name, files(name, seed), row.actual, "Held-out");
      assert.deepEqual(row.failures, metrics.failures, tag);
      assert.equal(row.passed, metrics.failures.length === 0, tag);
      assert.equal(row.missed, metrics.missed, tag);
      assert.equal(row.falseAlarms, metrics.falseAlarms, tag);
      assert.equal(row.reviews, metrics.reviews, tag);
    } else {
      assert(row.reason && row.phase, tag);
      assert.equal(row.passed, false, tag);
      assert.deepEqual(
        [row.missed, row.falseAlarms, row.reviews],
        [null, null, null],
        tag,
      );
    }
  }
  return records;
}
export async function trial(
  name: Scenario,
  seed: number,
  arm: Arm,
  model?: string,
) {
  if (model !== undefined && !model.trim())
    throw Error("Provide a local model ID");
  const start = performance.now();
  const docs = files(name),
    cents = threshold[name];
  const policy =
    (name === "harbor"
      ? "Review only unknown reservations and overcharges strictly above "
      : "Review unknown shipments and absolute differences strictly above ") +
    cents +
    " cents.";
  const usage: { tokens: number | null; cost: number | null }[] = [];
  const deadline = AbortSignal.timeout(budget.secondsPerTrial * 1000);
  const publicFailures: unknown[] = [];
  const result = {
    name,
    seed,
    arm,
    model: model ?? "scripted-v1",
    interventions: 0,
    usage,
    publicFailures,
  };
  let frozen: string | undefined,
    phase = "discovery",
    discovered = false;
  async function ask(prompt: string) {
    let output = "";
    const entry: { tokens: number | null; cost: number | null } = {
      tokens: null,
      cost: null,
    };
    usage.push(entry);
    const base = endpoint(
      "ollama",
      process.env.FDE_OLLAMA_URL ?? "http://127.0.0.1:11434/v1",
    );
    await request("ollama", base, "", model, {
      prompt,
      longCompletion: true,
      onUsage(tokens, cost) {
        entry.tokens = tokens;
        entry.cost = cost;
      },
      signal: AbortSignal.any([
        deadline,
        AbortSignal.timeout(budget.secondsPerCall * 1000),
      ]),
      accept(text) {
        output = text;
      },
    });
    return output;
  }
  async function run(
    c: Candidate,
    inputs: State["docs"],
    suite: "Public" | "Held-out",
  ) {
    if (!model) return scripted(name, inputs, c.adapter);
    const { execution, rows } = await execute(
      c.adapter,
      inputs,
      cents,
      suite,
      deadline,
    );
    if (execution.reason !== "Completed" || !rows)
      throw Error(execution.reason);
    return rows;
  }
  function finish() {
    return {
      ...result,
      discovered,
      frozen,
      ms: Math.round((performance.now() - start) * 100) / 100,
    };
  }
  try {
    const plan = model
      ? await ask(
          arm === "baseline"
            ? 'Inspect the brief. Return only JSON {"question":"any clarification","quote":"exact supporting passage","plan":"implementation plan"}. ' +
                JSON.stringify(docs)
            : 'Analyze the files for unresolved requirements before implementation. Return only JSON {"question":"one precise question for the operator","quote":"verbatim evidence from brief.md","plan":"steps to implement and verify the policy"}. ' +
                JSON.stringify(docs),
        )
      : JSON.stringify({
          question: "What threshold counts as large?",
          quote: name === "harbor" ? "large overcharges" : "large differences",
          plan: "Check units, signed boundaries and duplicate IDs.",
        });
    let strategy = "Implement the brief and correct public failures.";
    try {
      const p = readPlan(plan, docs);
      discovered = true;
      if (arm === "harness") strategy = p.plan;
    } catch {
      /* score discovery separately */
    }
    phase = "public";
    let previous: Candidate | undefined, feedback: string | undefined;
    for (let i = 0; i < budget.buildCalls; i++) {
      const c: Candidate = model
        ? candidate(
            await ask(buildPrompt(docs, policy, strategy, previous, feedback)),
            docs,
          )
        : {
            adapter:
              i === 0
                ? "initial"
                : seed === 5
                  ? "boundary-mutant"
                  : "corrected",
            tests: [],
          };
      const rows = await run(c, docs, "Public");
      const { failures } = score(name, docs, rows, "Public");
      const bad = checkTests(c, rows);
      if (failures.length || bad.length) {
        publicFailures.push({
          attempt: i + 1,
          failures,
          modelTests: bad.map((t) => t.id),
        });
        feedback = JSON.stringify({ failures, bad }).slice(0, 6000);
        previous = c;
        continue;
      }
      phase = "held-out";
      frozen = digest(c);
      Object.freeze(c);
      const hidden = files(name, seed);
      const actual = await run(c, hidden, "Held-out");
      const metrics = score(name, hidden, actual, "Held-out");
      deadline.throwIfAborted();
      return {
        ...finish(),
        ...metrics,
        passed: metrics.failures.length === 0,
        actual,
      };
    }
    throw Error("Repair budget exhausted");
  } catch (e) {
    const reason = deadline.aborted
      ? "Trial timeout"
      : e instanceof Error &&
          [
            "Repair budget exhausted",
            "Expected a JSON object from the model.",
            "Expected adapter source and distinct public status tests.",
            `Model reached its ${ollamaOutputLimit}-token limit before completing the response.`,
            "Timed out",
            "Adapter failed",
            "Output limit",
            "Memory limit",
            "Invalid output",
            "Isolation failed",
            "Cleanup failed",
            "Runtime unavailable",
            "Cancelled",
            "TimeoutError",
          ].includes(e.message)
        ? e.message
        : e instanceof Error && e.name === "TimeoutError"
          ? "Provider timeout"
          : "Provider or response failure";
    return {
      ...finish(),
      passed: false,
      phase,
      reason,
      missed: null,
      falseAlarms: null,
      reviews: null,
    };
  }
}
