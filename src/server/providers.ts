import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { isIPv4 } from "node:net";
import {
  catalog,
  roles,
  editable,
  type Connection,
  type Settings,
  type Role,
} from "../shared/catalog.ts";

type Stored = Omit<Connection, "hasKey"> & { secret: string };
class Problem extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Problem(message);
}
// DPAPI binds the ciphertext to the current Windows account. Pass secrets only via stdin.
function vault(input: string, encrypt: boolean): Promise<string> {
  if (!input) return Promise.resolve("");
  const script =
    'Add-Type -AssemblyName System.Security; $ErrorActionPreference="Stop"; $s=[Console]::In.ReadToEnd(); ' +
    (encrypt
      ? '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,"CurrentUser"))'
      : '[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($s),$null,"CurrentUser"))');
  return new Promise((resolve, reject) => {
    const child = execFile(
      "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ["-NonInteractive", "-NoProfile", "-Command", script],
      { timeout: 10000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout.trim())
          reject(
            new Problem(
              "Windows key storage unavailable. Use the same Windows account or reconnect.",
            ),
          );
        else resolve(stdout.trim());
      },
    );
    child.stdin?.on("error", () => {}).end(input);
  });
}
function lanHost(host: string) {
  if (/^[a-z0-9-]+\.local$/.test(host)) return true;
  if (!isIPv4(host)) return false;
  const [a, b] = host.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}
export function endpoint(id: string, url: string, key = "") {
  const provider = catalog.find((x) => x.id === id);
  check(provider, "Unknown provider.");
  if (!editable(id)) return provider.url;
  check(
    typeof url === "string" && URL.canParse(url),
    "Enter a valid API base URL including the version path.",
  );
  const u = new URL(url);
  check(
    !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
            (id === "ollama" &&
              !key &&
              lanHost(u.hostname) &&
              u.port === "11434" &&
              /^\/v1\/?$/.test(u.pathname))))),
    "Use HTTPS or loopback HTTP. Keyless Ollama also accepts a .local host or private IPv4 address on port 11434 at /v1.",
  );
  return u.href.replace(/\/+$/, "");
}
// Ollama can spend minutes on reasoning before producing the first content
// token. Read the stream as it arrives and keep only the final answer.
async function readCompletion(res: Response) {
  check(res.body, "Empty Ollama stream.");
  let content = "",
    pending = "",
    finish = "",
    usage,
    bytes = 0;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      check(bytes <= 16000000, "Ollama stream exceeded its size limit.");
      pending += value;
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          check(finish, "Ollama stream ended without a finish reason.");
          return {
            usage,
            choices: [{ message: { content }, finish_reason: finish }],
          };
        }
        const chunk = JSON.parse(data);
        usage = chunk.usage ?? usage;
        const choice = chunk.choices?.[0];
        finish = choice?.finish_reason ?? finish;
        content += choice?.delta?.content ?? "";
        check(
          content.length <= 32000,
          "Ollama answer exceeded the response size limit.",
        );
      }
    }
    throw new Problem("Ollama stream was interrupted.");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export const ollamaOutputLimit = 16384;
