import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test(
  "local provider, Windows key protection, role persistence and revocation",
  { timeout: 35000, skip: process.platform !== "win32" },
  async (t) => {
    const key = "mock-only-" + Date.now();
    let probe = "",
      header = "";
    const mock = createServer(async (req, res) => {
      header = req.headers.authorization;
      if (req.url === "/v1/models")
        return res.end(
          JSON.stringify({ data: [{ id: "planner" }, { id: "builder" }] }),
        );
      if (req.url === "/v1/chat/completions") {
        let buffer = "";
        for await (const chunk of req) buffer += chunk;
        probe = JSON.parse(buffer);
        return res.end(
          JSON.stringify({ choices: [{ message: { content: "OK" } }] }),
        );
      }
      res.writeHead(401);
      res.end();
    });
    mock.listen(0, "127.0.0.1");
    await once(mock, "listening");
    const url = "http://127.0.0.1:" + mock.address().port + "/v1";
    const dir = mkdtempSync(join(tmpdir(), "fde-model-test-"));
    const db = join(dir, "settings.sqlite");
    let server,
      api,
      revision = 0;
    async function start() {
      server = spawn(process.execPath, ["src/server/server.ts"], {
        env: { ...process.env, PORT: "0", HARNESS_DB: db },
        stdio: ["ignore", "pipe", "inherit"],
      });
      api = String((await once(server.stdout, "data"))[0]).trim() + "/models";
    }
    async function stop() {
      if (server.kill()) await once(server, "exit");
    }
    t.after(async () => {
      mock.close();
      await stop();
      unlinkSync(db);
      rmdirSync(dir);
    });
    async function post(action, fields = {}, status = 200) {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id: "custom", revision, ...fields }),
      });
      const body = await res.json();
      assert.equal(res.status, status, body.error);
      assert.ok(!JSON.stringify(body).includes(key));
      if (status === 200) revision = body.revision;
      return body;
    }
    await start();
    assert.equal(
      (await fetch(api, { headers: { origin: "https://untrusted.example" } }))
        .status,
      403,
    );
    await post("connect", { url: "http://untrusted.example/v1", key }, 400);
    await post("connect", { url, key });
    assert.equal(header, "Bearer " + key);
    assert.ok(!readFileSync(db).includes(Buffer.from(key)));
    const planner = { role: "Orchestrator", model: "planner" };
    await post("assign", planner);
    await post("assign", { role: "Workhorse", model: "builder" });
    await post("assign", { ...planner, model: "invalid" }, 400);
    await stop();
    await start();
    const saved = await (await fetch(api)).json();
    assert.equal(saved.assignments.Orchestrator.model, "planner");
    assert.equal(saved.assignments.Workhorse.model, "builder");
    assert.equal(saved.connections[0].secret, undefined);
    await post("test", planner);
    assert.equal(header, "Bearer " + key);
    assert.equal(probe.model, "planner");
    assert.equal(probe.messages.length, 1);
    await post("connect", { url: url + "/changed" }, 400);
    assert.equal(header, undefined);
    const removed = await post("remove");
    assert.deepEqual(removed.assignments, {});
    assert.deepEqual(removed.connections, []);
  },
);

import { endpoint, request } from "../src/server/providers.ts";
test("LAN HTTP is limited to keyless Ollama on .local or private IPv4 hosts", () => {
  const base = "http://inference.local:11434/v1";
  assert.equal(endpoint("ollama", base + "/"), base);
  assert.throws(() => endpoint("ollama", base, "secret"));
  assert.throws(() => endpoint("custom", base));
  for (const host of [
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.2",
  ]) {
    const url = "http://" + host + ":11434/v1";
    assert.equal(endpoint("ollama", url), url);
    assert.throws(() => endpoint("ollama", url, "secret"));
    assert.throws(() => endpoint("custom", url));
  }
  for (const host of [
    "172.15.0.1",
    "172.32.0.1",
    "192.169.0.1",
    "169.254.169.254",
    "10.0.0.1.example",
    "192.0.2.1",
  ]) {
    assert.throws(() => endpoint("ollama", "http://" + host + ":11434/v1"));
  }
  for (const bad of [
    base + "?key=x",
    base + "/extra",
    base.replace("11434", "8000"),
    base.replace(".local", ".example"),
  ])
    assert.throws(() => endpoint("ollama", bad));
});

test("live Ollama consumes split stream frames, keeps usage and rejects partial builds", async (t) => {
  let finish = "stop",
    interrupt = false;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.stream, true);
    assert.equal(body.stream_options.include_usage, true);
    assert.equal(body.max_tokens, 16384);
    const frames = [
      { choices: [{ delta: { reasoning: "internal" } }] },
      { choices: [{ delta: { content: "first " } }] },
      { choices: [{ delta: { content: "¢" }, finish_reason: finish }] },
      { choices: [], usage: { total_tokens: 6123 } },
    ];
    const bytes = new TextEncoder().encode(
      frames.map((x) => "data: " + JSON.stringify(x) + "\r\n\r\n").join("") +
        (interrupt ? "" : "data: [DONE]\n\n"),
    );
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
    });
  });
  let answer, usage;
  const call = () =>
    request("ollama", "http://localhost:11434/v1", "", "local", {
      signal: new AbortController().signal,
      prompt: "Test",
      longCompletion: true,
      onUsage(tokens) {
        usage = tokens;
      },
      accept(text) {
        answer = text;
      },
    });
  await call();
  assert.equal(answer, "first ¢");
  assert.equal(usage, 6123);
  answer = usage = undefined;
  finish = "length";
  await assert.rejects(call(), /token limit/);
  assert.equal(usage, 6123);
  assert.equal(answer, undefined);
  interrupt = true;
  await assert.rejects(call(), /interrupted/);
  assert.equal(answer, undefined);
});
