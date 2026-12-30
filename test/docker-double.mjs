// Test-only Docker CLI double. Never evaluate the staged adapter.
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { report } from "../src/shared/engine.ts";

const spawn = childProcess.spawn;
export const containers = new Map();
childProcess.spawn = function (file, args, options) {
  if (file !== "docker") return spawn(file, args, options);
  assert.equal(options.env.OPENAI_API_KEY, undefined);
  const [, dir, , , cmd, ...flags] = args;
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  let done = false;
  function close(code) {
    if (done) return;
    done = true;
    child.emit("close", code);
  }
  child.kill = () => queueMicrotask(() => close(null));
  queueMicrotask(() => {
    if (cmd === "create") {
      const name = flags[1];
      for (const flag of [
        "--network=none",
        "--user=10001:10001",
        "--read-only",
        "--memory=128m",
        "--cpus=0.5",
        "--pids-limit=32",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--pull=never",
      ])
        assert.ok(flags.includes(flag), flag);
      const path = join(dir, "input");
      assert.deepEqual(
        flags.filter((x) => x.startsWith("type=")),
        ["type=bind,src=" + path + ",dst=/input,readonly"],
      );
      assert.deepEqual(readdirSync(path).sort(), [
        "adapter.mts",
        "cents.txt",
        "invoices.csv",
        "shipments.csv",
      ]);
      const read = (file) => readFileSync(join(path, file), "utf8");
      const source = read("adapter.mts");
      containers.set(name, { source, read });
    } else {
      const name = flags.at(-1);
      const { source, read } = containers.get(name);
      if (cmd === "start") {
        if (source === "hang") return;
        if (source === "overflow") child.stdout.write("x".repeat(65537));
        else if (source === "invalid") child.stdout.write("[{}]");
        else if (source === "error") {
          child.stderr.write("e".repeat(8192));
          return close(1);
        } else {
          const docs = Object.fromEntries(
            ["invoices.csv", "shipments.csv"].map((x) => [x, read(x)]),
          );
          child.stdout.write(
            JSON.stringify(
              report(
                docs,
                Number(read("cents.txt")),
                source.includes("const initial = true"),
              ),
            ),
          );
        }
      } else if (cmd === "inspect") child.stdout.write("false 0 exited");
      else if (cmd === "rm") {
        assert.equal(flags[0], "-f");
        containers.delete(name);
      } else assert.fail(cmd);
    }
    close(0);
  });
  return child;
};
syncBuiltinESMExports();
