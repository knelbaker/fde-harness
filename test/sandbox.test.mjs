import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute } from "../src/server/sandbox.ts";
import { runAttempt } from "../src/server/attempts.ts";
import { reference } from "../src/server/grader.ts";

const inputs = Object.fromEntries(
  ["invoices.csv", "shipments.csv"].map((file) => [
    file,
    readFileSync("scenarios/northline/" + file, "utf8"),
  ]),
);
const run = { id: 4, cents: 500, inputs };
const launch = (source, signal = new AbortController().signal) =>
  execute(source, inputs, 500, "Public", signal);

test("missing runtime fails closed even for code with a host side effect", async () => {
  const marker = join(tmpdir(), randomUUID());
  const path = process.env.PATH;
  try {
    process.env.PATH = marker;
    const { execution, rows } = await launch(
      'import fs from "node:fs"; fs.writeFileSync(' +
        JSON.stringify(marker) +
        ',"bad");',
    );
    assert.equal(execution.reason, "Runtime unavailable");
    assert.equal(rows, undefined);
    assert.equal(existsSync(marker), false);
  } finally {
    process.env.PATH = path;
  }
});

const live =
  process.argv.includes("--live") || process.env.FDE_LIVE_DOCKER === "1";
test(
  "CLI contract, bounded diagnostics and forced disposal",
  { skip: live },
  async () => {
    const { containers } = await import("./docker-double.mjs");
    for (const [source, reason] of [
      ["overflow", "Output limit"],
      ["invalid", "Invalid output"],
      ["error", "Adapter failed"],
      ["hang", "Timed out"],
    ]) {
      const { execution } = await launch(source);
      assert.equal(execution.reason, reason);
      assert.ok(
        execution.diagnostic.length > 0 && execution.diagnostic.length <= 1024,
      );
      assert.equal(containers.size, 0);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    assert.equal(
      (await launch("hang", controller.signal)).execution.reason,
      "Cancelled",
    );
    assert.equal(containers.size, 0);
  },
);

test(
  "Docker integration: real fixtures, denied access, quotas and cancellation",
  { skip: !live, timeout: 90000 },
  async () => {
    const signal = new AbortController().signal;
    const first = await runAttempt(run, true, signal);
    assert.equal(
      first.attempt?.results.filter((x) => !x.passed).length,
      5,
      JSON.stringify(first.executions),
    );
    const final = await runAttempt(run, false, signal);
    assert.deepEqual(final.attempt?.rows, reference(inputs, 500));
    assert.equal(final.attempt.results.length, 17);
    assert.ok(final.attempt.results.every((x) => x.passed));
    process.env.OPENAI_API_KEY = "test-only";
    const probe = await launch(`
    import fs from "node:fs";
    import net from "node:net";
    import assert from "node:assert/strict";
    assert.equal(process.getuid(),10001);
    assert.equal(process.env.OPENAI_API_KEY,undefined);
    for(const file of ["/var/run/docker.sock","/src/server/grader.ts","/checks","/dashboard.sqlite"])assert(!fs.existsSync(file));
    assert.throws(()=>fs.writeFileSync("/input/invoices.csv","bad"),{code:"EROFS"});
    fs.writeFileSync("/output/result","ok");
    await new Promise((resolve,reject)=>net.connect(80,"192.0.2.1").on("connect",reject).on("error",e=>e.code==="ENETUNREACH"?resolve():reject(e)));
    console.log("[]");
  `);
    assert.equal(
      probe.execution.reason,
      "Completed",
      probe.execution.diagnostic,
    );
    assert.equal((await launch("while(true){}")).execution.reason, "Timed out");
    assert.equal(
      (await launch('console.log("x".repeat(1000000))')).execution.reason,
      "Output limit",
    );
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 1000);
    assert.equal(
      (await launch("while(true){}", controller.signal)).execution.reason,
      "Cancelled",
    );
  },
);
