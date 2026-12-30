import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Models } from "./Models";
import { Evaluations } from "./Evaluations";
import {
  LayoutDashboard,
  Files,
  GitPullRequest,
  CodeXml,
  ListChecks,
  PackageCheck,
  Plus,
  ChevronRight,
  ArrowRight,
  Check,
  SquareTerminal,
  Maximize2,
  X,
  PanelLeft,
  Search,
  Clock3,
  Inbox,
  ScanSearch,
  Hammer,
  FileText,
  Download,
  Activity,
  History,
  Settings2,
  TriangleAlert,
  CircleDot,
  Play,
  Square,
  ArrowUpRight,
  GitBranch,
  Box,
  Building2,
  Cpu,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./style.css";
import {
  steps,
  waiting,
  done,
  status,
  type Run,
  type State,
} from "../shared/engine.ts";

const pages = [
  "Overview",
  "Documents",
  "Decisions",
  "Code changes",
  "Evaluations",
  "Handoff",
  "Models",
];
const icons = [
  LayoutDashboard,
  Files,
  GitPullRequest,
  CodeXml,
  ListChecks,
  PackageCheck,
  Cpu,
];
const stages = [
  "Intake",
  "Discovery",
  "Approval",
  "Build",
  "Evaluate",
  "Handoff",
];
const stageIcons = [
  Inbox,
  ScanSearch,
  GitPullRequest,
  Hammer,
  ListChecks,
  PackageCheck,
];
const num = (id: number) => String(id).padStart(3, "0");
const clock = (time: number) => new Date(time).toTimeString().slice(0, 8);
const money = (cents: number) => (cents / 100).toFixed(2);
const tone = (r: Run) =>
  r.failed
    ? "red"
    : r.cancelled
      ? "grey"
      : r.step === waiting
        ? "gold"
        : r.step === done
          ? "green"
          : "blue";

function Wave() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        d = devicePixelRatio;
      canvas.width = w * d;
      canvas.height = h * d;
      const ctx = canvas.getContext("2d")!;
      ctx.scale(d, d);
      for (let j = 0; j < 48; j++) {
        const v = j / 47;
        for (let x = 0; x < w; x += 4) {
          const t = x / w;
          const y =
            h *
            (0.52 +
              0.18 * Math.sin(t * 9 + v * 3.1) +
              0.11 * Math.sin(t * 15 - v * 4) +
              0.27 * (v - 0.5));
          ctx.fillStyle =
            "rgba(64,233,189," +
            (0.07 + 0.38 * Math.pow(Math.abs(v - 0.5) * 2, 2)) +
            ")";
          ctx.fillRect(x, y, 1.35, 1.35);
        }
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return <canvas aria-hidden ref={ref} />;
}
function Pipeline({ r }: { r: Run }) {
  const current = steps[r.step][0];
  return (
    <section className="pipeline">
      <Wave />
      <header>
        <Activity />
        Execution pipeline{" "}
        <span className={"pill " + tone(r)}>
          <i />
          {status(r)}
        </span>
      </header>
      <div className="track">
        {stageIcons.map((Icon, i) => {
          const past = i < current || r.step === done;
          return (
            <div
              key={i}
              className={
                past ? "past" : i === current ? "active " + tone(r) : ""
              }
            >
              <div className="node">
                <Icon size={21} />
                {past && (
                  <b>
                    <Check size={11} strokeWidth={3} />
                  </b>
                )}
              </div>
              <strong>{stages[i]}</strong>
            </div>
          );
        })}
      </div>
    </section>
  );
}
function Log({ r, expand }: { r: Run; expand?: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current!.scrollTop = list.current!.scrollHeight;
  }, [r]);
  const times = r.cancelled ? [...r.times, r.cancelled] : r.times;
  return (
    <section className="log">
      <header>
        <SquareTerminal />
        Activity log{" "}
        <small className="live">
          <i /> {r.cancelled || r.failed || r.step === done ? "SAVED" : "LIVE"}
        </small>
        {expand && (
          <button
            aria-label="Expand activity log"
            className="bare push"
            onClick={expand}
          >
            <Maximize2 size={16} />
          </button>
        )}
      </header>
      <div className="lines" ref={list}>
        {r.live
          ? r.live.events.map(({ time, message }, i) => (
              <div key={i} className="green">
                <time>{clock(time)}</time>
                <ChevronRight size={14} />
                <span>{message}</span>
              </div>
            ))
          : times.map((t, i) => {
              const cancelled = i > r.step;
              const Icon = cancelled
                ? Square
                : i === 6
                  ? CircleDot
                  : i === 10 || i === 3
                    ? TriangleAlert
                    : i === 0 || i === 9
                      ? ChevronRight
                      : Check;
              return (
                <div
                  key={i}
                  className={
                    cancelled
                      ? "grey"
                      : (i === 10 && !!r.scores?.[0]) || (i === 12 && r.failed)
                        ? "red"
                        : i === 6 || i === 3
                          ? "gold"
                          : "green"
                  }
                >
                  <time>{clock(t)}</time>
                  <Icon size={14} />
                  <span>
                    {cancelled ? "Run cancelled" : steps[i][1]}
                    {i === 7 ? " · $" + money(r.cents) : ""}
                    {!cancelled &&
                      (i === 10 || i === 12) &&
                      r.scores &&
                      " · " + r.scores[i === 10 ? 0 : 1] + " failed"}
                  </span>
                </div>
              );
            })}
        {r.failed &&
          r.executions?.at(-1)?.reason !== "Completed" &&
          r.executions?.length && (
            <div className="red">
              <TriangleAlert size={14} />
              <span>Sandbox stopped · {r.executions.at(-1)?.reason}</span>
            </div>
          )}
        <div className="green prompt">
          ❯ <b />
        </div>
      </div>
    </section>
  );
}
function App() {
  const [data, setData] = useState<State>(),
    [online, connect] = useState(false);
  const [selected, select] = useState(0),
    [page, go] = useState(0),
    [modal, show] = useState(""),
    [query, search] = useState("");
  const [collapsed, toggle] = useState(innerWidth < 900),
    [error, warn] = useState(""),
    [draft, edit] = useState("5.00");
  const [doc, setDoc] = useState("brief.md");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const stream = new EventSource("/events");
    stream.onmessage = (e) => {
      setData(JSON.parse(e.data));
      connect(true);
    };
    stream.onerror = () => connect(false);
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show("Search workspace");
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      stream.close();
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
    search("");
  }, [modal]);
  if (!data) return <p className="loading">Connecting to local harness…</p>;
  const { runs } = data,
    latest = runs[0],
    r = runs.find((x) => x.id === selected) ?? latest;
  const docs = r.inputs ?? data.docs;
  const pending = r.step === waiting && !r.cancelled,
    finished = r.step === done && !r.failed,
    active = !latest.cancelled && !latest.failed && latest.step !== done;
  const cents = Math.round(Number(draft) * 100),
    valid = /^\d{1,6}(\.\d{1,2})?$/.test(draft);
  const rows = r.output ?? [];
  const live = r.live;
  const failure =
    live && !r.failed
      ? undefined
      : r.executions?.findLast(
          (x) => x.reason !== "Completed" && x.reason !== "Cancelled",
        );
  const total = money(rows.reduce((sum, row) => sum + row.billed, 0));
  const review = rows.filter((x) => x.status === "review").length;
  function navigate(i: number, id = r.id) {
    select(id);
    go(i);
    show("");
    warn("");
    if (innerWidth < 900) toggle(true);
  }
  async function action(action: string) {
    try {
      const result = await fetch("/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: ["new", "live"].includes(action) ? latest.id : r.id,
          step: ["new", "live"].includes(action) ? latest.step : r.step,
          action,
          review: r.live?.review,
          cents,
        }),
      });
      if (!result.ok) {
        const details = await result.json().catch(() => null);
        if (details?.error) {
          show("");
          go(0);
          warn(details.error);
          return;
        }
        throw Error();
      }
      const { id } = await result.json();
      navigate(0, id);
      edit("5.00");
    } catch {
      show("");
      warn(
        "Could not update this run. Check the connection and current run status.",
      );
    }
  }
  const decision = (
    <section className="decision">
      <header>
        <GitPullRequest />
        Decision required
        <button
          className="bare push"
          onClick={() => {
            setDoc("brief.md");
            navigate(1);
          }}
        >
          View source <ArrowUpRight size={15} />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) action("approve");
        }}
      >
        <h2>Set variance threshold</h2>
        <p>
          The customer brief flags “large differences” without a dollar amount.
          How much variance should pass automatically?
        </p>
        {live?.plan && (
          <details className="plan" open>
            <summary>Orchestrator · {live.review?.slice(0, 8)}</summary>
            <p>{live.plan.question}</p>
            <p>brief.md · “{live.plan.quote}”</p>
            <p>{live.plan.plan}</p>
          </details>
        )}
        <label htmlFor="amount">Allowed variance</label>
        <div className="field">
          <span>$</span>
          <input
            id="amount"
            inputMode="decimal"
            value={draft}
            onChange={(e) => edit(e.target.value)}
            aria-invalid={!valid}
          />
          <small>USD</small>
        </div>
        {!valid && (
          <p className="red">
            Enter $0.00 to $999,999.99 with up to two decimals.
          </p>
        )}
        <footer>
          <button type="button" onClick={() => show("Review plan")}>
            Review plan
          </button>
          <button className="primary" disabled={!valid || !online}>
            Approve & build <ArrowRight />
          </button>
        </footer>
      </form>
    </section>
  );
  const outcome = (
    <section>
      <header>
        <PackageCheck />
        Run summary
      </header>
      <article>
        <h2>
          {live?.paused
            ? "Run paused"
            : live?.error
              ? "Workflow stopped"
              : failure
                ? failure.reason
                : r.failed
                  ? "Evaluation failed"
                  : finished
                    ? "Reconciliation complete"
                    : r.cancelled
                      ? "Run cancelled"
                      : (live?.events.at(-1)?.message ?? steps[r.step][1])}
        </h2>
        <p>
          {live?.paused
            ? "Resume from the saved checkpoint. An interrupted model request may be billed twice."
            : (live?.error ??
              (failure
                ? "Handoff blocked. Check the execution sandbox below, then start a new run."
                : r.failed
                  ? "Handoff blocked. Inspect the final checks for mismatches."
                  : finished
                    ? review +
                      " of " +
                      rows.length +
                      " unique invoices need review. $" +
                      total +
                      " billed after removing duplicates."
                    : r.cancelled
                      ? "The last recorded activity is available in this run."
                      : live
                        ? "Follow live activity for model usage and test results."
                        : "Simulation in progress. Follow the activity log for updates."))}
        </p>
        <div className="runButtons">
          {live?.paused && !r.cancelled && (
            <button className="primary" onClick={() => action("resume")}>
              Resume run
            </button>
          )}
          {r.scores && (
            <button onClick={() => navigate(4)}>
              <ListChecks />
              Inspect tests
            </button>
          )}
          {finished ? (
            <button className="primary" onClick={() => navigate(5)}>
              View handoff <ArrowRight />
            </button>
          ) : (
            !r.cancelled &&
            !r.failed && (
              <button onClick={() => show("Cancel run")}>Cancel run</button>
            )
          )}
        </div>
      </article>
    </section>
  );
  const reportCsv = [
    "invoice_id,status,reason,delta_cents",
    ...rows.map((row) => [row.id, row.status, row.reason, row.delta].join(",")),
  ].join("\n");
  const detail = [
    null,
    <>
      <div className="tabs">
        {Object.keys(docs).map((name) => (
          <button
            key={name}
            className={doc === name ? "chosen" : ""}
            onClick={() => setDoc(name)}
          >
            <FileText />
            {name}
          </button>
        ))}
      </div>
      <pre>{docs[doc]}</pre>
    </>,
    <>
      <h2>
        {r.step > waiting
          ? "Approved variance · $" + money(r.cents)
          : "No approved policy"}
      </h2>
      <p>
        {r.step > waiting
          ? "Review differences above this amount in either direction. Flag unknown shipments regardless of amount."
          : "The operator sets an inclusive tolerance after discovery."}
      </p>
    </>,
    <>
      {live ? (
        <>
          <h2>Adapter history</h2>
          {live.candidates.length === 0 && <p>Waiting for the first build.</p>}
          {live.candidates.map((c, i) => (
            <details
              className="plan"
              key={i}
              open={i === live.candidates.length - 1}
            >
              <summary>
                Build {i + 1} · {c.tests.length} model tests
              </summary>
              <pre>{c.adapter}</pre>
              <pre>{JSON.stringify(c.tests, null, 2)}</pre>
            </details>
          ))}
        </>
      ) : (
        <>
          <h2>reconcile.ts · simulated diff</h2>
          <pre>
            {r.step < 8
              ? "Adapter changes appear during the build."
              : (r.step >= 11
                  ? "+ if (seen.has(invoice.id)) continue\n+ seen.add(invoice.id)\n"
                  : "") +
                "+ const limit = " +
                r.cents +
                "\n+ const delta = invoice.cents - shipment?.cents\n+ const review = !shipment || Math.abs(delta) " +
                (r.step >= 11 ? ">" : ">=") +
                " limit"}
          </pre>
        </>
      )}
    </>,
    null,
    <>
      <h2>
        {r.failed
          ? "Handoff blocked"
          : finished
            ? "Exception report"
            : "Report pending"}
      </h2>
      {finished ? (
        <>
          <p>
            {rows.length} unique invoices · {review} for review · ${total} total
            · ±$
            {money(r.cents)} accepted
          </p>
          <pre>{reportCsv}</pre>
          {live && (
            <>
              <p>
                Verify in Docker with{" "}
                <code>npm run verify -- run-{r.id}.json</code>
              </p>
              <a
                className="primary"
                download={"run-" + r.id + ".json"}
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(
                    JSON.stringify(
                      {
                        inputs: docs,
                        cents: r.cents,
                        plan: live.plan,
                        approval: live.approval,
                        frozen: live.frozen,
                        build: live.candidates.at(-1),
                        rows,
                        instructions:
                          "From this repository with Docker and node:24-alpine, run npm run verify -- run-" +
                          r.id +
                          ".json",
                      },
                      null,
                      2,
                    ),
                  )
                }
              >
                <Download />
                Download handoff
              </a>{" "}
            </>
          )}
          <a
            className="primary"
            download={"run-" + r.id + ".csv"}
            href={
              "data:text/csv;charset=utf-8," + encodeURIComponent(reportCsv)
            }
          >
            <Download />
            Download CSV
          </a>
        </>
      ) : (
        <p>
          {failure
            ? "Execution failed. See Overview for sandbox diagnostics."
            : r.failed
              ? "Final checks failed. See Evaluations."
              : "Complete a run to generate the handoff."}
        </p>
      )}
    </>,
  ];
  const nav = (text: string, i: number) => {
    const Icon = icons[i];
    return (
      <button
        key={text}
        className={page === i && !modal ? "chosen" : ""}
        onClick={() => navigate(i)}
      >
        <Icon />
        {text}
        {i === 2 && pending && <em>1</em>}
      </button>
    );
  };
  return (
    <div className={collapsed ? "app collapsed" : "app"}>
      {!collapsed && <div className="shade" onClick={() => toggle(true)} />}
      <aside>
        <div className="brand">
          <svg width="32" height="30" viewBox="0 0 32 30" fill="currentColor">
            <path d="M8 2H32L28 9H4ZM4 12H24L20 19H0ZM4 22H15L11 29H0Z" />
          </svg>
          FDE Harness
        </div>
        <nav>
          <small>Workspace</small>
          {pages.map(nav)}
        </nav>
        <nav className="history">
          <small>
            Run history <History size={14} />
          </small>
          {runs.map((run) => (
            <button
              key={run.id}
              className={r.id === run.id ? "selected" : ""}
              onClick={() => navigate(page === 4 ? 4 : 0, run.id)}
            >
              <i className={tone(run)} />
              Run #{num(run.id)}
              <time>
                {new Date(run.times[0]).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}
              </time>
            </button>
          ))}
        </nav>
        <div className="operator">
          <b>OP</b>
          <div>
            Operator<span>Local workspace</span>
          </div>
          <button
            aria-label="Workspace settings"
            className="bare"
            onClick={() => show("Workspace settings")}
          >
            <Settings2 />
          </button>
        </div>
      </aside>
      <main>
        <div className="bar">
          <button
            aria-label="Toggle sidebar"
            className="bare"
            onClick={() => toggle(!collapsed)}
          >
            <PanelLeft />
          </button>
          <span className="sep" />
          <Building2 />
          <span>Northline Freight</span>
          <ChevronRight size={14} />
          <strong>{pages[page]}</strong>
          <button
            className="search push"
            onClick={() => show("Search workspace")}
          >
            <Search size={15} />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="sep" />
          <small className={online ? "green" : "red"}>
            <i />
            {online ? "System online" : "Reconnecting"}
          </small>
        </div>
        <div className="content">
          {page === 6 ? (
            <Models />
          ) : page === 4 ? (
            <Evaluations
              key={r.id}
              run={r}
              previous={runs.find((x) => x.id !== r.id && x.scores?.length)}
              navigate={navigate}
            />
          ) : (
            <>
              <div className="heading">
                <div>
                  <h1>Invoice reconciliation</h1>
                  <div className="meta">
                    <GitBranch /> Run #{num(r.id)}
                    <span>·</span>
                    <Box />
                    {live ? "Live models" : "Simulation"}
                    <span>·</span>
                    <Clock3 />
                    {clock(r.times[0])}
                  </div>
                </div>
                <button className="primary" onClick={() => show("New run")}>
                  <Plus />
                  New run
                </button>
              </div>
              {error && <p className="red">{error}</p>}
              {page === 0 ? (
                <>
                  <Pipeline r={r} />
                  {live && (
                    <div className="modelTrack">
                      <span>ORCH / {live.assignments.Orchestrator?.model}</span>
                      <span>WORK / {live.assignments.Workhorse?.model}</span>
                      <span>{live.calls.length} / 4 calls</span>
                      {live.frozen && (
                        <span>LOCK / {live.frozen.slice(0, 10)}</span>
                      )}
                    </div>
                  )}
                  <div className="split">
                    {pending ? decision : outcome}
                    <Log r={r} expand={() => show("Activity log")} />
                  </div>
                  <section className="sandbox">
                    <header>
                      <Box />
                      Execution sandbox
                      <span
                        className={
                          "pill " +
                          (failure
                            ? "red"
                            : r.cancelled
                              ? "grey"
                              : finished && r.executions
                                ? "green"
                                : "grey")
                        }
                      >
                        <i />
                        {failure
                          ? "Blocked"
                          : r.cancelled
                            ? "Cancelled"
                            : finished && !r.executions
                              ? "Historical"
                              : finished || r.failed
                                ? "Finished"
                                : [9, 11].includes(r.step)
                                  ? "Executing"
                                  : "Standby"}
                      </span>
                    </header>
                    <div className="limits">
                      <span>Docker · UID 10001</span>
                      <span>Network off</span>
                      <span>Read-only inputs</span>
                      <span>0.5 CPU</span>
                      <span>128 MiB</span>
                      <span>64 KiB output</span>
                      <span>5 s / suite</span>
                    </div>
                    {r.executions?.map((x, i) => (
                      <div className="execution" key={i}>
                        <span>
                          {live
                            ? "Execution " + (i + 1)
                            : i === 0
                              ? "Initial"
                              : "Repair"}{" "}
                          / {x.suite}
                        </span>
                        <strong
                          className={
                            x.reason === "Completed"
                              ? "green"
                              : x.reason === "Cancelled"
                                ? "grey"
                                : "red"
                          }
                        >
                          {x.reason}
                        </strong>
                        <time>{x.duration} ms</time>
                        {x.diagnostic && <pre>{x.diagnostic}</pre>}
                      </div>
                    ))}
                    {finished && !r.executions && (
                      <div className="execution">
                        No sandbox evidence for this historical run.
                      </div>
                    )}
                  </section>
                </>
              ) : page === 2 && pending ? (
                decision
              ) : (
                <section>
                  <header>{pages[page]}</header>
                  <article>{detail[page]}</article>
                </section>
              )}
            </>
          )}
        </div>
      </main>
      <dialog
        ref={dialog}
        onCancel={() => show("")}
        onClick={(e) => {
          if (e.target === dialog.current) show("");
        }}
      >
        <section>
          <header>
            {modal}
            <button
              aria-label="Close"
              className="bare push"
              onClick={() => show("")}
            >
              <X />
            </button>
          </header>
          {modal === "Activity log" ? (
            <Log r={r} />
          ) : (
            <article>
              {modal === "Review plan" && (
                <>
                  <h2>Invoice reconciliation</h2>
                  {live?.plan && <p>{live.plan.plan}</p>}
                  <ol>
                    <li>
                      Convert carrier dollars to cents and count each invoice ID
                      once.
                    </li>
                    <li>
                      Match shipments by ID. Send missing references to review.
                    </li>
                    <li>
                      {valid
                        ? "Accept differences up to $" +
                          money(cents) +
                          " inclusive in either direction."
                        : "Enter a valid threshold before approval."}
                    </li>
                    <li>
                      Check the report against five public examples and export
                      CSV.
                    </li>
                  </ol>
                  <button onClick={() => show("")}>Back to decision</button>
                </>
              )}
              {modal === "New run" &&
                (active ? (
                  <>
                    <p>
                      Run #{num(latest.id)} is {status(latest).toLowerCase()}.
                      Finish or cancel it before starting another run.
                    </p>
                    <footer>
                      <button
                        onClick={() => {
                          select(latest.id);
                          show("Cancel run");
                        }}
                      >
                        Cancel run
                      </button>
                      <button
                        className="primary"
                        onClick={() => navigate(0, latest.id)}
                      >
                        Open active run
                      </button>
                    </footer>
                  </>
                ) : (
                  <>
                    <p>
                      Replay Northline Freight with the same three documents and
                      a new approval decision. Earlier reports will stay in run
                      history.
                    </p>
                    <button className="primary" onClick={() => action("new")}>
                      <Play />
                      Start simulation
                    </button>
                    <h2>Live workflow</h2>
                    <p>
                      Sends the synthetic brief, CSVs and public feedback to
                      assigned models. Up to four billable calls. Requires
                      Docker and both roles in Models.
                    </p>
                    <button className="primary" onClick={() => action("live")}>
                      <Play />
                      Start live run
                    </button>
                  </>
                ))}
              {modal === "Cancel run" && (
                <>
                  <p>
                    Stop run #{num(r.id)}? Its history will be preserved, but it
                    cannot be resumed.
                  </p>
                  <button onClick={() => action("cancel")}>
                    Confirm cancellation
                  </button>
                </>
              )}
              {modal === "Search workspace" && (
                <div className="results">
                  <input
                    autoFocus
                    placeholder="Find a page, document or run…"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {[
                    ...pages,
                    ...Object.keys(docs),
                    ...runs.map((x) => "Run #" + num(x.id)),
                  ]
                    .filter((x) =>
                      x.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((x) => (
                      <button
                        key={x}
                        onClick={() => {
                          if (pages.includes(x)) navigate(pages.indexOf(x));
                          else if (x in docs) {
                            setDoc(x);
                            navigate(1);
                          } else navigate(0, Number(x.split("#")[1]));
                        }}
                      >
                        {x}
                        <ChevronRight />
                      </button>
                    ))}
                  <p>No results</p>
                </div>
              )}
              {modal === "Workspace settings" && (
                <>
                  <h2>Local harness</h2>
                  <p>
                    Northline Freight · SQLite storage · Simulation or live
                    models. Provider connections and model tests use the
                    endpoints configured in Models.
                  </p>
                  <button
                    onClick={() => {
                      toggle(!collapsed);
                      show("");
                    }}
                  >
                    {collapsed ? "Show" : "Hide"} sidebar
                  </button>
                </>
              )}
            </article>
          )}
        </section>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
