// Agent map: three-column graph (engines, sessions and processes, tasks) from the Snapshot.
// Pure module: no access to files, processes or vscode.
import type { Snapshot } from "./collect";
import { buildNow, engineLines } from "./now";
import type { PlanTask } from "./plan";
import { truncate } from "./util";

export type NodeKind = "engine" | "session" | "process" | "task" | "waiting";
export type NodeState = "ok" | "low" | "exhausted" | "unknown" | "active" | "working" | "review" | "stalled" | "waiting" | "stopped";

export interface MapNode {
  id: string;
  col: 0 | 1 | 2;
  kind: NodeKind;
  label: string;
  sub: string;
  state: NodeState;
  title: string; // details for the tooltip
  since: number | null; // epoch, for the label with the duration
  holder?: boolean; // engine holding the relay
  taskId?: string; // task only: plan id
}

/** work: work in progress (animated); review: in review (static); idle: no task. */
export interface MapEdge {
  from: string;
  to: string;
  kind: "work" | "review" | "idle" | "queue"; // queue: assigned in the queue by the strategy (dashed, static)
  inferred: boolean; // inferred from the plan's harness column, with no lock or branch
}

export interface AgentMap {
  nodes: MapNode[];
  edges: MapEdge[];
  stalled: number;
}

const ENGINES = [
  { id: "claude-code", name: "Claude Code" },
  { id: "antigravity", name: "Antigravity" },
  { id: "copilot", name: "Copilot" },
];

/** Maps an harness name (session or plan column) to an engine id; "" if empty. */
export function normHarness(h: string): string {
  const x = h.trim().toLowerCase();
  if (x === "" || x === "-" || x === "?") return "";
  if (x.includes("claude")) return "claude-code";
  if (x.includes("antigrav") || x === "agy" || x.includes("gemini")) return "antigravity";
  if (x.includes("copilot")) return "copilot";
  return x;
}

/** Durata breve in italiano ("12 min", "3 h", "2 g"). */
export function formatDuration(sec: number): string {
  const a = Math.max(0, sec);
  if (a < 60) return "less than 1 min";
  if (a < 3600) return `${Math.round(a / 60)} min`;
  if (a < 48 * 3600) return `${Math.round(a / 3600)} h`;
  return `${Math.round(a / 86400)} g`;
}

const pct = (x: number): string => `${Math.round(x)}%`;

interface EngineQuota {
  remaining: number | null; // 0..100
  exhausted: boolean;
  note: string;
}

function engineQuota(s: Snapshot, id: string): EngineQuota {
  const relay = s.relay?.ok && s.relay.value.kind === "ok" ? s.relay.value.status : null;
  if (id === "claude-code") {
    const cu = s.claudeUsage?.ok ? s.claudeUsage.value : null;
    const used = [relay?.claudeUsed5h ?? cu?.used5 ?? null, relay?.claudeUsed7d ?? cu?.used7 ?? null]
      .filter((x): x is number => x !== null);
    const remaining = used.length ? Math.max(0, 100 - Math.max(...used)) : null;
    const until = relay?.claudeExhaustedUntil ?? null;
    return { remaining, exhausted: (until !== null && until > s.now) || remaining === 0, note: "" };
  }
  if (id === "antigravity") {
    const ag = relay?.antigravity;
    const w = [ag?.remaining5h ?? null, ag?.remainingWeekly ?? null].filter((x): x is number => x !== null);
    const remaining = w.length ? Math.min(...w) * 100 : null;
    return { remaining, exhausted: /exhaust/i.test(ag?.state ?? "") || remaining === 0, note: "" };
  }
  if (id === "copilot") {
    const c = s.copilot?.ok ? s.copilot.value.map((x) => x.remaining * 100) : [];
    const remaining = c.length ? Math.min(...c) : null;
    const blocked = s.copilotBlocked?.ok ? s.copilotBlocked.value : null;
    const recent = blocked !== null && s.now - blocked.at < 3600;
    return { remaining, exhausted: remaining === 0 || recent, note: recent ? "stopped by 429 limit" : "" };
  }
  return { remaining: null, exhausted: false, note: "" };
}

const QUEUE_MAX = 6;
const lastSeg = (branch: string): string => branch.split("/").pop() ?? "";

