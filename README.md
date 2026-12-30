# FDE Harness

A local workbench that turns a customer brief into a tested TypeScript integration. An operator resolves ambiguous requirements, reviews the proposed plan and approves the build. Generated code runs in isolated Docker containers.

[One-minute demo](evidence/README.md#one-minute-dashboard-demo) · [Live results](evidence/README.md#live-results) · [Build plan](docs/PLAN.md)

**Muse Glimmer 1.5 30B passed 10/10 trials in each arm.** The harness and baseline both caught every held-out exception across two synthetic customers. The harness used 16.6% more tokens. Regrade the [raw outputs](evidence/muse.jsonl) locally with `npm run --silent bench -- --regrade evidence/muse.jsonl`. This takes no model calls.

## Quick start

With Node.js 24 and npm, explore the reconstructed runs without credentials or Docker.

```sh
npm ci
npm run dev
```

Open the loopback URL printed in the terminal. The dev command builds once and starts the server. After editing the frontend, run `npm run build` and refresh. Run `npm test` for the fixture and isolated server tests.

For fresh evaluations, start Docker with Linux containers and cgroup v2, then run `docker pull node:24-alpine` in the same environment as the harness. On Windows, use Docker Desktop or run both Node and Docker inside Ubuntu WSL2.

## Repository map

| Directory | Contents |
| --- | --- |
| [src/client](src/client) | React dashboard, model settings and evaluation inspector |
| [src/server](src/server) | Fastify API, SQLite storage, providers, sandbox and grader |
| [src/shared](src/shared) | Run state, simulation logic and model catalog |
| [src/cli](src/cli) | Benchmark and handoff verification commands |
| [test](test) | Unit tests, integration tests and Docker test double |
| [scenarios](scenarios) and [checks](checks) | Synthetic customer inputs and public expectations |
| [evidence](evidence) and [docs](docs/PLAN.md) | Reproducible results and original build plan |

## Try the workflow

Open the customer brief with **View source**, return to Overview and choose **Review plan**. Approve $5.00 to see the duplicate check fail and the simulated repair complete. Open Handoff to download five unique rows, three flagged for review. Start a new run at $5.01 and compare it with the previous run. Only the unknown shipment should need review.

Ctrl+K searches pages, files and runs. One run can be active at a time. The SQLite file stores step timestamps and approved thresholds. Unsubmitted edits are temporary. Set PORT or HARNESS_DB to override the defaults.

The source documents are synthetic. Simulation uses scripted builds and repairs. The harness runs a bundled TypeScript adapter in Docker and uses its graded output for the CSV. Choose live mode explicitly to use assigned models.

## Live workflow

Finish or cancel the active run. Assign both roles under Models, then select **New run → Start live run**. A disposable Docker probe must pass before discovery. The orchestrator receives synthetic source files and returns a question, a quote from the brief and a plan. Approval locks the run, inputs, model settings revision, plan and inclusive cents threshold.

The workhorse returns a Node 24 TypeScript adapter and declarative public status tests. The host checks those assertions alongside an independent grader. Only public errors go back for up to two repairs. A SHA-256 digest locks the build before held-out execution. Inspect source under Changes and grader evidence under Evaluations. Successful runs export a JSON handoff containing the source, tests, public inputs, policy, report and rerun instructions. Reproduce it with `npm run verify -- run-4.json` using the downloaded filename. Review generated code before reuse. The digest detects changes to the build and does not authenticate a bundle.

Each live run permits four provider calls including discovery. Ollama streams responses with a 15-minute deadline and a limit of 16,384 requested output tokens per call. Other providers get 60 seconds and 4,096 output tokens per call. Providers may charge for input and reasoning. Calls and reported usage are saved in SQLite. Restarting pauses active live work. Resume explicitly to retry an interrupted step. A call with an unknown outcome consumes a slot and may already have incurred charges. Changing model settings blocks subsequent calls on that run.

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

1. Open Models and connect OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama or a custom OpenAI-compatible server. Custom endpoints must support model listing and chat completions. Include the version path, such as `http://127.0.0.1:1234/v1`. Remote endpoints require HTTPS, with one exception for keyless Ollama on a trusted LAN at `http://host.local:11434/v1`. If WSL cannot resolve the name, substitute the private IPv4 address of your server, keeping the same port and path. HTTP exposes prompts and responses to network observers. Never use sensitive inputs. For CLI trials, set `FDE_OLLAMA_URL` to the same base URL.
2. Select Assign model under Orchestrator or Workhorse. Filter by model ID and select a text generation model. Both roles can share a model or use different providers.
3. Optionally select Test model. This sends a fixed request for the word OK and may incur provider charges. Listing a model does not guarantee it supports text generation. Save role persists the selection independently of testing.
4. Use Manage to refresh the model list, replace a key or disconnect. Removing a provider clears its assignments.

One connection per provider is supported. Windows PowerShell and current-user DPAPI protect API keys in SQLite. The app is intended for a trusted single-user machine. Local processes can access the loopback API. Keep the database private and enter secrets only in the API key field. The tests use a disposable local provider and require no external credentials.
