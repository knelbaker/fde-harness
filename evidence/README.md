# Reproducing the invoice benchmark

## Live results

**Both arms passed all 10 trials.** Each caught all 25 exceptions across the same 60 held-out invoices. The extra planning used 105,765 reported tokens versus 90,719 for the baseline (+16.6%) and took 77.7 versus 67.0 minutes (+16.1%). No run required a repair or human intervention. Ollama supplied no dollar cost. These small synthetic fixtures showed no accuracy gain and cannot establish customer impact. The five seeds vary prices while keeping the same policy and edge cases.

| Customer | Arm | Passed | Discovery | Missed | False alarms | Review rows | Minutes | Tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Northline | Baseline | 5/5 | 5/5 | 0 | 0 | 15 | 36.2 | 48,876 |
| Northline | Harness | 5/5 | 5/5 | 0 | 0 | 15 | 43.2 | 58,662 |
| Harbor | Baseline | 5/5 | 5/5 | 0 | 0 | 10 | 30.8 | 41,843 |
| Harbor | Harness | 5/5 | 5/5 | 0 | 0 | 10 | 34.5 | 47,103 |

To verify the [20 live records](muse.jsonl) from a clean checkout, use Node 24 and run the following in the repo root. No Docker or model is needed.

```sh
npm ci
npm run --silent bench -- --regrade evidence/muse.jsonl
node --test test/benchmark.test.mjs
```

**Trace Northline seed 1.** In the first two records, H-1 appears once at +500¢ despite the duplicate input. H-3 bills 19,398¢ against 18,897¢, so +501¢ triggers review. H-4 at −501¢ and H-6 with no booking bring the review count to three. The [grader](../src/server/grader.ts) checks all six unique rows and three totals. Harbor accepts H-4's discount, leaving two reviews.

The [live experiment](#local-model-experiment) ran on Ubuntu WSL2 at commit `72f12ed` with Node 24.24.0, Docker 29.10.2 and Ollama 0.40.25. The Muse Glimmer model digest was `7b87a4de4a2b9e366ee05813117e46ae402448c840c259ad32cee931f4d44a38` before and after the experiment. The local node:24-alpine image ID was `sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f`.

## One-minute dashboard demo

With Node 24, run `npm ci` then `npm run dev` in a fresh checkout. Open the printed URL. This walkthrough uses reconstructed history and needs no keys or Docker.

1. Open **View source** in run 003. The brief says “large differences” and leaves the threshold unresolved.
2. Open **Run #002 → Evaluations → Initial build**. Select **I-02**. Two identical $125.01 rows should produce one charge. The duplicate breaks the invoice count and billed total too.
3. Switch to **After repair** to see all 17 checks pass. Inspect the held-out boundary and open **Handoff**. Under this run’s $10 policy, only the unknown shipment needs review.
4. For a fresh simulation with Docker, pull `node:24-alpine`, return to run 003 and approve $5.00. The initial build now also fails the exact boundary. After repair the queue contains three invoices.

## Scripted paired trials

The [scripted trials](scripted.jsonl) inject identical defects and repairs into both arms to exercise the failure path separately from the live experiment.

Run the following from the root of a clean checkout with Node 24.

```sh
npm ci
npm run --silent bench > trials.jsonl
node --test test/benchmark.test.mjs
```

The command streams one JSON record per trial to stdout and aggregate metrics to stderr. The test regenerates all 20 records, compares everything except elapsed time, then independently scores the recorded output rows. Use seeds 1–5 per customer. Order alternates by seed. Both arms receive the same public inputs, answer, output schema, test contract and budget. Discovery is scored before revealing the answer by validating a question about tolerance and an exact brief quote. This is a heuristic.

| Scenario | Arm | Passed | Discovery | Missed | False alarms | Review rows |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Northline | Baseline | 4/5 | 5/5 | 1 | 0 | 14 |
| Northline | Harness | 4/5 | 5/5 | 1 | 0 | 14 |
| Harbor | Baseline | 4/5 | 5/5 | 1 | 0 | 9 |
| Harbor | Harness | 4/5 | 5/5 | 1 | 0 | 9 |

[Northline Freight](../scenarios/northline/brief.md) reviews absolute differences above 500 cents. [Harbor Rentals](../scenarios/harbor/brief.md) uses charge and reservation IDs, accepts discounts and reviews overcharges above 200 cents. Missing references always require review. The generator varies prices while preserving signed boundaries, a duplicate and a missing reference.

**Trace one failure.** Find Northline seed 5 in the JSONL. Its repaired fixture misclassifies charges over $150 that exceed tolerance by exactly one cent. The public example is only $125.01. Held-out H-3 crosses $150 with a +501¢ delta. The recorded status is match, the oracle expects review and SUM-3 is short by one. The missed count is one, even though two checks fail. Seed 5 deliberately uses this faulty variant in both arms. All scripted trials used zero tokens, provider charges and interventions. Each record includes measured milliseconds.

## Local model experiment

Start Docker, pull `node:24-alpine` and confirm the model is installed with `ollama list`. The default server is `http://127.0.0.1:11434/v1`. To use a trusted LAN server, set `FDE_OLLAMA_URL` as described in [Connect models](../README.md#connect-models). The following commands use Bash and Node 24.

```sh
model='hf.co/unsloth/Muse-Glimmer-1.5-30B-GGUF:UD-Q4_K_XL'
# Run one pair on Northline seed 1, up to eight requests
npm run --silent bench -- --local "$model" northline 1 > pair.jsonl
# Or run the full experiment, up to 80 requests
npm run --silent bench -- --local "$model" > local.jsonl
npm run --silent bench -- --regrade local.jsonl
```

Each seed changes only the unseen prices. Sampling uses the provider defaults, so a fresh generation may produce a different adapter. Review outputs before sharing. The offline command requires all 20 records and checks each saved output against the seeded oracle. It cannot prove the provenance of a saved run or independently measure discovery, timing or token usage.

The baseline asks for clarification, then implements the resolved brief with a fixed instruction to correct public failures. The harness asks for a precise question with evidence and passes the validated plan into implementation. If discovery validation fails, the harness uses the baseline instruction. Both arms receive the same policy answer and public feedback. The comparison tests discovery prompting and plan reuse together. It cannot measure the independent effect of human approval or verification.

Each trial allows one discovery and three build requests, 16,384 output tokens per call, 900 seconds per call and 3,690 seconds overall. Generated adapters run only in Docker. Freeze precedes held-out execution and there are no retries on held-out evidence. Any final mismatch or timeout fails the trial. Missing usage, costs or unobserved outcomes are null. Raw results omit prompts, credentials and generated source.
