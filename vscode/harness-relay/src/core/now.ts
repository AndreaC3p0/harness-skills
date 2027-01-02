// «Who is doing what», in one place: the view, the map, the ready list and the status bar all read it.
import type { Snapshot } from "./collect";
import { truncate } from "./util";

export interface NowRow {
  task: string; // "" if none
  title: string;
  who: string; // engine · model · kind
  detail: string; // last activity or reason
  since: number | null;
  state: "running" | "quiet" | "finished" | "attention";
}

export interface NowModel {
  working: NowRow[];
  attention: NowRow[];
  finished: NowRow[];
  deferred: string[];
  /** Tasks someone is working on: never offered as ready. */
  busy: Set<string>;
}

const ENGINE: Record<string, string> = { "claude-code": "Claude Code", antigravity: "Antigravity", copilot: "Copilot" };
const short = (model: string): string => model.replace(/^claude-/, "");
const join = (...parts: string[]): string => parts.filter(Boolean).join(" · ");
const ago = (sec: number): string => (sec < 60 ? `${Math.max(0, Math.round(sec))} s` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.round(sec / 3600)} h`);

export function buildNow(s: Snapshot): NowModel {
  const plan = s.plan?.ok ? s.plan.value : null;
  const tasks = plan ? [...plan.inProgress, ...plan.review, ...plan.ready, ...plan.blocked.map((b) => b.task)] : [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const describe = (id: string): string => truncate((byId.get(id)?.description ?? "").replace(/[*`]/g, ""), 80);
  const working: NowRow[] = [], attention: NowRow[] = [], finished: NowRow[] = [];
  const busy = new Set<string>();

  for (const a of s.subagents ?? []) {
    const done = a.state === "finished";
    (done ? finished : working).push({
      task: a.task, title: a.title.replace(new RegExp(`^${a.task}\\s*:\\s*`), ""),
      who: join("Claude Code", short(a.model), "sub-agent"),
      detail: done ? `ended ${ago(s.now - a.last)} ago`
        : a.state === "running" ? join(a.tool, `active ${ago(s.now - a.last)} ago`)
          : `${a.tool ? `waiting on ${a.tool}` : "waiting"} for ${ago(s.now - a.last)}`,
      since: a.started, state: a.state,
    });
    if (!done && a.task) busy.add(a.task);
  }
  const procs = (s.procs?.ok ? s.procs.value : []).filter((p) => p.alive);
  for (const p of procs) {
    working.push({
      task: p.task, title: describe(p.task), who: join(ENGINE[p.harness], p.model, "relay process"),
      detail: `pid ${p.pid}`, since: p.since, state: "running",
    });
    if (p.task) busy.add(p.task);
  }
  for (const t of s.testRuns ?? []) {
    working.push({
      task: t.task, title: `tests running (${t.runner})`, who: `in ${t.worktree}`, detail: "",
      since: t.since, state: "running",
    });
  }

  const sessions = new Map((s.sessions?.ok ? s.sessions.value : []).map((x) => [x.id, x]));
  const stale: string[] = [];
  for (const l of s.locks?.ok ? s.locks.value : []) {
    if (!l.active) {
      stale.push(l.task);
      continue;
    }
    if (busy.has(l.task)) continue;
    busy.add(l.task);
    const x = sessions.get(l.session);
    working.push({
      task: l.task, title: describe(l.task), who: join(ENGINE[x?.harness ?? ""] ?? x?.harness ?? "?", short(x?.model ?? ""), "session"),
      detail: "claimed, no agent activity seen", since: l.since, state: "quiet",
    });
  }

  for (const id of Object.keys(s.stopped ?? {})) {
    if (!byId.has(id) || busy.has(id)) continue;
    attention.push({ task: id, title: describe(id), who: "relay", detail: "stopped, not relaunched (see the relay log)", since: null, state: "attention" });
  }
  // Handed to another engine in the plan, and nobody on it.
  for (const t of plan?.ready ?? []) {
    if ((t.harness !== "copilot" && t.harness !== "antigravity") || busy.has(t.id) || s.stopped?.[t.id] !== undefined) continue;
    const run = s.copilotRuns?.[t.id];
    const why = !run ? "not started" : run.denied ? "the last Copilot run was stopped by a denied command" : "the last Copilot run has ended";
    attention.push({
      task: t.id, title: describe(t.id), who: `assigned to ${ENGINE[t.harness]}`, detail: `nobody is working on it: ${why}`,
      since: run?.at ?? null, state: "attention",
    });
  }
  for (const t of plan?.inProgress ?? []) {
    if (busy.has(t.id) || attention.some((r) => r.task === t.id)) continue;
    attention.push({ task: t.id, title: describe(t.id), who: t.harness || "?", detail: "in progress in the plan, nobody is working on it", since: null, state: "attention" });
  }
  if (stale.length) {
    attention.push({
      task: "", title: `Leftover claims of expired sessions: ${stale.map((id) => (byId.has(id) ? id : `${id} (done)`)).join(", ")}`,
      who: "nobody is working on these", detail: "agents-coord gc removes them", since: null, state: "attention",
    });
  }
  const order = (a: NowRow, b: NowRow): number => (a.task || "~").localeCompare(b.task || "~");
  return { working: working.sort(order), attention: attention.sort(order), finished: finished.sort(order), deferred: s.deferred ?? [], busy };
}

