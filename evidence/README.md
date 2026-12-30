# Reproducing the invoice benchmark

The checked-in [raw trials](scripted.jsonl) exercise the grader with **scripted fault injection**. Both arms receive identical defects and repairs. These exploratory runs verify scoring and reproducibility. They provide no estimate of model quality, savings or real customer impact.

## One-minute dashboard demo

With Node 24, run `npm ci` then `npm run dev` in a fresh checkout. Open the printed URL. This walkthrough uses reconstructed history and needs no keys or Docker.

1. Open **View source** in run 003. The brief says “large differences” and leaves the threshold unresolved.
2. Open **Run #002 → Evaluations → Initial build**. Select **I-02**. Two identical $125.01 rows should produce one charge. The duplicate breaks the invoice count and billed total too.
3. Switch to **After repair** to see all 17 checks pass. Inspect the held-out boundary and open **Handoff**. Under this run’s $10 policy, only the unknown shipment needs review.
4. For a fresh simulation with Docker, pull `node:24-alpine`, return to run 003 and approve $5.00. The initial build now also fails the exact boundary. After repair the queue contains three invoices.

## Paired trials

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

With a local Ollama server on port 11434, Docker running and the image cached, run `npm run --silent bench -- --local MODEL_ID > local.jsonl`. Use an installed, pinned model version. This sends synthetic fixtures to the same model for both arms, up to 80 requests. Review outputs before sharing.

The baseline implements the resolved brief and iterates on public errors. The harness also passes the validated discovery plan into implementation. This isolates the effect of planning under equal verification access. Each trial allows one discovery and three build requests, 4,096 output tokens per call, 300 seconds per call and 1,290 seconds overall. Generated adapters run only in Docker. Freeze precedes held-out execution and there are no retries on held-out evidence. Any mismatch or timeout fails the trial. Missing usage, costs or unobserved outcomes are null. Raw results omit prompts, credentials and generated source.
