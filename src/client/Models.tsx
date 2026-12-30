import { useState, useEffect, useRef } from "react";
import {
  Workflow,
  Zap,
  Cable,
  ShieldCheck,
  X,
  ChevronRight,
  Check,
  Settings2,
  Plus,
  FlaskConical,
  LoaderCircle,
  Unplug,
  ArrowRight,
  Server,
  RefreshCw,
} from "lucide-react";
import {
  catalog,
  editable,
  roles,
  type Role,
  type Settings,
} from "../shared/catalog.ts";
import "./models.css";

function Circuit() {
  return (
    <svg
      className="circuit"
      viewBox="0 0 220 110"
      fill="none"
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <g key={i} transform={"translate(" + i * 8 + " " + i * 10 + ")"}>
          <path d="M0 38H80L110 8H220" stroke="currentColor" strokeWidth="1" />
          <circle cx={80} cy={38} r="3" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
export function Models() {
  const [data, set] = useState<Settings>();
  const [id, choose] = useState(""),
    [role, assign] = useState<Role>(),
    [url, endpoint] = useState(""),
    [key, secret] = useState("");
  const [model, pick] = useState(""),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [info, note] = useState(""),
    [confirm, ask] = useState(false);
  const [filter, search] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const provider = catalog.find((c) => c.id === id);
  const connection = data?.connections.find((c) => c.id === id);
  const assigned = role && data?.assignments[role];
  const open = !!role || !!id;
  useEffect(() => {
    fetch("/models")
      .then((r) => r.json())
      .then(set)
      .catch(() =>
        fail("Settings unavailable. Restart the server and reload."),
      );
  }, []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  function reset() {
    choose("");
    assign(undefined);
    secret("");
    pick("");
    search("");
    fail("");
    note("");
    ask(false);
  }
  function connect(target: string) {
    reset();
    choose(target);
    endpoint(
      data?.connections.find((c) => c.id === target)?.url ||
        catalog.find((c) => c.id === target)?.url ||
        "",
    );
  }
  function configure(target: Role) {
    reset();
    assign(target);
    const a = data?.assignments[target];
    choose(a?.provider || data?.connections[0]?.id || "");
    pick(a?.model || "");
  }
  async function submit(action: string) {
    if (busy) return;
    wait(action);
    fail("");
    note("");
    try {
      const response = await fetch("/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          role,
          url,
          model,
          key: action === "connect" ? key.trim() : undefined,
          action,
          revision: data?.revision,
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not save settings.");
      set(result);
      if (action === "test") note("Text response received from " + model + ".");
      else reset();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Request failed.");
    } finally {
      wait("");
    }
  }
  if (!data) return <p role="status">{error || "Loading model settings…"}</p>;
  const linked = data.connections;
  const count = Object.keys(data.assignments).length;
  const needsKey = !editable(id) && !connection?.hasKey;
  const options =
    connection?.models.filter((m) =>
      m.toLowerCase().includes(filter.toLowerCase()),
    ) || [];
  return (
    <div className="models">
      <div className="heading">
        <div>
          <h1>Models</h1>
          <div className="meta">
            <Server /> {linked.length} connected <span>·</span>
            <Workflow /> {count} of 2 roles assigned
          </div>
        </div>
        <button
          className="primary"
          onClick={() =>
            linked.length
              ? configure(
                  roles[count === 1 && data.assignments.Orchestrator ? 1 : 0],
                )
              : connect("openai")
          }
        >
          {linked.length ? <Settings2 /> : <Plus />}
          {linked.length ? "Configure roles" : "Connect provider"}
        </button>
      </div>
      <div className="rolegrid">
        {roles.map((name, i) => {
          const Icon = i ? Zap : Workflow;
          const a = data.assignments[name];
          return (
            <section className={"role role" + i} key={name}>
              <Circuit />
              <div className="roleTitle">
                <div className="chip">
                  <Icon />
                </div>
                <div>
                  <small>ROLE / 0{i + 1}</small>
                  <h2>{name}</h2>
                </div>
              </div>
              <p>
                {i
                  ? "Writes code, transforms data and runs assigned tasks."
                  : "Plans the work, delegates tasks and coordinates retries."}
              </p>
              <button onClick={() => configure(name)}>
                <i className={a ? "green" : "grey"} />
                <span>
                  {a ? (
                    <>
                      {catalog.find((p) => p.id === a.provider)?.name} /{" "}
                      {a.model}
                    </>
                  ) : (
                    "Assign model"
                  )}
                </span>
                <ChevronRight className="push" />
              </button>
            </section>
          );
        })}
      </div>
      <section className="providers">
        <header>
          <Cable />
          Provider connections{" "}
          <small className="push">
            <ShieldCheck />
            Windows key protection
          </small>
        </header>
        {catalog.map((c, i) => {
          const saved = linked.find((x) => x.id === c.id);
          return (
            <div className="provider" key={c.id}>
              <b className={"mark mark" + i}>
                {["OA", "A", "G", "OR", "OL", "</>"][i]}
              </b>
              <div>
                <strong>{c.name}</strong>
                <small>{saved?.url || c.url || "Custom API base URL"}</small>
              </div>
              <span className={saved ? "green" : "grey"}>
                <i />
                {saved ? saved.models.length + " models" : "Not connected"}
              </span>
              <button
                aria-label={(saved ? "Manage " : "Connect ") + c.name}
                onClick={() => connect(c.id)}
              >
                {saved ? <Settings2 /> : <Plus />}
                {saved ? "Manage" : "Connect"}
              </button>
            </div>
          );
        })}
      </section>
      <p className="simnote">
        <FlaskConical />
        Select New run → Start live run to use these roles. Model tests and live
        runs may incur charges. Customer documents stay local.
      </p>
      <dialog
        aria-label={role || provider?.name}
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) reset();
        }}
        onClick={(e) => {
          if (!busy && e.target === dialog.current) reset();
        }}
      >
        <section>
          <header>
            {role ? role + " model" : provider?.name}
            <button
              className="bare push"
              aria-label="Close settings"
              disabled={!!busy}
              onClick={reset}
            >
              <X />
            </button>
          </header>
          <article>
            <fieldset disabled={!!busy}>
              {role ? (
                linked.length ? (
                  <>
                    <label>
                      Provider
                      <select
                        value={id}
                        onChange={(e) => {
                          choose(e.target.value);
                          pick("");
                          note("");
                          fail("");
                          search("");
                        }}
                      >
                        {linked.map((x) => (
                          <option key={x.id} value={x.id}>
                            {catalog.find((c) => c.id === x.id)?.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Model ID
                      <input
                        type="search"
                        placeholder="Filter available models"
                        value={filter}
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    <div className="modelList">
                      {options.map((m) => (
                        <button
                          key={m}
                          className={model === m ? "chosen" : ""}
                          onClick={() => {
                            pick(m);
                            note("");
                            fail("");
                          }}
                        >
                          {m}
                          {model === m && <Check className="push" />}
                        </button>
                      ))}
                      {!options.length && <p>No matching models.</p>}
                    </div>
                    <p className="picked">
                      {model
                        ? "Selected · " + model
                        : "Select a text generation model."}
                    </p>
                    <p>
                      Test sends “Reply with the single word OK.” to the
                      selected model. Provider charges may apply.
                    </p>
                    <footer>
                      {assigned && (
                        <button
                          className="bare"
                          onClick={() => submit("clear")}
                        >
                          Unassign
                        </button>
                      )}
                      <button disabled={!model} onClick={() => submit("test")}>
                        <FlaskConical />
                        Test model
                      </button>
                      <button
                        className="primary"
                        disabled={!model}
                        onClick={() => submit("assign")}
                      >
                        Save role
                      </button>
                    </footer>
                  </>
                ) : (
                  <>
                    <p>Connect a provider to choose a model for this role.</p>
                    {catalog.map((c) => (
                      <button
                        key={c.id}
                        className="pickProvider"
                        onClick={() => connect(c.id)}
                      >
                        {c.name}
                        <ChevronRight className="push" />
                      </button>
                    ))}
                  </>
                )
              ) : (
                provider && (
                  <>
                    {!connection && (
                      <label>
                        Provider
                        <select
                          value={id}
                          onChange={(e) => connect(e.target.value)}
                        >
                          {catalog.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      API base URL
                      <input
                        type="url"
                        readOnly={!editable(id)}
                        value={url}
                        placeholder="https://gateway.example.com/v1"
                        onChange={(e) => endpoint(e.target.value)}
                      />
                    </label>
                    <label>
                      API key {editable(id) && "(optional)"}
                      <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        value={key}
                        onChange={(e) => secret(e.target.value)}
                        placeholder={
                          connection?.hasKey && connection.url === url
                            ? "Saved · enter a new key to replace"
                            : "Enter API key"
                        }
                      />
                    </label>
                    <p>
                      {connection?.hasKey && connection.url !== url
                        ? "Enter a new key for the changed URL. Changing the endpoint clears its roles."
                        : "Keys are encrypted for this Windows account. Connecting requests the provider’s model list without sending a prompt."}
                    </p>
                    {id === "ollama" && (
                      <p className="gold">
                        On a trusted LAN use http://host.local:11434/v1 without
                        a key. If WSL cannot resolve the name, use the server’s
                        private IPv4 address. HTTP sends prompts and outputs
                        unencrypted.
                      </p>
                    )}
                    {confirm ? (
                      <>
                        <p className="gold">
                          Disconnect {provider.name}? Its saved key and role
                          assignments will be removed.
                        </p>
                        <footer>
                          <button onClick={() => ask(false)}>
                            Keep provider
                          </button>
                          <button
                            className="red"
                            onClick={() => submit("remove")}
                          >
                            Disconnect
                          </button>
                        </footer>
                      </>
                    ) : (
                      <footer>
                        {connection && (
                          <button className="bare" onClick={() => ask(true)}>
                            <Unplug />
                            Disconnect
                          </button>
                        )}
                        <button
                          className="primary push"
                          disabled={!url || (needsKey && !key.trim())}
                          onClick={() => submit("connect")}
                        >
                          {connection ? <RefreshCw /> : <ArrowRight />}
                          {connection ? "Refresh & save" : "Connect & save"}
                        </button>
                      </footer>
                    )}
                  </>
                )
              )}
            </fieldset>
            {busy && (
              <p className="notice" role="status">
                <LoaderCircle />
                {busy === "test" ? "Testing model…" : "Updating settings…"}
              </p>
            )}
            {info && (
              <p className="notice green" role="status">
                {info}
              </p>
            )}
            {error && (
              <p className="notice red" role="alert">
                {error}
              </p>
            )}
          </article>
        </section>
      </dialog>
    </div>
  );
}
