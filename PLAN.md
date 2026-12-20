# FDE Harness build plan

Build a local web app where an engineer can turn a customer brief into a working integration, review the decisions it makes, and prove it works against unseen data. The first demo should take under three minutes using a recorded run. Label replays clearly and offer a fresh run.

## First customer

A fictional logistics team spends each morning matching carrier invoices to shipments. They want an exception queue they can trust. A meeting note says to flag "large" discrepancies. The invoice export uses dollars and the shipment system uses cents. A duplicate invoice could inflate the total. The engineer has to resolve the policy ambiguity before the integration runs.

The deliverable is a standalone TypeScript adapter, its public tests, a sample exception report and a short handoff explaining assumptions and how to rerun it. Keep all inputs synthetic. Stage locally with read-only data.

## Main screen

Open directly into a seeded engagement. Optimize for a laptop screen and a live interview. Keep the customer's outcome visible when the engineer switches between the plan, code changes and tests.

~~~text
FDE Harness   /   Northline Freight   /   Invoice reconciliation     [New run]
-----------------------------------------------------------------------------
ENGAGEMENT      | Review policy                         Awaiting decision
 Brief          | "Flag large differences"                   [View source]
 Decisions  1   | How much variance is acceptable?
 Changes        | [ 500 ] cents inclusive                   [Save decision]
 Checks         |
 Handoff        | Proposed checks                              Expected
                | Shipment S-01     $5.00 difference               Match
RUN HISTORY     | Shipment S-02     $5.01 difference              Review
 #03  Waiting   | Shipment S-99     Missing reference             Review
 #02  Failed    |
 #01  Passed    | [View plan]                         [Approve and build]
-----------------------------------------------------------------------------
Activity     4 inputs indexed    1 unresolved decision          [Expand log]
~~~

Illustrative states only. Disable approval until required decisions are recorded. Derive the boundary examples from the chosen tolerance and show which change invalidates an approval.

- **Brief** shows original files alongside extracted requirements. Every requirement links to a source line or a named human decision. Treat file contents as data.
- **Changes** shows a diff against the last attempt. Include the tool actions, duration and token usage in a collapsible activity panel.
- **Checks** shows missed exceptions, false alarms and duplicate charges. Select a public failure to compare expected and actual rows. Show held-out results only after the run is frozen.
- **Handoff** offers the downloadable adapter and report with input versions, assumptions and limitations. Mark failed runs clearly and block promotion.
- **Run history** lets the engineer resume a paused run or compare two completed runs using the same dataset. Refreshing the browser must preserve progress.

## Architecture

Use a single TypeScript workspace. Node 24 and npm are available here. Python failed to launch and Docker was unavailable on PATH during planning. Start with a scripted provider and trusted fixtures so the first demo needs neither Docker nor a model key.

| Component | Responsibility |
| --- | --- |
| React + Vite | Engagement view, decision form, diff, test results and run history |
| Node + Fastify | Serve the built app on loopback, validate requests with Zod, stream activity over server-sent events |
| Engine | Own transitions, approvals, retries and budgets. Share this module with a thin benchmark CLI |
| SQLite + local files | Keep run snapshots and ordered events in SQLite. Store versioned inputs, patches and reports under each run ID |
| Provider | Start with a deterministic replay, then implement one live model adapter with structured outputs and bounded tool calls |
| Runner | Execute generated adapters in disposable isolated containers. Keep the grader and expected outputs outside |

Start with one active run. Persist each transition and its event in one transaction. Reconnect using the last event ID. On restart, mark interrupted attempts and resume from the last completed checkpoint with a fresh work directory. Never silently repeat an approval or a paid call with an unknown outcome.

~~~text
intake -> discovery -> awaiting approval -> build -> public checks -> frozen
                                              ^            |            |
                                              +-- repair --+       held-out grade
                                                                        |
                                                               passed / failed
~~~

Allow cancellation and explicit failure at any active step. Cap repair at two retries. Record the reason when a budget runs out. Tie approval to the input, policy and plan versions. A change creates a new revision requiring review.

Proposed routes are POST /runs, GET /runs/:id, GET /runs/:id/events and POST /runs/:id/{decisions,approve,cancel,resume}. Use a revision number to reject stale approvals and duplicate submissions. Keep provider keys on the server.

## Build order

| Milestone | Work | Exit test |
| --- | --- | --- |
| 1. Working dashboard | Define run events and the Northline fixtures. Build the review screen, SQLite persistence and scripted replay | Enter a tolerance, approve, watch a failed check and repair, reload and inspect the final report without a model key |
| 2. Independent grader | Write the reference adapter, public cases and held-out generator. Implement row-level comparisons and report totals | A deliberately broken adapter fails the exact-boundary and duplicate cases. The reference passes every case |
| 3. Isolated execution | Add a container runner with no network, no secrets, read-only inputs, non-root user, bounded output, CPU, memory and timeout | A hanging adapter is stopped. Missing isolation blocks generated code. No host execution fallback |
| 4. Live workflow | Connect one model for discovery, plan generation, editing and repair. Stream validated events and export the handoff | A fresh run produces a runnable adapter. Interrupt it after approval, resume and verify no decisions are lost |
| 5. Portfolio evidence | Add a second customer with different column names and policy. Run paired comparisons and publish a short demo and results | Another developer can reproduce a run from a clean checkout and see the raw results, costs and failures |

## Experiment

Test whether explicit decisions and verification reduce missed billing exceptions. Compare a standard coding agent loop to the harness using the same model version, tool permissions, public checks, final policy answers, time and token budget. Give both arms the resolved answers for this experiment. Evaluate discovery separately by checking whether the agent flags missing policy details before approval.

Start with five paired runs per scenario using fixed dataset seeds. Report raw pass counts, missed exceptions, false alarms, review volume, wall time, tokens, cost when known and human interventions. Score a run as passed only if every held-out row and total matches. Count timeouts as failures. Freeze the adapter before scoring and never send held-out results back to the repair loop. Publish small samples as exploratory results and distinguish simulated outcomes from real customer impact.

## Scope limits

Defer desktop packaging, a TUI, multi-user hosting, production write access, vector search and multiple cooperating agents. Revisit desktop packaging if a pilot requires an installable offline app. Before expanding to more industries, ask an operations user to review the exception queue and document what they would change.
