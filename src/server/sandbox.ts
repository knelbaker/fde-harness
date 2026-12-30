import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run, State } from "../shared/engine.ts";

export const image = "node:24-alpine";
export type Execution = {
  suite: "Public" | "Held-out";
  reason:
    | "Completed"
    | "Runtime unavailable"
    | "Isolation failed"
    | "Timed out"
    | "Output limit"
    | "Cancelled"
    | "Adapter failed"
    | "Invalid output"
    | "Memory limit"
    | "Cleanup failed";
  diagnostic: string;
  duration: number;
};
type Rows = NonNullable<Run["output"]>;
type Reason = Execution["reason"];
const limit = 65536;
function parse(output: string): Rows | undefined {
  try {
    const rows = JSON.parse(output);
    if (
      Array.isArray(rows) &&
      rows.length <= 256 &&
      rows.every(
        (r) =>
          r &&
          typeof r.id === "string" &&
          /^[\w-]{1,64}$/.test(r.id) &&
          Number.isSafeInteger(r.billed) &&
          (r.delta === null || Number.isSafeInteger(r.delta)) &&
          [r.status, r.reason].every(
            (v) => typeof v === "string" && /^[\w-]{1,64}$/.test(v),
          ) &&
          Object.keys(r).length === 5,
      )
    )
      return rows;
  } catch {
    /* Invalid JSON is an execution failure. */
  }
}

// Check effective Linux limits before loading any adapter bytes. Docker can
// accept resource flags with warnings when controllers aren't available.
const bootstrap = `
const fs = require("node:fs");
const read = name => fs.readFileSync("/sys/fs/cgroup/"+name,"utf8").trim();
try {
  const [quota,period] = read("cpu.max").split(" ").map(Number);
  const output = fs.statfsSync("/output");
  if (process.getuid() !== 10001 || !(quota/period <= 0.5) ||
      !(Number(read("memory.max")) <= 134217728) ||
      !(Number(read("pids.max")) <= 32) ||
      Object.keys(require("node:os").networkInterfaces()).some(x=>x!=="lo") ||
      output.type !== 0x01021994 || output.blocks * output.bsize > 1048576)
    throw Error();
  fs.accessSync("/output",fs.constants.W_OK);
  const mounts = fs.readFileSync("/proc/self/mountinfo","utf8").split("\\n").map(x=>x.split(" "));
  for (const path of ["/","/input"])
    if (!mounts.some(m=>m[4]===path && m[5].split(",").includes("ro"))) throw Error();
} catch { process.exit(78); }
import("/input/adapter.mts");
`;

function command(config: string, args: string[], signal?: AbortSignal) {
  return new Promise<{
    code: number | null;
    out: string;
    err: string;
    reason?: Reason;
  }>((resolve) => {
    const host =
      process.platform === "win32"
        ? "npipe:////./pipe/docker_engine"
        : "unix:///var/run/docker.sock";
    const child = spawn(
      "docker",
      ["--config", config, "--host", host, ...args],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
      },
    );
    let out = "",
      err = "",
      bytes = 0,
      reason: Reason | undefined;
    function stop(why: Reason) {
      reason ??= why;
      child.kill("SIGKILL");
    }
    const abort = () => stop("Cancelled");
    const timer = setTimeout(() => stop("Timed out"), 5000);
    signal?.addEventListener("abort", abort);
    if (signal?.aborted) abort();
    function collect(data: Buffer, stderr: boolean) {
      if (reason) return;
      bytes += data.length;
      if (bytes > limit) return stop("Output limit");
      if (stderr) err += data.toString();
      else out += data.toString();
    }
    child.stdout.on("data", (data) => collect(data, false));
    child.stderr.on("data", (data) => collect(data, true));
    child.on("error", () => {
      reason ??= "Runtime unavailable";
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve({ code, out, err, reason });
    });
  });
}