export interface EngineLine { name: string; state: "ok" | "low" | "exhausted" | "unknown"; text: string }

export function engineLines(s: Snapshot): EngineLine[] {
  const relay = s.relay?.ok && s.relay.value.kind === "ok" ? s.relay.value.status : null;
  const cu = s.claudeUsage?.ok ? s.claudeUsage.value : null;
  const out: EngineLine[] = [];
  const left = (x: number): string => `${Math.round(x)}%`;
  const grade = (min: number | null): EngineLine["state"] => (min === null ? "unknown" : min <= 0 ? "exhausted" : min < 20 ? "low" : "ok");

  const used = [relay?.claudeUsed5h ?? cu?.used5 ?? null, relay?.claudeUsed7d ?? cu?.used7 ?? null];
  const rem = used.map((u) => (u === null ? null : Math.max(0, 100 - u)));
  const min = rem.filter((x): x is number => x !== null);
  out.push({
    name: "Claude Code", state: grade(min.length ? Math.min(...min) : null),
    text: min.length ? join(rem[0] === null ? "" : `5 h ${left(rem[0])} left`, rem[1] === null ? "" : `week ${left(rem[1])} left`) : "quota n/a",
  });

  const ag = s.agy ?? null;
  if (ag?.error) {
    out.push({
      name: "Antigravity", state: "unknown",
      text: ag.error === "login" ? "sign-in needed: run `agy` in a terminal" : "`agy usage` fails: run `agy`, sign in if asked",
    });
  } else if (ag?.groups.length) {
    const worst = ag.groups.map((g) => g.remaining * 100);
    out.push({
      name: "Antigravity",
      // one exhausted group does not stop the engine
      state: Math.max(...worst) <= 0 ? "exhausted" : Math.min(...worst) < 20 ? "low" : "ok",
      text: join(...ag.groups.map((g) => {
        const label = g.name.replace(/ models?$/i, "");
        if (g.remaining > 0) return `${label} ${left(g.remaining * 100)} left`;
        return `${label} exhausted${g.reset ? ` until ${new Date(g.reset * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" })}` : ""}`;
      })),
    });
  } else out.push({ name: "Antigravity", state: "unknown", text: "quota n/a" });

  const cop = s.copilot?.ok ? s.copilot.value : [];
  const blocked = s.copilotBlocked?.ok ? s.copilotBlocked.value : null;
  const limited = blocked !== null && s.now - blocked.at < 3600;
  out.push({
    name: "Copilot",
    state: limited ? "exhausted" : grade(cop.length ? Math.max(...cop.map((c) => c.remaining * 100)) : null),
    text: limited ? "stopped by a rate limit (429)" : cop.length ? join(...cop.map((c) => `${c.name.replace("Copilot", "").replace(/[() ]/g, "") || "plan"} ${left(c.remaining * 100)} left`)) : "quota n/a",
  });
  return out;
}
