import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, AuthRequired, session, type Overview, type SpaceDTO, type TaskSummary } from "./api";
import { Board } from "./components/Board";
import { ListView } from "./components/ListView";
import { TaskDrawer } from "./components/TaskDrawer";
import { ActivityFeed } from "./components/ActivityFeed";
import { Sidebar } from "./components/Sidebar";
import { Modal } from "./components/Modal";
import { SpaceSettings } from "./components/SpaceSettings";
import { Icon } from "./util";

export type ViewKind = "space" | "mine" | "all" | "activity" | "settings";
export interface Route {
  view: ViewKind;
  space?: string;
  list?: string;
  task?: string;
  mode: "board" | "list";
}

function readRoute(): Route {
  const p = new URLSearchParams(location.hash.replace(/^#\/?/, ""));
  return {
    view: (p.get("view") as ViewKind) || (p.get("space") ? "space" : "all"),
    space: p.get("space") ?? undefined,
    list: p.get("list") ?? undefined,
    task: p.get("task") ?? undefined,
    mode: p.get("mode") === "list" ? "list" : "board",
  };
}

function writeRoute(r: Route) {
  const p = new URLSearchParams();
  p.set("view", r.view);
  if (r.space) p.set("space", r.space);
  if (r.list) p.set("list", r.list);
  if (r.mode !== "board") p.set("mode", r.mode);
  if (r.task) p.set("task", r.task);
  location.hash = `/${p}`;
}

/** Polls the activity log so changes made by agents (via MCP) show up live. */
function useLiveTick(): [number, () => void] {
  const [tick, setTick] = useState(0);
  const cursor = useRef<string | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await api.activity({ since: cursor.current || undefined, limit: 200 });
        if (cursor.current === null) cursor.current = res.cursor ?? "";
        else if (res.entries.length) {
          cursor.current = res.cursor ?? cursor.current;
          setTick((t) => t + 1);
        }
      } catch (e) {
        if (e instanceof AuthRequired) return; // App shows the sign-in screen and remounts us afterwards
        /* server restarting; try again */
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return [tick, () => setTick((t) => t + 1)];
}

/** Shows the sign-in screen whenever the server answers 401 (token mode). */
export function App() {
  const [signedOut, setSignedOut] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    // Catch 401s from any action (comments, drag & drop, ...) that isn't handled locally.
    const onAuth = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof AuthRequired) {
        e.preventDefault();
        setSignedOut(true);
      }
    };
    window.addEventListener("unhandledrejection", onAuth);
    return () => window.removeEventListener("unhandledrejection", onAuth);
  }, []);

  if (signedOut)
    return (
      <SignIn
        onSignedIn={() => {
          setSignedOut(false);
          setGeneration((g) => g + 1);
        }}
      />
    );
  const signOut = session.get()
    ? () => {
        session.set(null);
        setSignedOut(true);
      }
    : undefined;
  return <Workspace key={generation} onAuthRequired={() => setSignedOut(true)} onSignOut={signOut} />;
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="signin">
      <form
        className="modal"
        onSubmit={async (e) => {
          e.preventDefault();
          const t = token.trim();
          if (!t) return;
          setBusy(true);
          setError(null);
          try {
            await api.signIn(t);
            session.set(t);
            onSignedIn();
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="brand">
          <span className="logo">
            <Icon name="check" size={14} />
          </span>
          <span>scaffold</span>
          <span className="brand-sub">tasker</span>
        </div>
        <p className="signin-text">
          This server requires an access token. Ask whoever runs it to issue you one with <code>tasker-admin token create &lt;you&gt;</code>.
        </p>
        <label className="field">
          <span>Access token</span>
          <input autoFocus type="password" autoComplete="off" placeholder="scf_…" value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button className="btn primary" disabled={busy || !token.trim()}>
            Sign in
          </button>
        </footer>
      </form>
    </div>
  );
}

function Workspace({ onAuthRequired, onSignOut }: { onAuthRequired: () => void; onSignOut?: () => void }) {
  const [route, setRouteState] = useState<Route>(readRoute);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [modal, setModal] = useState<null | { kind: "space" } | { kind: "list"; space: string }>(null);
  const [tick, refresh] = useLiveTick();

  useEffect(() => {
    const onHash = () => setRouteState(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const navigate = useCallback((patch: Partial<Route>) => writeRoute({ ...readRoute(), ...patch }), []);

  useEffect(() => {
    api.overview().then(setOverview, (e) => (e instanceof AuthRequired ? onAuthRequired() : setError(String(e.message ?? e))));
  }, [tick]);

  const space: SpaceDTO | undefined = useMemo(
    () => (route.space ? overview?.spaces.find((s) => s.key === route.space) : undefined),
    [overview, route.space],
  );
  const list = space?.lists.find((l) => l.id === route.list);

  useEffect(() => {
    if (route.view === "activity" || route.view === "settings") return;
    let cancelled = false;
    setLoading(true);
    api
      .queryTasks({
        space: route.view === "space" ? route.space : undefined,
        list: route.view === "space" ? route.list : undefined,
        assignee: route.view === "mine" ? "me" : undefined,
        parent: showSubtasks || search ? undefined : "none",
        text: search || undefined,
        include_closed: true,
        sort: "position",
        limit: 200,
      })
      .then(
        (res) => {
          if (!cancelled) {
            setTasks(res.tasks);
            setError(null);
          }
        },
        (e) => !cancelled && (e instanceof AuthRequired ? onAuthRequired() : setError(e.message)),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [route.view, route.space, route.list, search, showSubtasks, tick]);

  const moveTask = async (ref: string, status: string) => {
    setTasks((ts) => ts.map((t) => (t.ref === ref ? { ...t, status, status_category: (space ? t.status_category : status) as never } : t)));
    try {
      await api.updateTask(ref, { status });
    } catch (e: any) {
      setError(e.message);
    }
    refresh();
  };

  const quickAdd = async (title: string) => {
    if (!route.space) return;
    const res = await api.createTasks({ space: route.space, list: route.list, tasks: [{ title }] });
    refresh();
    if (res.created[0]) navigate({ task: res.created[0].ref });
  };

  const title =
    route.view === "settings"
      ? `${space?.name ?? route.space ?? ""} settings`
      : route.view === "mine" ? "My tasks" : route.view === "activity" ? "Activity" : route.view === "all" ? "All tasks" : space ? (list ? `${space.name} / ${list.name}` : space.name) : "…";

  return (
    <div className="app">
      <Sidebar
        overview={overview}
        route={route}
        navigate={navigate}
        onNewSpace={() => setModal({ kind: "space" })}
        onNewList={(s) => setModal({ kind: "list", space: s })}
        onSignOut={onSignOut}
      />
      <main className="main">
        <header className="topbar">
          <div className="crumbs">
            {(route.view === "space" || route.view === "settings") && route.space && <span className="space-key">{route.space}</span>}
            <h1>{title}</h1>
            {loading && <span className="spinner" aria-label="Loading" />}
          </div>
          {route.view === "settings" && space && (
            <div className="toolbar">
              <button className="btn" onClick={() => navigate({ view: "space", list: undefined })}>
                <Icon name="board" size={14} /> Back to board
              </button>
            </div>
          )}
          {route.view !== "activity" && route.view !== "settings" && (
            <div className="toolbar">
              <div className="search">
                <Icon name="search" size={14} />
                <input placeholder="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <label className="toggle">
                <input type="checkbox" checked={showSubtasks} onChange={(e) => setShowSubtasks(e.target.checked)} />
                Subtasks
              </label>
              <div className="segmented">
                <button className={route.mode === "board" ? "on" : ""} onClick={() => navigate({ mode: "board" })}>
                  <Icon name="board" size={14} /> Board
                </button>
                <button className={route.mode === "list" ? "on" : ""} onClick={() => navigate({ mode: "list" })}>
                  <Icon name="list" size={14} /> List
                </button>
              </div>
            </div>
          )}
        </header>

        {error && (
          <div className="banner error" onClick={() => setError(null)}>
            {error}
          </div>
        )}

        {route.view === "space" && space && <QuickAdd onAdd={quickAdd} placeholder={`Add a task to ${list?.name ?? space.name}…`} />}

        {route.view === "settings" && route.space ? (
          <SpaceSettings spaceKey={route.space} tick={tick} onChanged={refresh} onAuthRequired={onAuthRequired} />
        ) : overview && overview.spaces.length === 0 && route.view !== "activity" ? (
          <div className="empty">
            <h2>No spaces yet</h2>
            <p>Spaces group related work (a project, a product, an area). Agents can create them too.</p>
            <button className="btn primary" onClick={() => setModal({ kind: "space" })}>
              <Icon name="plus" size={14} /> Create a space
            </button>
          </div>
        ) : route.view === "activity" ? (
          <ActivityFeed tick={tick} actors={overview?.actors ?? []} openTask={(ref) => navigate({ task: ref })} />
        ) : route.mode === "board" ? (
          <Board tasks={tasks} space={route.view === "space" ? space : undefined} actors={overview?.actors ?? []} onOpen={(ref) => navigate({ task: ref })} onMove={moveTask} />
        ) : (
          <ListView tasks={tasks} space={route.view === "space" ? space : undefined} actors={overview?.actors ?? []} onOpen={(ref) => navigate({ task: ref })} />
        )}
      </main>

      {route.task && overview && (
        <TaskDrawer
          key={route.task}
          taskRef={route.task}
          overview={overview}
          tick={tick}
          onClose={() => navigate({ task: undefined })}
          onOpen={(ref) => navigate({ task: ref })}
          onChanged={refresh}
        />
      )}

      {modal?.kind === "space" && (
        <Modal
          title="New space"
          fields={[
            { name: "name", label: "Name", placeholder: "Website" },
            { name: "key", label: "Key (task prefix, optional)", placeholder: "WEB" },
            { name: "description", label: "Description", placeholder: "What this space is for", multiline: true },
          ]}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const s = await api.createSpace({ name: v.name!, key: v.key || undefined, description: v.description || undefined });
            refresh();
            navigate({ view: "space", space: s.key, list: undefined });
          }}
        />
      )}
      {modal?.kind === "list" && (
        <Modal
          title={`New list in ${modal.space}`}
          fields={[{ name: "name", label: "Name", placeholder: "Sprint 1" }]}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const l = await api.createList({ space: modal.space, name: v.name! });
            refresh();
            navigate({ view: "space", space: modal.space, list: l.id });
          }}
        />
      )}
    </div>
  );
}

function QuickAdd({ onAdd, placeholder }: { onAdd: (title: string) => Promise<void>; placeholder: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="quickadd"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return;
        setBusy(true);
        try {
          await onAdd(value.trim());
          setValue("");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="plus" size={14} />
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} disabled={busy} />
    </form>
  );
}