export async function execute(
  source: string,
  docs: State["docs"],
  cents: number,
  suite: Execution["suite"],
  signal: AbortSignal,
): Promise<{ execution: Execution; rows?: Rows }> {
  const start = Date.now();
  const name = "fde-" + randomUUID();
  let dir = "",
    created = false,
    creating = false;
  const execution: Execution = {
    suite,
    reason: "Isolation failed",
    diagnostic: "Could not stage isolated inputs.",
    duration: 0,
  };
  function finish(reason: Reason, diagnostic: string, rows?: Rows) {
    execution.reason = reason;
    execution.diagnostic = diagnostic
      .replace(/[\x00-\x1f\x7f]/g, " ")
      .trim()
      .slice(-1024);
    return { execution, rows };
  }
  try {
    if (signal.aborted) return finish("Cancelled", "Cancelled before launch.");
    dir = await mkdtemp(join(tmpdir(), "fde-"));
    const input = join(dir, "input");
    await mkdir(input, { mode: 0o755 });
    for (const [file, data] of Object.entries({
      "adapter.mts": source,
      "invoices.csv": docs["invoices.csv"],
      "shipments.csv": docs["shipments.csv"],
      "cents.txt": String(cents),
    }))
      await writeFile(join(input, file), data, { mode: 0o444 });
    if (input.includes(","))
      return finish("Isolation failed", "Unsupported temporary directory.");
    creating = true;
    const setup = await command(dir, [
      "create",
      "--name",
      name,
      "--pull=never",
      "--user=10001:10001",
      "--network=none",
      "--cgroupns=private",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--cpus=0.5",
      "--memory=128m",
      "--memory-swap=128m",
      "--pids-limit=32",
      "--ulimit=nofile=128:128",
      "--log-driver=none",
      "--ipc=none",
      "--mount",
      "type=bind,src=" + input + ",dst=/input,readonly",
      "--tmpfs",
      "/output:rw,noexec,nosuid,nodev,size=1m,mode=1777",
      "--workdir=/output",
      "--entrypoint=/usr/local/bin/node",
      image,
      "-e",
      bootstrap,
    ]);
    created = setup.code === 0;
    creating = !!setup.reason && setup.reason !== "Runtime unavailable";
    if (!created || setup.reason)
      return finish(
        setup.reason ?? "Isolation failed",
        setup.err || "Start local Docker and pull " + image + ".",
      );
    if (signal.aborted)
      return finish("Cancelled", "Cancelled before execution.");
    const result = await command(dir, ["start", "-a", name], signal);
    if (result.reason)
      return finish(
        result.reason,
        result.err || result.reason + " during execution.",
      );
    const state = await command(
      dir,
      [
        "inspect",
        "--format",
        "{{.State.OOMKilled}} {{.State.ExitCode}} {{.State.Status}}",
        name,
      ],
      signal,
    );
    if (state.reason || state.code !== 0)
      return finish(
        state.reason ?? "Isolation failed",
        "Could not verify container exit.",
      );
    if (state.out.startsWith("true "))
      return finish("Memory limit", "Container exceeded 128 MiB.");
    if (state.out.trim() === "false 78 exited")
      return finish(
        "Isolation failed",
        "Linux cgroup v2 or mount checks failed.",
      );
    if (result.code !== 0 || state.out.trim() !== "false 0 exited")
      return finish("Adapter failed", result.err || "Exit " + result.code);
    const rows = parse(result.out);
    return rows
      ? finish("Completed", "", rows)
      : finish(
          "Invalid output",
          result.err || "Expected a JSON array of invoice rows.",
        );
  } catch {
    return finish(
      "Isolation failed",
      "Could not prepare or run the container.",
    );
  } finally {
    if (created || creating) {
      const cleanup = await command(dir, ["rm", "-f", name]).catch(
        () => undefined,
      );
      if (!cleanup || cleanup.code !== 0 || cleanup.reason)
        finish(
          "Cleanup failed",
          execution.reason + " · Check Docker container " + name,
        );
    }
    if (dir)
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() =>
        finish("Cleanup failed", "Could not remove staged inputs."),
      );
    execution.duration = Date.now() - start;
  }
}
