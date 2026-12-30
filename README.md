# FDE Harness

A local simulation of an engineer reviewing and shipping a freight invoice integration. Requires Node.js 24 and npm. For fresh evaluations, start a local Docker Engine with Linux containers and cgroup v2 (Docker Desktop on Windows).

```sh
npm ci
docker pull node:24-alpine
npm run dev
```

Open the loopback URL printed in the terminal. The dev command builds once and starts the server. After editing the frontend, run `npm run build` and refresh. Run `npm test` for the fixture and isolated server tests.

## Try the workflow

Open the customer brief with **View source**, return to Overview and choose **Review plan**. Approve $5.00 to see the duplicate check fail and the simulated repair complete. Open Handoff to download five unique rows, three flagged for review. Start a new run at $5.01 and compare it with the previous run. Only the unknown shipment should need review.

Ctrl+K searches pages, files and runs. One run can be active at a time. The SQLite file stores step timestamps and approved thresholds. Unsubmitted edits are temporary. Set PORT or HARNESS_DB to override the defaults.

The source documents are synthetic. Build activity and repair are scripted. The harness runs a bundled TypeScript adapter in Docker and uses its graded output for the CSV. Assigning models does not generate new adapters.

## Execution sandbox

Each public or held-out suite starts a fresh container from the locally cached image. The runner connects only to the local Docker socket or Windows named pipe and uses a temporary Docker configuration. It mounts only the adapter, the two CSVs and `cents.txt` at `/input` read-only. The grader, expected results, provider credentials and Docker socket stay outside. The adapter runs as UID 10001 with networking disabled, a read-only root, dropped capabilities and a 1 MiB writable tmpfs at `/output`.

Write one JSON array to stdout with up to 256 rows containing `id`, `status`, `reason`, integer `billed` and integer or null `delta`. Each execution gets 0.5 CPU, 128 MiB RAM, 32 processes, 5 seconds attached execution time and 64 KiB combined stdout and stderr. Setup, inspection and removal have separate 5-second deadlines. The runner forcibly removes the container and deletes staged files. Overview shows the termination reason, elapsed time and up to 1,024 diagnostic characters. If cleanup fails, check Docker for the reported container.

Missing Docker, a missing image or failed isolation checks block execution and handoff. There is no host execution fallback. Start Docker, pull the image and start a new run. Historical results remain available offline.

`npm test` uses a Docker CLI double for lifecycle tests and a missing runtime for fail-closed server tests. Run `npm run test:sandbox` against real Docker to verify the two fixture builds, denied network access and input writes, writable scratch space, excessive output, timeout and cancellation.

## Inspect evaluations

Select **Evaluations**, then choose a completed run in the sidebar. Switch between **Initial build** and **After repair**. Click a test or a segment in the score bar to see its policy, expected values, observed values and source inputs. Filter by outcome or suite. **Re-run tests** computes a temporary result against the saved inputs with the current evaluator. **Restore snapshot** returns to the saved evidence.

The initial adapter intentionally counts duplicate IDs and rejects the exact tolerance. At $5.00 it fails five of eight public checks. The corrected adapter faces the same eight checks plus nine held-out checks generated from the run ID and approved tolerance. Each suite checks individual invoices, row count, total billed and review count. A final mismatch blocks handoff. Every check has equal weight. A single defect can affect several checks.

New runs save inputs, sandbox diagnostics and completed attempts in SQLite. Seeded results are labeled **Reconstructed** because the grader uses trusted fixture logic to recreate them. Held-out fixtures are deterministic and visible after evaluation.

## Connect models

1. Open Models and connect OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama or a custom OpenAI-compatible server. Custom endpoints must support model listing and chat completions. Include the version path, such as `http://127.0.0.1:1234/v1`. Remote endpoints require HTTPS.
2. Select Assign model under Orchestrator or Workhorse. Filter by model ID and select a text generation model. Both roles can share a model or use different providers.
3. Optionally select Test model. This sends a fixed request for the word OK and may incur provider charges. Listing a model does not guarantee it supports text generation. Save role persists the selection independently of testing.
4. Use Manage to refresh the model list, replace a key or disconnect. Removing a provider clears its assignments.

One connection per provider is supported. Windows PowerShell and current-user DPAPI protect API keys in SQLite. The app is intended for a trusted single-user machine. Local processes can access the loopback API. Keep the database private and enter secrets only in the API key field. The tests use a disposable local provider and require no external credentials.
