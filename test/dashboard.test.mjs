import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { report, done, waiting } from "../src/shared/engine.ts";
import { capture, grade, heldOut, reference } from "../src/server/grader.ts";

test("public reference matches the fixture and exposes both initial defects", () => {
  const docs = Object.fromEntries(
    ["invoices.csv", "shipments.csv"].map((name) => [
      name,
      readFileSync("scenarios/northline/" + name, "utf8"),
    ]),
  );
  const run = { id: 1, cents: 500, step: 10, times: [] };
  assert.deepEqual(reference(docs, 500), report(docs, 500));
  capture(run, docs);
  const [first] = run.evaluations;
  assert.deepEqual(
    first.results.filter((x) => !x.passed).map((x) => x.id),
    ["I-01", "I-02", "SUM-1", "SUM-2", "SUM-3"],
  );
  assert.ok(first.results.every((t) => t.suite === "Public"));
  run.step = 12;
  capture(run, docs);
  assert.equal(run.evaluations[0], first);
  assert.equal(run.evaluations[1].results.length, 17);
  assert.deepEqual(run.scores, [5, 0]);
  const broken = reference(docs, 500);
  broken[0].delta = -500;
  assert.deepEqual(
    grade(docs, 500, broken, "Public")
      .filter((x) => !x.passed)
      .map((x) => x.id),
    ["I-01"],
  );
  assert.ok(
    grade(docs, 500, broken.slice(1), "Public").some(
      (x) => x.id === "I-01" && !x.passed,
    ),
  );
  run.evaluations[1].results[0].passed = false;
  capture(run, docs);
  assert.equal(run.failed, true);
});
test("held-out data covers signed boundaries, duplicates and missing shipments across seeds", () => {
  for (const cents of [0, 1, 499, 500, 501, 99999999]) {
    const docs = heldOut(9, cents);
    assert.deepEqual(docs, heldOut(9, cents));
    assert.notDeepEqual(docs, heldOut(10, cents));
    const expected = reference(docs, cents);
    assert.deepEqual(
      expected.map((x) => x.status),
      ["match", "match", "review", "review", "match", "review"],
    );
    assert.ok(
      grade(docs, cents, report(docs, cents).reverse(), "Held-out").every(
        (t) => t.passed,
      ),
    );
    assert.ok(
      grade(docs, cents, report(docs, cents, true), "Held-out").some(
        (t) => !t.passed,
      ),
    );
  }
});

