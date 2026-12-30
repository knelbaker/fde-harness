import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  files,
  score,
  trial,
  scenarios,
  regrade,
  budget,
} from "../src/server/benchmark.ts";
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

test("both arms stream with the published limit and account for truncated calls", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    requests.push(JSON.parse(init.body));
    return new Response(
      'data: {"choices":[{"finish_reason":"length"}],"usage":{"total_tokens":16500}}\n\ndata: [DONE]\n\n',
      { headers: { "content-type": "text/event-stream" } },
    );
  });
  for (const arm of ["baseline", "harness"]) {
    const result = await trial("northline", 1, arm, "offline");
    assert.equal(result.passed, false);
    assert.match(result.reason, /16384-token limit/);
    assert.deepEqual(result.usage, [{ tokens: 16500, cost: null }]);
  }
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.stream, true);
    assert.equal(request.stream_options.include_usage, true);
    assert.equal(request.max_tokens, budget.outputTokensPerCall);
  }
});

test("regrade all published Muse Glimmer outputs without a provider", () => {
  const records = regrade(readFileSync("evidence/muse.jsonl", "utf8"));
  for (const row of records) {
    assert.equal(
      row.model,
      "hf.co/unsloth/Muse-Glimmer-1.5-30B-GGUF:UD-Q4_K_XL",
    );
    assert.ok(row.passed && row.discovered);
    assert.equal(row.usage.length, 2);
    assert.equal(row.reviews, row.name === "northline" ? 3 : 2);
    assert.deepEqual(row.publicFailures, []);
  }
});

test("offline scoring rejects missing pairs, mixed models and inconsistent results", () => {
  const text = readFileSync("evidence/scripted.jsonl", "utf8");
  const records = regrade(text);
  const encode = () => records.map((row) => JSON.stringify(row)).join("\n");
  const first = records[0];
  records[0] = records[1];
  assert.throws(() => regrade(encode()), /Missing trial/);
  records[0] = { ...first, model: "other" };
  assert.throws(() => regrade(encode()));
  records[0] = { ...first, missed: 99 };
  assert.throws(() => regrade(encode()));
  records[0] = first;
  first.actual[0].billed++;
  assert.throws(() => regrade(encode()));
});
