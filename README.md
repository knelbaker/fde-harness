# FDE Harness

A local simulation of an engineer reviewing and shipping a freight invoice integration. Requires Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the loopback URL printed in the terminal. The dev command builds once and starts the server. After editing the frontend, run `npm run build` and refresh. Run `npm test` for the fixture and isolated server tests.

## Try the workflow

Open the customer brief with **View source**, return to Overview and choose **Review plan**. Approve $5.00 to see the duplicate check fail and the simulated repair complete. Open Handoff to download five unique rows, three flagged for review. Start a new run at $5.01 and compare it with the previous run. Only the unknown shipment should need review.

Ctrl+K searches pages, files and runs. One run can be active at a time. The SQLite file stores step timestamps and approved thresholds. Unsubmitted edits are temporary. Set PORT or HARNESS_DB to override the defaults.

The source documents are synthetic and shared by all runs. The CSV is computed from the fixtures and the chosen threshold. Build activity, code changes and evaluation messages are scripted. Assigning models does not switch runs to live execution.

## Inspect evaluations

Select **Evaluations**, then choose a completed run in the sidebar. Switch between **Initial build** and **After repair**. Click a test or a segment in the score bar to see its policy, expected values, observed values and source inputs. Filter by outcome or suite. **Re-run tests** computes a temporary result against the saved inputs with the current evaluator. **Restore snapshot** returns to the saved evidence.

The initial adapter intentionally counts duplicate IDs and rejects the exact tolerance. At $5.00 it fails five of eight public checks. The corrected adapter faces the same eight checks plus nine held-out checks generated from the run ID and approved tolerance. Each suite checks individual invoices, row count, total billed and review count. A final mismatch blocks handoff. Every check has equal weight. A single defect can affect several checks.

New runs save inputs and both attempts in SQLite. Seeded and pre-upgrade results are labeled **Reconstructed** because the grader uses the bundled files to recreate them. Held-out fixtures are deterministic and visible after evaluation. The demo runs trusted local adapters only.

## Connect models

1. Open Models and connect OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama or a custom OpenAI-compatible server. Custom endpoints must support model listing and chat completions. Include the version path, such as `http://127.0.0.1:1234/v1`. Remote endpoints require HTTPS.
2. Select Assign model under Orchestrator or Workhorse. Filter by model ID and select a text generation model. Both roles can share a model or use different providers.
3. Optionally select Test model. This sends a fixed request for the word OK and may incur provider charges. Listing a model does not guarantee it supports text generation. Save role persists the selection independently of testing.
4. Use Manage to refresh the model list, replace a key or disconnect. Removing a provider clears its assignments.

One connection per provider is supported. Windows PowerShell and current-user DPAPI protect API keys in SQLite. The app is intended for a trusted single-user machine. Local processes can access the loopback API. Keep the database private and enter secrets only in the API key field. The tests use a disposable local provider and require no external credentials.
