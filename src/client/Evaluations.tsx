import { useState, useEffect } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleX,
  FlaskConical,
  GitBranch,
  Layers3,
  ListChecks,
  RefreshCw,
  ScanLine,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import type { Attempt } from "../server/grader.ts";
import type { Run } from "../shared/engine.ts";
import "./evaluations.css";

type Props = {
  run: Run;
  previous?: Run;
  navigate: (page: number, id?: number) => void;
};
export function Evaluations({ run: r, previous, navigate }: Props) {
  const [attempts, set] = useState<Attempt[]>([]);
  const [index, pin] = useState<number>();
  const [caseId, inspect] = useState("");
  const [filter, change] = useState("All tests");
  const [error, warn] = useState("");
  const [replay, rerun] = useState<Attempt>();
  const [busy, wait] = useState(false);
  const url = "/runs/" + r.id + "/evaluations";
  const count = r.scores?.length ?? 0;
  useEffect(() => {
    if (!count) return;
    let active = true;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((data) => {
        if (active) {
          set(data);
          warn("");
        }
      })
      .catch(() => {
        if (active) warn("Could not load checks. Reload to retry.");
      });
    return () => {
      active = false;
    };
  }, [url, count, r.step, r.failed]);
  const n = index ?? attempts.length - 1;
  const attempt = replay ?? attempts[n];
  const padded = (id: number) => String(id).padStart(3, "0");
  function select(i: number) {
    pin(i);
    inspect("");
    change("All tests");
    rerun(undefined);
    warn("");
  }
  async function repeat() {
    wait(true);
    warn("");
    pin(n);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initial: attempt.initial }),
      });
      if (res.status === 503) {
        const failure = await res.json();
        warn(
          failure.suite + " · " + failure.reason + " — " + failure.diagnostic,
        );
        return;
      }
      if (!res.ok) throw Error();
      rerun(await res.json());
    } catch {
      warn("Could not repeat these checks. Try again.");
    } finally {
      wait(false);
    }
  }
  const tests = attempt?.results ?? [];
  const failures = tests.filter((x) => !x.passed);
  const passed = tests.length - failures.length;
  const rate = Math.round((100 * passed) / tests.length);
  const key = (x: (typeof tests)[number]) => x.suite + "/" + x.id;
  const visible = tests.filter(
    (x) =>
      filter === "All tests" ||
      filter === x.suite ||
      filter === (x.passed ? "Passed" : "Failed"),
  );
  const selected =
    visible.find((x) => key(x) === caseId) ??
    visible.find((x) => !x.passed) ??
    visible[0];
  const fixed =
    !attempt?.initial &&
    attempts[0]?.results.filter(
      (x) => !x.passed && tests.some((t) => key(t) === key(x) && t.passed),
    ).length;
  function choose(id: string) {
    inspect(id);
    pin(n);
  }
  return (
    <div className="eval">
      <div className="heading">
        <div>
          <h1>Evaluations</h1>
          <div className="meta">
            <GitBranch />
            Run #{padded(r.id)}
            <span>·</span>Invoice reconciliation
            {r.step > 6 && (
              <>
                {" "}
                <span>·</span> ±${(r.cents / 100).toFixed(2)}
              </>
            )}
          </div>
        </div>
        {attempt && !r.live && (
          <button className="primary" disabled={busy} onClick={repeat}>
            <RefreshCw />
            {busy ? "Running…" : "Re-run tests"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      {r.failed &&
        r.executions?.at(-1)?.reason &&
        r.executions.at(-1)?.reason !== "Completed" && (
          <p className="red" role="alert">
            Sandbox stopped · {r.executions.at(-1)?.reason}. See Overview for
            diagnostics.
          </p>
        )}
      {!attempt ? (
        <section>
          <header>
            <FlaskConical />
            Evaluation queue
          </header>
          <article>
            <h2>
              {count
                ? "Loading checks…"
                : r.failed
                  ? "Execution blocked"
                  : r.cancelled
                    ? "Cancelled before evaluation"
                    : r.step === 6
                      ? "Waiting for approval"
                      : "Waiting for the first build"}
            </h2>
            <p>
              Public checks run after the build. Held-out cases run only on the
              final version.
            </p>
            <div className="tabs">
              <button onClick={() => navigate(0)}>View run</button>
              {previous && (
                <button
                  className="primary"
                  onClick={() => navigate(4, previous.id)}
                >
                  Inspect run #{padded(previous.id)} <ArrowRight />
                </button>
              )}
            </div>
          </article>
        </section>
      ) : (
        <>
          <div className="attempts">
            {attempts.map((a, i) => {
              const bad = a.results.filter((t) => !t.passed).length;
              return (
                <button
                  disabled={busy}
                  key={i}
                  className={n === i ? "current" : ""}
                  onClick={() => select(i)}
                >
                  <i className={bad ? "red" : "green"} />
                  {r.live
                    ? "Evaluation " + (i + 1)
                    : a.initial
                      ? "Initial build"
                      : "After repair"}
                  <small className={bad ? "red" : "green"}>
                    {bad ? bad + " failed" : "Passed"}
                  </small>
                </button>
              );
            })}
            <small className="push">
              {replay
                ? "Re-run"
                : attempt.reconstructed
                  ? "Reconstructed"
                  : "Recorded"}{" "}
              · {new Date(attempt.created).toLocaleTimeString()}{" "}
              {replay && (
                <button
                  className="bare"
                  disabled={busy}
                  onClick={() => select(n)}
                >
                  Restore snapshot
                </button>
              )}
            </small>
          </div>
          <section className="scoreboard">
            <div
              className="gauge"
              style={{
                background:
                  "conic-gradient(var(--mint) " + rate + "%,#ff757b 0)",
              }}
            >
              <b>{rate}%</b>
            </div>
            <div className="rate">
              <small>Pass rate</small>
              <strong>
                {passed} / {tests.length} checks
              </strong>
            </div>
            <div className="scoreStat green">
              <small>Passed</small>
              {padded(passed).slice(-2)}
            </div>
            <div className={"scoreStat " + (failures.length ? "red" : "grey")}>
              <small>Failed</small>
              {padded(failures.length).slice(-2)}
            </div>
            <div className="signals">
              <small>
                <Activity />
                {attempt.initial ? "Public suite" : "Public + held-out"}
                {fixed ? " · " + fixed + " fixed" : ""}
              </small>
              <div>
                {tests.map((t) => (
                  <button
                    className={t.passed ? "green" : "red"}
                    key={key(t)}
                    title={key(t) + " · " + t.title}
                    aria-label={"Inspect " + key(t)}
                    onClick={() => {
                      change("All tests");
                      choose(key(t));
                    }}
                  />
                ))}
              </div>
            </div>
          </section>
          <div className="testGrid">
            <section className="testList">
              <header>
                <ListChecks />
                Test suite
                <select
                  className="push"
                  aria-label="Filter tests"
                  value={filter}
                  onChange={(e) => {
                    change(e.target.value);
                    inspect("");
                    pin(n);
                  }}
                >
                  {[
                    "All tests",
                    "Failed",
                    "Passed",
                    "Public",
                    ...(attempt.initial ? [] : ["Held-out"]),
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </header>
              <div className="scroll">
                {["Public", "Held-out"].map((s) => {
                  const group = visible.filter((t) => t.suite === s);
                  return group.length ? (
                    <div key={s}>
                      <small>
                        {s} <span>{group.length}</span>
                      </small>
                      {group.map((t) => (
                        <button
                          key={t.id}
                          aria-pressed={selected === t}
                          onClick={() => choose(key(t))}
                        >
                          {t.passed ? (
                            <CheckCircle2 className="green" />
                          ) : (
                            <CircleX className="red" />
                          )}
                          <code>{t.id}</code>
                          <span>{t.title}</span>
                          <ChevronRight className="push" />
                        </button>
                      ))}
                    </div>
                  ) : null;
                })}
                {!visible.length && <article>No matching tests.</article>}
              </div>
            </section>
            <section className="inspector">
              <header>
                <ScanLine />
                Test inspector
                {selected && (
                  <span
                    className={"pill " + (selected.passed ? "green" : "red")}
                  >
                    <i />
                    {selected.passed ? "Passed" : "Failed"}
                  </span>
                )}
              </header>
              {selected ? (
                <article>
                  <small className="caseId">
                    <Layers3 />
                    {selected.suite} / {selected.id}
                  </small>
                  <h2>{selected.title}</h2>
                  <p>{selected.description}</p>
                  <div className="comparison">
                    <table>
                      <thead>
                        <tr>
                          <th>Field</th>
                          <th>Expected</th>
                          <th>Actual</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.fields.map((f) => (
                          <tr
                            className={f.expected !== f.actual ? "diff" : ""}
                            key={f.name}
                          >
                            <td>{f.name}</td>
                            <td>{f.expected}</td>
                            <td>{f.actual}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!selected.passed && (
                    <div className="mismatch">
                      <TriangleAlert />
                      Mismatch in{" "}
                      {selected.fields
                        .filter((f) => f.expected !== f.actual)
                        .map((f) => f.name.toLowerCase())
                        .join(", ")}
                    </div>
                  )}
                  <div className="trace">
                    <small>
                      <SquareTerminal />
                      Input trace
                    </small>
                    <pre>{selected.inputs.join("\n")}</pre>
                  </div>
                </article>
              ) : (
                <article>
                  <p>Clear the filter to inspect another test.</p>
                  <button onClick={() => change("All tests")}>
                    Show all tests
                  </button>
                </article>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
