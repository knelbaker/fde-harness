import test from "node:test";
import assert from "node:assert/strict";
import { advance, approve, initialize, readPlan } from "./live.ts";
import { fixture } from "./attempts.ts";
import { readFileSync } from "node:fs";
import { containers } from "./test/docker-double.mjs";
import { done } from "./engine.ts";
const inputs = Object.fromEntries(
  ["brief.md", "invoices.csv", "shipments.csv"].map((x) => [
    x,
    readFileSync("scenarios/northline/" + x, "utf8"),
  ]),
);
const plan = {
  question: "What variance is large?",
  quote: "large differences",
  plan: "Compare cents",
};
const build = (broken) => ({
  adapter: fixture(broken),
  tests: [
    { id: "I-01", status: "match" },
    { id: "I-02", status: "review" },
  ],
});
const make = () => ({
  id: 1,
  inputs,
  step: 2,
  times: [],
  live: initialize({
    assignments: {
      Orchestrator: { model: "planner" },
      Workhorse: { model: "builder" },
    },
    revision: 1,
  }),
});
async function tick(r, broken = false) {
  await advance(
    r,
    async (_, role, prompt) => {
      assert.ok(!prompt.includes("H-1"));
      return {
        text: JSON.stringify(role === "Orchestrator" ? plan : build(broken)),
        tokens: 100,
        cost: null,
      };
    },
    new AbortController().signal,
    () => {},
  );
}
test("approved checkpoint survives restart and only public failures reach repair", async () => {
  let r = make();
  await tick(r);
  assert.equal(approve(r, "stale", 500), false);
  assert.ok(approve(r, r.live.review, 500));
  r = JSON.parse(JSON.stringify(r));
  await tick(r, true);
  await tick(r);
  assert.match(r.live.feedback, /SUM-1/);
  await tick(r);
  await tick(r);
  assert.ok(r.live.frozen);
  await tick(r);
  assert.equal(r.step, done);
  assert.deepEqual(r.scores, [5, 0]);
  assert.equal(r.live.calls.length, 3);
  assert.equal(containers.size, 0);
});
test("reject uncited plans, changed approvals and excess calls", async () => {
  assert.throws(() =>
    readPlan(JSON.stringify({ ...plan, quote: "made up threshold" }), inputs),
  );
  const r = make();
  await tick(r);
  approve(r, r.live.review, 500);
  r.cents++;
  await assert.rejects(tick(r), /Approval/);
  r.cents--;
  for (let i = 0; i < 6; i++) await tick(r, true);
  await assert.rejects(tick(r), /repairs exhausted/);
  assert.equal(r.live.calls.length, 4);
  assert.ok(!r.live.frozen);
  r.live.candidates.pop();
  await assert.rejects(tick(r), /budget exhausted/);
});
