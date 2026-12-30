import Fastify from "fastify";
import { capture } from "./grader.ts";
import { runAttempt } from "./attempts.ts";
import { registerModels } from "./providers.ts";
import { setDefaultCACertificates, getCACertificates } from "node:tls";
setDefaultCACertificates([
  ...getCACertificates("default"),
  ...getCACertificates("system"),
]);
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { steps, waiting, done, status, type Run } from "./engine.ts";

const app = Fastify();
const db = new DatabaseSync(process.env.HARNESS_DB || "dashboard.sqlite");
registerModels(app, db);
db.exec(
  "CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY,data TEXT NOT NULL)",
);
const docs = Object.fromEntries(
  ["brief.md", "invoices.csv", "shipments.csv"].map((name) => [
    name,
    readFileSync("scenarios/northline/" + name, "utf8"),
  ]),
);
const runs: Run[] = db
  .prepare("SELECT data FROM runs ORDER BY id DESC")
  .all()
  .map((row) => JSON.parse(String(row.data)));
const clients = new Set<ServerResponse>();
function snapshot() {
  return (
    "data: " +
    JSON.stringify({
      docs,
      runs: runs.map(({ evaluations, ...r }) => ({
        ...r,
        output: evaluations?.[1]?.rows,
      })),
    }) +
    "\n\n"
  );
}
function persist(run: Run, reconstructed = false) {
  run.inputs ??= docs;
  if (reconstructed) capture(run, run.inputs, true);
  db.prepare("INSERT OR REPLACE INTO runs VALUES (?,?)").run(
    run.id,
    JSON.stringify(run),
  );
  for (const client of clients) client.write(snapshot());
}
for (const run of runs) if (!run.inputs) persist(run, true);
function create(step = 0, start = Date.now(), cents = 500) {
  const run = {
    id: (runs[0]?.id ?? 0) + 1,
    cents,
    step,
    times: steps.slice(0, step + 1).map((_, i) => start + i * 2400),
  };
  runs.unshift(run);
  persist(run, step >= 10);
}
if (!runs.length) {
  const now = Date.now();
  create(done, now - 86400000, 300);
  create(done, now - 3600000, 1000);
  create(waiting, now - 15000);
}
let active: AbortController | undefined;
let replay: AbortController | undefined;
setInterval(async () => {
  const run = runs[0];
  if (
    !active &&
    status(run) === "Running" &&
    Date.now() - run.times.at(-1)! >= 1300
  ) {
    if (run.step === 9 || run.step === 11) {
      active = new AbortController();
      const { attempt, executions } = await runAttempt(
        run,
        run.step === 9,
        active.signal,
      );
      active = undefined;
      (run.executions ??= []).push(...executions);
      if (run.cancelled || !attempt) {
        run.failed = !run.cancelled;
        persist(run);
        return;
      }
      (run.evaluations ??= []).push(attempt);
      const failed = attempt.results.filter((x) => !x.passed).length;
      (run.scores ??= []).push(failed);
      run.failed = !attempt.initial && failed > 0;
    }
    run.step++;
    run.times.push(Date.now());
    persist(run);
  }
}, 250);
app.get<{ Params: { id: string } }>("/runs/:id/evaluations", (req, res) => {
  const r = runs.find((x) => x.id === Number(req.params.id));
  if (!r) return res.code(404).send();
  return r.evaluations ?? [];
});
app.post<{ Params: { id: string }; Body: { initial: boolean } }>(
  "/runs/:id/evaluations",
  async (req, res) => {
    const r = runs.find((x) => x.id === Number(req.params.id));
    if (!r || !r.evaluations?.some((a) => a.initial === req.body?.initial))
      return res.code(409).send();
    if (replay) return res.code(409).send();
    const controller = (replay = new AbortController());
    res.raw.once("close", () => controller.abort());
    try {
      const { attempt, executions } = await runAttempt(
        r,
        req.body.initial,
        controller.signal,
      );
      return attempt ?? res.code(503).send(executions.at(-1));
    } finally {
      replay = undefined;
    }
  },
);
app.get("/events", (_req, res) => {
  res.hijack();
  res.raw.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
  });
  clients.add(res.raw);
  res.raw.write(snapshot());
  res.raw.on("close", () => clients.delete(res.raw));
});
app.post<{ Body: { id: number; step: number; action: string; cents: number } }>(
  "/action",
  (req, res) => {
    if (
      !req.headers["content-type"]?.startsWith("application/json") ||
      !req.body
    )
      return res.code(400).send();
    const { id, step, action, cents } = req.body;
    const r = runs[0];
    if (r.id !== id || r.step !== step) return res.code(409).send();
    if (
      action === "new" &&
      ["Completed", "Cancelled", "Failed"].includes(status(r))
    )
      create();
    else if (
      action === "cancel" &&
      !r.failed &&
      !r.cancelled &&
      r.step < done
    ) {
      r.cancelled = Date.now();
      active?.abort();
      persist(r);
    } else if (
      action === "approve" &&
      !r.cancelled &&
      r.step === waiting &&
      Number.isSafeInteger(cents) &&
      cents >= 0 &&
      cents <= 99999999
    ) {
      r.cents = cents;
      r.step++;
      r.times.push(Date.now());
      persist(r);
    } else return res.code(400).send();
    return { id: runs[0].id };
  },
);
app.get("/", (_, reply) =>
  reply.type("text/html").send(readFileSync("dist/index.html")),
);
app.get<{ Params: { name: string } }>("/assets/:name", ({ params }, reply) => {
  const match = /^[\w.-]+\.(css|js|woff2?)$/.exec(params.name);
  if (!match) return reply.code(404).send();
  const type =
    match[1] === "css"
      ? "text/css"
      : match[1] === "js"
        ? "application/javascript"
        : "font/" + match[1];
  return reply.type(type).send(readFileSync("dist/assets/" + params.name));
});
console.log(
  await app.listen({
    port: Number(process.env.PORT || 4174),
    host: "127.0.0.1",
  }),
);
