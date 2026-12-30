import test from "node:test";
import assert from "node:assert/strict";
import { advance, approve, initialize, readPlan } from "../src/server/live.ts";
import { fixture } from "../src/server/attempts.ts";
import { readFileSync } from "node:fs";
import { containers } from "./docker-double.mjs";
import { done } from "../src/shared/engine.ts";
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

import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test(
  "interrupt a workhorse call, resume via API and reproduce the exported report",
  { timeout: 60000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "fde-live-"));
    const docker =
      process.env.FDE_LIVE_DOCKER === "1"
        ? []
        : ["--import", "./test/docker-double.mjs"];
    let server,
      url,
      requests = [];
    const provider = createServer(async (req, res) => {
      if (req.url === "/models")
        return res.end(
          JSON.stringify({ data: [{ id: "planner" }, { id: "worker" }] }),
        );
      let body = "";
      for await (const chunk of req) body += chunk;
      const { model } = JSON.parse(body);
      requests.push(model);
      if (requests.length === 2) return;
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(
                  model === "planner" ? plan : build(false),
                ),
              },
            },
          ],
          usage: { total_tokens: 80 },
        }),
      );
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    async function start() {
      server = spawn(process.execPath, [...docker, "src/server/server.ts"], {
        env: { ...process.env, PORT: "0", HARNESS_DB: join(dir, "db.sqlite") },
        stdio: ["ignore", "pipe", "inherit"],
      });
      url = String((await once(server.stdout, "data"))[0]).trim();
    }
    async function stop() {
      if (server?.kill()) await once(server, "exit");
    }
    t.after(async () => {
      await stop();
      provider.closeAllConnections();
      provider.close();
      rmSync(dir, { recursive: true, force: true });
    });
    await start();
    async function post(path, body) {
      const res = await fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.ok(res.ok, await res.text());
    }
    async function waitFor(predicate) {
      for (let i = 0; i < 200; i++) {
        const reader = (await fetch(url + "/events")).body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let s = "";
        while (!s.includes("\n\n")) s += (await reader.read()).value;
        await reader.cancel();
        const run = JSON.parse(s.split("\n\n")[0].slice(6)).runs[0];
        assert.ok(!run.failed, run.live?.error);
        if (predicate(run)) return run;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.fail("checkpoint timeout");
    }
    const custom = { id: "custom" };
    await post("/models", {
      ...custom,
      action: "connect",
      revision: 0,
      url: "http://127.0.0.1:" + provider.address().port,
    });
    await post("/models", {
      ...custom,
      action: "assign",
      revision: 1,
      role: "Orchestrator",
      model: "planner",
    });
    await post("/models", {
      ...custom,
      action: "assign",
      revision: 2,
      role: "Workhorse",
      model: "worker",
    });
    await post("/action", { id: 3, step: 6, action: "cancel" });
    await post("/action", { id: 3, step: 6, action: "live" });
    const pending = await waitFor((r) => r.step === 6);
    await post("/action", {
      id: 4,
      step: 6,
      action: "approve",
      review: pending.live.review,
      cents: 500,
    });
    await waitFor(() => requests.length === 2);
    await stop();
    await start();
    const paused = await waitFor((r) => r.live.paused);
    assert.equal(paused.cents, 500);
    assert.deepEqual(requests, ["planner", "worker"]);
    await post("/action", { id: 4, step: 7, action: "resume" });
    const r = await waitFor((x) => x.step === done);
    assert.equal(r.live.approval, paused.live.approval);
    assert.equal(r.live.calls.at(-1).tokens, 80);
    assert.deepEqual(requests, ["planner", "worker", "worker"]);
    const file = join(dir, "bundle.json");
    writeFileSync(
      file,
      JSON.stringify({
        inputs: r.inputs,
        cents: r.cents,
        rows: r.output,
        build: r.live.candidates.at(-1),
        frozen: r.live.frozen,
      }),
    );
    assert.match(
      String(execFileSync(process.execPath, [...docker, "src/cli/verify.ts", file])),
      /reproduced/,
    );
  },
);
