import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { files, score, trial, scenarios } from "../src/server/benchmark.ts";
import { report } from "../src/shared/engine.ts";

test("replay all published trials and regrade raw evidence independently of timing", async () => {
  const records = readFileSync("evidence/scripted.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(records.length, 20);
  for (const name of scenarios)
    for (const arm of ["baseline", "harness"])
      for (let seed = 1; seed <= 5; seed++) {
        const row = records.find(
          (x) => x.name === name && x.arm === arm && x.seed === seed,
        );
        const result = await trial(name, seed, arm);
        assert.deepEqual({ ...result, ms: row.ms }, row);
        const metrics = score(name, files(name, seed), row.actual, "Held-out");
        assert.deepEqual(metrics.failures, row.failures);
        assert.equal(row.passed, seed !== 5);
        assert.equal(row.missed, seed === 5 ? 1 : 0);
        assert.ok(row.discovered && row.frozen);
      }
});
test("Harbor accepts discounts, rejects duplicates and detects missing reviews", () => {
  const docs = files("harbor");
  const rows = report(docs, 200);
  assert.equal(score("harbor", docs, rows, "Public").falseAlarms, 1);
  const missing = score("harbor", docs, rows.slice(0, 3), "Public");
  assert.equal(missing.missed, 1);
  const duplicate = score("harbor", docs, [...rows, rows[0]], "Public");
  assert.ok(duplicate.failures.some((x) => x.id === "SUM-2"));
});
test("unavailable model counts as failure with unknown metrics", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("timeout", "TimeoutError");
  });
  const result = await trial("northline", 1, "baseline", "offline");
  assert.equal(result.passed, false);
  assert.equal(result.reason, "Provider timeout");
  assert.equal(result.missed, null);
  assert.equal(result.usage[0].tokens, null);
});