export async function request(
  id: string,
  url: string,
  key: string,
  model?: string,
  task?: {
    prompt: string;
    longCompletion?: boolean;
    onUsage?: (tokens: number | null, cost: number | null) => void;
    signal: AbortSignal;
    accept: (text: string, tokens: number | null, cost: number | null) => void;
  },
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  let path = "/models";
  const streaming = id === "ollama" && task?.longCompletion;
  const limit = streaming
    ? ollamaOutputLimit
    : task
      ? 4096
      : id === "ollama"
        ? 512
        : 128;
  const prompt = task?.prompt ?? "Reply with the single word OK.";
  const messages = [{ role: "user", content: prompt }];
  let body: unknown;
  if (id === "gemini") {
    headers["x-goog-api-key"] = key;
    if (model) {
      path = "/models/" + encodeURIComponent(model) + ":generateContent";
      body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: limit },
      };
    } else path += "?pageSize=1000";
  } else if (id === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
    if (model) {
      path = "/messages";
      body = { model, messages, max_tokens: limit };
    } else path += "?limit=100";
  } else {
    if (key) headers.Authorization = "Bearer " + key;
    if (model) {
      if (id === "openai") {
        path = "/responses";
        body = { model, input: prompt, max_output_tokens: limit, store: false };
      } else {
        path = "/chat/completions";
        body = {
          model,
          messages,
          max_tokens: limit,
          ...(streaming
            ? { stream: true, stream_options: { include_usage: true } }
            : {}),
        };
      }
    }
  }
  async function send(route: string) {
    const res = await fetch(url + route, {
      headers,
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
      redirect: "error",
      signal: task?.signal ?? AbortSignal.timeout(model ? 60000 : 15000),
    });
    check(
      res.ok,
      "Provider returned HTTP " +
        res.status +
        (res.status === 401 || res.status === 403
          ? ". Check your API key and permissions."
          : res.status === 429
            ? ". Check quota or retry later."
            : ". Check your endpoint and model access."),
    );
    if (
      streaming &&
      res.headers.get("content-type")?.includes("text/event-stream")
    )
      return readCompletion(res);
    return res.json();
  }
  if (!model && id === "openrouter") await send("/key");
  const data = await send(path);
  if (model) {
    const output =
      id === "gemini"
        ? data.candidates?.[0]?.content?.parts?.find(
            (p: { text?: string }) => p.text,
          )?.text
        : id === "anthropic"
          ? data.content?.find((p: { type: string }) => p.type === "text")?.text
          : id === "openai"
            ? data.output?.find((p: { type: string }) => p.type === "message")
                ?.content?.[0]?.text
            : data.choices?.[0]?.message?.content;
    const u = data.usage;
    const total =
      u?.total_tokens ??
      data.usageMetadata?.totalTokenCount ??
      u?.input_tokens + u?.output_tokens;
    const tokens = Number.isSafeInteger(total) && total >= 0 ? total : null;
    const cost = Number.isFinite(u?.cost) && u.cost >= 0 ? u.cost : null;
    task?.onUsage?.(tokens, cost);
    check(
      data.choices?.[0]?.finish_reason !== "length",
      "Model reached its " +
        limit +
        "-token limit before completing the response.",
    );
    check(
      typeof output === "string" && output.trim(),
      "No text returned. Choose a text model or check the provider’s token limits.",
    );
    if (task) {
      check(
        output.length <= 32000 && (!key || !output.includes(key)),
        "Invalid provider output.",
      );
      task.accept(output, tokens, cost);
    }
    return [];
  }
  const list = id === "gemini" ? data.models : data.data;
  check(Array.isArray(list), "Expected a model list. Check the API base URL.");
  const names = new Set<string>();
  for (const item of list) {
    const name =
      id === "gemini" ? item.name?.replace(/^models\//, "") : item.id;
    if (
      typeof name === "string" &&
      name.length <= 256 &&
      !name.includes("\n") &&
      (!key || !name.includes(key)) &&
      (id !== "gemini" ||
        item.supportedGenerationMethods?.includes("generateContent"))
    )
      names.add(name);
  }
  check(names.size, "No models found. Install or enable a model first.");
  return [...names].sort();
}
export function registerModels(app: FastifyInstance, db: DatabaseSync) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS models (id INTEGER PRIMARY KEY, config TEXT NOT NULL)",
  );
  const row = db.prepare("SELECT config FROM models WHERE id=1").get();
  let config: {
    revision: number;
    connections: Stored[];
    assignments: Settings["assignments"];
  } = row
    ? JSON.parse(String(row.config))
    : { revision: 0, connections: [], assignments: {} };
  function view(): Settings {
    return {
      ...config,
      connections: config.connections.map(({ secret, ...rest }) => ({
        ...rest,
        hasKey: !!secret,
      })),
    };
  }
  app.addHook("onRequest", async (req, res) => {
    const host = req.headers.host;
    if (
      !host ||
      !["localhost", "127.0.0.1"].some(
        (h) => host === h + ":" + req.socket.localPort,
      ) ||
      (req.headers.origin && req.headers.origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return res.code(403).send();
    res
      .header("Cache-Control", "no-store")
      .header("X-Frame-Options", "DENY")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      );
  });
  app.get("/models", async () => view());
  app.post<{
    Body: {
      id: string;
      action: string;
      key?: string;
      url: string;
      role: Role;
      model: string;
      revision: number;
    };
  }>("/models", async (req, res) => {
    try {
      check(
        req.headers["content-type"]?.startsWith("application/json") && req.body,
        "Expected JSON.",
      );
      const { id, action, key, url, role, model, revision } = req.body;
      const current = () =>
        check(
          revision === config.revision,
          "Settings changed. Reload before editing.",
        );
      current();
      const next = structuredClone(config);
      const saved = next.connections.find((c) => c.id === id);
      if (action === "connect" || action === "remove") {
        next.connections = next.connections.filter((c) => c.id !== id);
        let models: string[] = [];
        if (action === "connect") {
          const base = endpoint(id, url, key);
          check(
            !key || (typeof key === "string" && /^[!-~]{1,4096}$/.test(key)),
            "Invalid key format.",
          );
          const credential =
            key ||
            (saved?.url === base ? await vault(saved.secret, false) : "");
          check(credential || editable(id), "Enter your API key.");
          models = await request(id, base, credential);
          next.connections.push({
            id,
            url: base,
            models,
            secret: await vault(credential, true),
          });
        } else check(saved, "Provider not connected.");
        for (const r of roles) {
          const a = next.assignments[r];
          if (
            a?.provider === id &&
            (!models.includes(a.model) ||
              saved?.url !== next.connections.find((c) => c.id === id)?.url)
          )
            delete next.assignments[r];
        }
      } else {
        check(roles.includes(role), "Unknown role.");
        if (action === "clear") delete next.assignments[role];
        else {
          check(
            saved && saved.models.includes(model),
            "Choose an available model.",
          );
          if (action === "test") {
            await request(
              id,
              saved.url,
              await vault(saved.secret, false),
              model,
            );
            current();
            return view();
          }
          check(action === "assign", "Unknown operation.");
          next.assignments[role] = { provider: id, model };
        }
      }
      current();
      next.revision++;
      db.prepare("INSERT OR REPLACE INTO models VALUES(1,?)").run(
        JSON.stringify(next),
      );
      config = next;
      return view();
    } catch (e) {
      return res.code(400).send({
        error:
          e instanceof Problem
            ? e.message
            : "Could not reach the provider. Check the URL, service and network, then retry.",
      });
    }
  });
  return {
    settings: view,
    async generate(
      revision: number,
      role: Role,
      prompt: string,
      signal: AbortSignal,
      onUsage?: (tokens: number | null, cost: number | null) => void,
    ) {
      const assignment = config.assignments[role];
      const c = config.connections.find((x) => x.id === assignment?.provider);
      if (!assignment || !c || config.revision !== revision)
        throw Error("Model settings changed. Start a new run.");
      const key = await vault(c.secret, false);
      if (config.revision !== revision)
        throw Error("Model settings changed. Start a new run.");
      let result!: { text: string; tokens: number | null; cost: number | null };
      try {
        await request(c.id, c.url, key, assignment.model, {
          prompt,
          signal,
          longCompletion: true,
          onUsage,
          accept(text, tokens, cost) {
            result = { text, tokens, cost };
          },
        });
        return result;
      } catch (e) {
        throw Error(
          e instanceof Problem
            ? e.message
            : "Provider request failed or exceeded its time budget.",
        );
      }
    },
  };
}