test("threshold, duplicate, missing shipment and signed variance", () => {
  const docs = Object.fromEntries(
    ["invoices.csv", "shipments.csv"].map((x) => [
      x,
      readFileSync("scenarios/northline/" + x, "utf8"),
    ]),
  );
  const rows = report(docs, 500);
  assert.equal(
    rows.reduce((sum, row) => sum + row.billed, 0),
    41950,
  );
  assert.equal(
    rows.map((x) => [x.id, x.status, x.reason, x.delta].join(",")).join("\n"),
    readFileSync("checks/northline/public/expected.csv", "utf8")
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .join("\n"),
  );
  assert.equal(
    report(docs, 501).filter((x) => x.status === "review").length,
    1,
  );
});
test(
  "approval, streamed repair, restart, cancellation and replay",
  { timeout: 35000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "fde-"));
    const db = join(dir, "test.sqlite");
    let child, url, reader;
    async function launch() {
      child = spawn(
        process.execPath,
        ["--import", "./test/docker-double.mjs", "src/server/server.ts"],
        {
          env: { ...process.env, PORT: "0", HARNESS_DB: db },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      url = String((await once(child.stdout, "data"))[0]).trim();
      reader = (await fetch(url + "/events")).body
        .pipeThrough(new TextDecoderStream())
        .getReader();
    }
    async function stop() {
      await reader?.cancel();
      if (child?.kill()) await once(child, "exit");
    }
    t.after(async () => {
      await stop();
      unlinkSync(db);
      rmdirSync(dir);
    });
    async function next() {
      const { value } = await reader.read();
      return JSON.parse(value.trim().split("\n\n").at(-1).slice(6)).runs[0];
    }
    const send = async (r, action, cents) =>
      (
        await fetch(url + "/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...r, action, cents }),
        })
      ).status;
    await launch();
    let r = await next();
    assert.equal(r.step, waiting);
    const endpoint = () => url + "/runs/" + r.id + "/evaluations";
    const repeat = () =>
      fetch(endpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initial: false }),
      });
    assert.equal((await repeat()).status, 409);
    assert.equal(await send(r, "approve", -1), 400);
    assert.equal(await send(r, "approve", 501), 200);
    assert.equal(await send(r, "approve", 100), 409);
    await stop();
    await launch();
    r = await next();
    assert.equal(r.cents, 501);
    const observed = [];
    while (r.step !== done) {
      r = await next();
      observed.push(r.step);
    }
    assert.ok(observed.includes(10) && observed.includes(11));
    const records = await (await fetch(endpoint())).json();
    assert.equal(records.length, 2);
    assert.deepEqual(
      r.executions.map((x) => x.reason),
      ["Completed", "Completed", "Completed"],
    );
    assert.ok(records[0].results.some((x) => !x.passed));
    assert.ok(records[1].results.every((x) => x.passed));
    assert.deepEqual(
      (await (await repeat()).json()).results,
      records[1].results,
    );
    await stop();
    await launch();
    r = await next();
    assert.deepEqual(
      await (await fetch(url + "/runs/" + r.id + "/evaluations")).json(),
      records,
    );
    assert.equal(await send(r, "new"), 200);
    r = await next();
    assert.equal(r.step, 0);
    assert.equal(await send(r, "cancel"), 200);
    r = await next();
    assert.ok(r.cancelled);
    assert.equal(await send(r, "new"), 200);
    do {
      r = await next();
    } while (r.step < waiting);
    assert.equal(r.step, waiting);
  },
);

test(
  "dashboard persists isolation failure and blocks grading and handoff",
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "fde-"));
    const db = join(dir, "test.sqlite");
    const child = spawn(process.execPath, ["src/server/server.ts"], {
      env: { ...process.env, PORT: "0", HARNESS_DB: db, PATH: dir },
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(async () => {
      if (child.kill()) await once(child, "exit");
      unlinkSync(db);
      rmdirSync(dir);
    });
    const url = String((await once(child.stdout, "data"))[0]).trim();
    const snapshot = async () => {
      const reader = (await fetch(url + "/events")).body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      const { value } = await reader.read();
      await reader.cancel();
      return JSON.parse(value.trim().split("\n\n").at(-1).slice(6)).runs[0];
    };
    const run = await snapshot();
    const post = (path, body) =>
      fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    assert.equal(
      (await post("/action", { ...run, action: "approve", cents: 500 })).status,
      200,
    );
    const repeat = await post("/runs/2/evaluations", { initial: false });
    assert.equal(repeat.status, 503);
    assert.equal((await repeat.json()).reason, "Runtime unavailable");
    let result;
    do {
      await new Promise((resolve) => setTimeout(resolve, 300));
      result = await snapshot();
    } while (!result.failed && result.step < done);
    assert.equal(result.failed, true);
    assert.equal(result.executions[0].reason, "Runtime unavailable");
    assert.equal(result.scores, undefined);
    assert.equal(result.output, undefined);
    assert.deepEqual(
      await (await fetch(url + "/runs/" + run.id + "/evaluations")).json(),
      [],
    );
    const { DatabaseSync } = await import("node:sqlite");
    const saved = new DatabaseSync(db, { readOnly: true });
    try {
      assert.deepEqual(
        JSON.parse(
          saved.prepare("SELECT data FROM runs WHERE id=?").get(run.id).data,
        ).executions,
        result.executions,
      );
    } finally {
      saved.close();
    }
  },
);