/** Builds the graph: columns and rows are in deterministic order. */
export function buildMap(s: Snapshot): AgentMap {
  const relayOk = s.relay?.ok && s.relay.value.kind === "ok" ? s.relay.value.status : null;
  const holder = relayOk ? normHarness(relayOk.holder) : "";
  const sessions = (s.sessions?.ok ? s.sessions.value : []).filter((x) => x.active);
  const procs = (s.procs?.ok ? s.procs.value : []).filter((p) => p.alive); // a dead process does not appear
  const locks = s.locks?.ok ? s.locks.value : [];
  const plan = s.plan?.ok ? s.plan.value : null;

  // Column 0: known engines plus the other harnesses with active sessions.
  const engines = [...ENGINES];
  for (const x of sessions) {
    const id = normHarness(x.harness);
    if (id && !engines.some((e) => e.id === id)) engines.push({ id, name: truncate(x.harness, 24) });
  }
  const subs = (s.subagents ?? []).filter((a) => a.state !== "finished");
  const busy = buildNow(s).busy;
  const engIdx = new Map(engines.map((e, i) => [e.id, i]));

  const nodes: MapNode[] = [];
  const edges: MapEdge[] = [];
  const nodeById = new Map<string, MapNode>();
  const add = (n: MapNode): void => {
    nodes.push(n);
    nodeById.set(n.id, n);
  };

  for (const en of engines) {
    const q = engineQuota(s, en.id);
    if (en.id === "antigravity" && s.agy?.error) q.note = engineLines(s)[1].text;
    const model = sessions.find((x) => normHarness(x.harness) === en.id && x.model && x.model !== "?")?.model
      ?? procs.find((p) => p.harness === en.id && p.model)?.model ?? "";
    const isHolder = holder === en.id;
    const state: NodeState = q.exhausted ? "exhausted" : q.remaining === null ? "unknown" : q.remaining < 20 ? "low" : "ok";
    const stateText = { exhausted: "exhausted", low: "low", ok: "ok", unknown: "quota n/a" }[state as "exhausted" | "low" | "ok" | "unknown"];
    const quota = q.remaining === null ? "quota n/a" : `${pct(q.remaining)} remaining`;
    const sub = [quota, isHolder ? "holder" : "", model].filter(Boolean).join(" · ");
    add({
      id: `e:${en.id}`, col: 0, kind: "engine", label: en.name, sub, state,
      title: [`${en.name}: ${stateText}`, quota, isHolder ? `relay holder${relayOk?.reason ? ` (${relayOk.reason})` : ""}` : "",
        model ? `modello ${model}` : "", q.note].filter(Boolean).join("\n"),
      since: isHolder ? relayOk?.since ?? null : null, holder: isHolder,
    });
  }

  // Column 1: active sessions and relay processes, sorted by engine.
  const mid: { n: MapNode; engId: string; eng: number; order: number }[] = [];
  for (const x of sessions) {
    const eng = normHarness(x.harness);
    const n: MapNode = {
      id: `s:${x.id}`, col: 1, kind: "session", label: `${x.harness} ${x.id}`,
      sub: [x.model, x.branch].filter((v) => v && v !== "?").join(" · "), state: "active",
      title: [`Sessione ${x.id} (${x.harness})`, `modello ${x.model}`, x.branch ? `branch ${x.branch}` : "",
        x.heartbeat ? `heartbeat ${formatDuration(s.now - x.heartbeat)} fa` : "heartbeat n/a"].filter(Boolean).join("\n"),
      since: x.started,
    };
    mid.push({ n, engId: eng, eng: engIdx.get(eng) ?? 99, order: 0 });
  }
  for (const a of subs) {
    const n: MapNode = {
      id: `a:${a.id}`, col: 1, kind: "session", label: `sub-agent ${a.task || a.title}`,
      sub: [a.model.replace(/^claude-/, ""), a.state === "quiet" ? "waiting" : a.tool].filter(Boolean).join(" · "), state: "active",
      title: [a.title, `Claude Code sub-agent`, a.model ? `model ${a.model}` : "", a.tool ? `last tool ${a.tool}` : "",
        `last activity ${formatDuration(s.now - a.last)} ago`].filter(Boolean).join("\n"),
      since: a.started,
    };
    mid.push({ n, engId: "claude-code", eng: engIdx.get("claude-code") ?? 99, order: 0 });
  }
  const seenProc = new Set<string>();
  const procId = new Map<number, string>();
  for (const p of procs) {
    const id = seenProc.has(p.harness) ? `p:${p.harness}:${p.pid}` : `p:${p.harness}`;
    seenProc.add(p.harness);
    procId.set(p.pid, id);
    const n: MapNode = {
      id, col: 1, kind: "process", label: `${p.harness} (relay)`,
      sub: [`pid ${p.pid}`, p.model, p.task].filter(Boolean).join(" · "), state: "active",
      title: [`Process launched by the relay (${p.harness})`, `pid ${p.pid}`, p.model ? `model ${p.model}` : "",
        p.task ? `task ${p.task}` : ""].filter(Boolean).join("\n"),
      since: p.since,
    };
    mid.push({ n, engId: p.harness, eng: engIdx.get(p.harness) ?? 99, order: 1 });
  }
  mid.sort((a, b) => a.eng - b.eng || a.order - b.order || (b.n.since ?? 0) - (a.n.since ?? 0) || a.n.id.localeCompare(b.n.id));
  const midIdx = new Map<string, number>();
  mid.forEach((m, i) => {
    add(m.n);
    midIdx.set(m.n.id, i);
    if (engIdx.has(m.engId)) edges.push({ from: `e:${m.engId}`, to: m.n.id, kind: "idle", inferred: false });
  });

  // Column 2: tasks in progress and in review, with their source.
  let stalled = 0;
  const taskNodes: { n: MapNode; rank: number }[] = [];
  const taskEdges: MapEdge[] = [];
  const lockOf = new Map(locks.map((l) => [l.task, l]));
  const tasks: PlanTask[] = plan ? [...plan.inProgress, ...plan.review] : [];
  // Tasks not in progress on main but actually worked on (e.g. Copilot updates the plan only in its worktree):
  // a live process, an active session with branch agent/.../<task>, a lock with an active session.
  const liveWorked = new Set<string>();
  if (plan) {
    const others = [...plan.ready, ...plan.blocked.map((b) => b.task)];
    for (const t of others) {
      const lock = lockOf.get(t.id);
      if (busy.has(t.id)
        || procs.some((p) => p.task === t.id)
        || sessions.some((x) => x.branch.startsWith("agent/") && lastSeg(x.branch) === t.id)
        || (lock && lock.active && nodeById.has(`s:${lock.session}`))) {
        tasks.push(t);
        liveWorked.add(t.id);
      }
    }
  }
  for (const t of tasks) {
    const working = t.state === "in-progress" || liveWorked.has(t.id);
    const kind: MapEdge["kind"] = working ? "work" : "review";
    const lock = lockOf.get(t.id);
    const eng = normHarness(t.harness);
    let from: string | null = null;
    let inferred = false;
    let how = "";
    const agent = subs.find((a) => a.task === t.id);
    if (agent) {
      from = `a:${agent.id}`;
      how = "sub-agent";
    } else if (lock && lock.active && nodeById.has(`s:${lock.session}`)) {
      from = `s:${lock.session}`;
      how = "lock";
    } else {
      const bySession = sessions.find((x) => x.branch.startsWith("agent/") && lastSeg(x.branch) === t.id);
      if (bySession) {
        from = `s:${bySession.id}`;
        how = "branch";
      } else if (procs.some((p) => p.task === t.id)) {
        from = procId.get(procs.find((p) => p.task === t.id)!.pid)!;
        how = "processo";
      } else if (eng && engIdx.has(eng)) {
        const proc = procs.find((p) => p.harness === eng);
        if (proc) from = procId.get(proc.pid)!;
        else if (sessions.some((x) => normHarness(x.harness) === eng)) from = `e:${eng}`;
        if (from) {
          inferred = true;
          how = "plan";
        }
      }
    }
    const eff = s.briefs?.[t.id];
    const isStalled = working && from === null;
    if (isStalled && s.stopped?.[t.id] === undefined) stalled++;
    if (from === null && !working && eng && engIdx.has(eng)) {
      from = `e:${eng}`; // review: the executor is known only from the plan
      inferred = true;
      how = "plan";
    }
    const isStopped = s.stopped?.[t.id] !== undefined;
    const state: NodeState = isStopped ? "stopped" : isStalled ? "stalled" : working ? "working" : "review";
    const stateText = isStopped ? "stopped by the user (agents-relay restart to resume it)"
      : isStalled ? "stalled: nobody is working on it" : working ? "in progress" : "in review";
    const n: MapNode = {
      id: `t:${t.id}`, col: 2, kind: "task", label: t.id,
      sub: [isStopped ? "INTERROTTO" : isStalled ? "FERMO" : working ? "in corso" : "revisione", t.tier, eff ? `Effort ${eff}` : ""].filter(Boolean).join(" · "),
      state,
      title: [`${t.id}: ${stateText}`, truncate(t.description, 200), `tier ${t.tier}`, eff ? `Effort ${eff}` : "",
        liveWorked.has(t.id) ? "still todo in the main plan (updated by whoever works on it in its worktree)" : "",
        t.harness ? `harness ${t.harness}` : "", lock ? `lock ${lock.active ? "active" : "expired"} (${lock.session})` : "no lock",
        how ? `collegamento: ${how}` : ""].filter(Boolean).join("\n"),
      since: lock?.since ?? null, taskId: t.id,
    };
    taskNodes.push({ n, rank: from === null ? 1e6 : (midIdx.get(from) ?? engIdx.get(from.slice(2)) ?? 0) });
    if (from !== null) taskEdges.push({ from, to: n.id, kind, inferred });
  }
  taskNodes.sort((a, b) => a.rank - b.rank || a.n.id.localeCompare(b.n.id));
  for (const x of taskNodes) add(x.n);
  edges.push(...taskEdges);

  // The engine -> session/process edges take their type from the linked tasks.
  for (const e of edges) {
    if (e.kind !== "idle") continue;
    const down = taskEdges.filter((x) => x.from === e.to);
    if (down.some((x) => x.kind === "work")) e.kind = "work";
    else if (down.length) e.kind = "review";
  }

  // Queue: the first elements of the relay strategy that are not already nodes, with the assigned engine or the
  // reason for waiting. Without a strategy (old relay) the collapsed node of ready tasks remains.
  const strategy = relayOk?.strategy ?? null;
  if (strategy) {
    const queue = strategy.filter((x) => !nodeById.has(`t:${x.id}`));
    for (const x of queue.slice(0, QUEUE_MAX)) {
      const dest = x.wait || !x.engine
        ? `waiting: ${truncate(x.reason.replace(/^attesa:\s*/, ""), 60)}`
        : `→ ${x.engine}${x.model ? ` (${truncate(x.model, 18)})` : ""}`;
      add({
        id: `q:${x.id}`, col: 2, kind: "waiting", label: x.id,
        sub: [x.tier, x.effort, dest].filter(Boolean).join(" · "),
        state: s.stopped?.[x.id] !== undefined ? "stopped" : "waiting",
        title: [`${x.id}: queued (${x.stato})`, x.tier ? `tier ${x.tier}` : "", x.effort ? `Effort ${x.effort}` : "",
          x.wait || !x.engine ? `waiting: ${x.reason}` : `assigned to ${x.engine}${x.model ? ` (model ${x.model})` : ""}: ${x.reason}`]
          .filter(Boolean).join("\n"),
        since: null,
      });
      if (!x.wait && x.engine && engIdx.has(x.engine)) {
        edges.push({ from: `e:${x.engine}`, to: `q:${x.id}`, kind: "queue", inferred: false });
      }
    }
    if (queue.length > QUEUE_MAX) {
      const rest = queue.slice(QUEUE_MAX);
      add({
        id: "w:more", col: 2, kind: "waiting", label: `+${rest.length} queued`, sub: "", state: "waiting",
        title: `Other queued tasks:\n${rest.slice(0, 20).map((x) => x.id).join(", ")}${rest.length > 20 ? ", …" : ""}`,
        since: null,
      });
    }
  } else if (plan && plan.ready.some((t) => !nodeById.has(`t:${t.id}`))) {
    const ready = plan.ready.filter((t) => !nodeById.has(`t:${t.id}`));
    const tiers = new Map<string, number>();
    for (const t of ready) tiers.set(t.tier, (tiers.get(t.tier) ?? 0) + 1);
    add({
      id: "w:ready", col: 2, kind: "waiting", label: `${ready.length} ready, waiting`,
      sub: [...tiers].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join(" · "), state: "waiting",
      title: `Ready tasks, not taken:\n${ready.slice(0, 20).map((t) => t.id).join(", ")}${ready.length > 20 ? ", …" : ""}`,
      since: null,
    });
  }
  if (plan && plan.blocked.length) {
    add({
      id: "w:blocked", col: 2, kind: "waiting", label: `${plan.blocked.length} waiting for dependencies`, sub: "", state: "waiting",
      title: `Tasks waiting for dependencies:\n${plan.blocked.slice(0, 20).map((b) => `${b.task.id} (waiting for ${b.waiting.join(", ")})`).join("\n")}`,
      since: null,
    });
  }
  return { nodes, edges, stalled };
}
