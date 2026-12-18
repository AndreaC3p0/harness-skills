// Task map model: phases, effort, dependency levels, critical path.
// Pure functions, no vscode import. The plan text is untrusted data: no HTML is produced here.
import { parsePlan, PlanTask, TaskState } from "./plan";

export type Effort = "S" | "M" | "L" | "?";
export type Kind = "done" | "in-progress" | "review" | "ready" | "blocked";

/** Effort weight for the critical path (arbitrary but declared points: S=1, M=2, L=4, n/a=2). */
export const EFFORT_WEIGHT: Record<Effort, number> = { S: 1, M: 2, L: 4, "?": 2 };
export const EFFORTS: Effort[] = ["S", "M", "L", "?"];
/** Maximum size of a block of the inferred «Extensions» phase. */
export const EXT_BLOCK = 25;

export interface PhaseDef { id: string; name: string; from: string; to: string }

export interface MapTask {
  id: string;
  state: TaskState;
  kind: Kind;
  /** Dependencies present in the plan (no duplicates). */
  deps: string[];
  /** Dependencies cited but absent from the plan. */
  missing: string[];
  /** Dependencies that close a cycle: ignored for levels and critical path. */
  cycleDeps: string[];
  tier: string;
  effort: Effort;
  effortDeduced: boolean;
  harness: string;
  description: string;
  phase: string;
  level: number;
}

export interface PhaseInfo {
  id: string;
  name: string;
  /** Declared range («T001–T003») or description of the rule for inferred phases. */
  range: string;
  derived: boolean;
  total: number;
  done: number;
  active: number;
  remaining: Record<Effort, number>;
  remainingWeight: number;
  status: "completata" | "in corso" | "da iniziare" | "vuota";
}

export interface TaskMapModel {
  tasks: MapTask[];
  phases: PhaseInfo[];
  hasPhasesSection: boolean;
  edges: { from: string; to: string; cycle: boolean }[];
  critical: string[];
  criticalWeight: number;
  effort: Record<Effort, { total: number; remaining: number; deduced: number }>;
  duplicates: string[];
}

/** Legge `Effort: S|M|L` from the description (also `**Effort: M**` or `**Effort**: M`); null if absent or with a different value. */
export function parseEffort(description: string): Effort | null {
  const m = /effort\**\s*:\s*\**\s*([SML])(?![A-Za-z0-9_À-ɏ])/i.exec(description);
  return m ? (m[1].toUpperCase() as Effort) : null;
}

/** Effort inferred from the tier: veloce→S, standard→M, frontier→L, other→n/a. */
export function deduceEffort(tier: string): Effort {
  const t = tier.trim().toLowerCase();
  return t === "veloce" ? "S" : t === "standard" ? "M" : t === "frontier" ? "L" : "?";
}

interface Key { n: number; s: string }
function idKey(id: string): Key | null {
  const m = /^T(\d+)(.*)$/.exec(id);
  return m ? { n: parseInt(m[1], 10), s: m[2] } : null;
}
function cmpKey(a: Key, b: Key): number {
  return a.n - b.n || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0);
}
/** Natural order of ids: by number, then suffix (T144 < T144a), then non-numeric ones by text. */
export function cmpIds(a: string, b: string): number {
  const ka = idKey(a), kb = idKey(b);
  if (ka && kb) return cmpKey(ka, kb) || (a < b ? -1 : a > b ? 1 : 0);
  if (ka) return -1;
  if (kb) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Entries of the «## Fasi» section: `**F0 Fondamenta** (T001–T003)`. Empty if the section is missing or has no valid entries. */
export function parsePhases(text: string): PhaseDef[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Fasi\b/i.test(l.trim()));
  if (start < 0) return [];
  const body: string[] = [];
  for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) body.push(lines[i]);
  const re = /\*\*\s*([A-Za-z][A-Za-z0-9_]{0,15})\s+([^*]{1,80}?)\s*\*\*\s*\(\s*(T[0-9A-Za-z_]{1,32})\s*[–—-]\s*(T[0-9A-Za-z_]{1,32})\s*\)/g;
  const out: PhaseDef[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  const joined = body.join("\n");
  while ((m = re.exec(joined)) !== null) {
    const [, id, name, from, to] = m;
    const kf = idKey(from), kt = idKey(to);
    if (!kf || !kt || cmpKey(kf, kt) > 0 || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: name.replace(/\s+/g, " "), from, to });
  }
  return out;
}

function inRange(id: string, d: PhaseDef): boolean {
  const k = idKey(id), kf = idKey(d.from), kt = idKey(d.to);
  if (!k || !kf || !kt) return false;
  if (cmpKey(k, kf) < 0) return false;
  // An endpoint without a suffix also includes the variants (T003 includes T003b).
  return kt.s === "" ? k.n <= kt.n : cmpKey(k, kt) <= 0;
}

export interface Levels {
  level: Map<string, number>;
  /** `dependency>task` edges that close a cycle. */
  cycleEdges: Set<string>;
  /** Topological order (with cycles broken). */
  order: string[];
}

/** Levels by dependency depth (Kahn). Cycles are broken at the first remaining task: no error, edges reported. */
export function levelize(ids: string[], deps: Map<string, string[]>): Levels {
  const present = new Set(ids);
  const indeg = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const id of ids) {
    const ds = [...new Set(deps.get(id) ?? [])].filter((d) => present.has(d));
    indeg.set(id, ds.length);
    for (const d of ds) {
      let l = dependents.get(d);
      if (!l) dependents.set(d, (l = []));
      l.push(id);
    }
  }
  const level = new Map<string, number>();
  const cycleEdges = new Set<string>();
  const order: string[] = [];
  const done = new Set<string>();
  const queue: string[] = ids.filter((i) => indeg.get(i) === 0);
  let qi = 0, scan = 0;
  const finish = (id: string): void => {
    let lv = 0;
    for (const d of new Set(deps.get(id) ?? [])) {
      if (!present.has(d)) continue;
      if (done.has(d)) lv = Math.max(lv, (level.get(d) ?? 0) + 1);
      else cycleEdges.add(`${d}>${id}`);
    }
    level.set(id, lv);
    done.add(id);
    order.push(id);
    for (const n of dependents.get(id) ?? []) {
      if (done.has(n)) continue;
      const v = (indeg.get(n) ?? 0) - 1;
      indeg.set(n, v);
      if (v === 0) queue.push(n);
    }
  };
  while (done.size < ids.length) {
    if (qi < queue.length) {
      const id = queue[qi++];
      if (!done.has(id)) finish(id);
      continue;
    }
    while (scan < ids.length && done.has(ids[scan])) scan++;
    if (scan >= ids.length) break;
    finish(ids[scan]); // cycle: the first remaining task is forced
  }
  return { level, cycleEdges, order };
}

/** Maximum-weight path among the uncompleted tasks (non-cyclic dependencies only). */
export function criticalPath(tasks: MapTask[], lv: Levels): { path: string[]; weight: number } {
  const open = new Map(tasks.filter((t) => t.kind !== "done").map((t) => [t.id, t]));
  const dp = new Map<string, number>();
  const pred = new Map<string, string>();
  let best: string | null = null;
  for (const id of lv.order) {
    const t = open.get(id);
    if (!t) continue;
    let from = 0, p: string | undefined;
    for (const d of t.deps) {
      if (!open.has(d) || lv.cycleEdges.has(`${d}>${id}`)) continue;
      const v = dp.get(d);
      if (v !== undefined && v > from) { from = v; p = d; }
    }
    const w = from + EFFORT_WEIGHT[t.effort];
    dp.set(id, w);
    if (p) pred.set(id, p);
    if (best === null || w > (dp.get(best) ?? 0)) best = id;
  }
  const path: string[] = [];
  for (let c: string | undefined = best ?? undefined; c; c = pred.get(c)) path.push(c);
  return { path: path.reverse(), weight: best ? dp.get(best) ?? 0 : 0 };
}

function emptyRem(): Record<Effort, number> { return { S: 0, M: 0, L: 0, "?": 0 }; }

/** Builds the model from the text of PLAN.md. */
export function buildTaskMap(planText: string): TaskMapModel {
  const parsed = parsePlan(planText);
  const defs = parsePhases(planText);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const base: PlanTask[] = [];
  for (const t of parsed) {
    if (seen.has(t.id)) { duplicates.push(t.id); continue; }
    seen.add(t.id);
    base.push(t);
  }
  base.sort((a, b) => cmpIds(a.id, b.id));
  const byId = new Map(base.map((t) => [t.id, t]));
  const deps = new Map<string, string[]>();
  for (const t of base) deps.set(t.id, [...new Set(t.deps)].filter((d) => byId.has(d)));
  const ids = base.map((t) => t.id);
  const lv = levelize(ids, deps);

  // Phases: declared ranges, then «Extensions» inferred in blocks of EXT_BLOCK; without a section everything goes in «Plan».
  const phaseOf = new Map<string, string>();
  const phases: PhaseInfo[] = [];
  const mk = (id: string, name: string, range: string, derived: boolean): PhaseInfo => ({
    id, name, range, derived, total: 0, done: 0, active: 0, remaining: emptyRem(), remainingWeight: 0, status: "vuota",
  });
  if (defs.length === 0) {
    phases.push(mk("P", "Plan", "no «Fasi» section: all tasks in a single phase", true));
    for (const id of ids) phaseOf.set(id, "P");
  } else {
    for (const d of defs) phases.push(mk(d.id, d.name, `${d.from}–${d.to}`, false));
    const rest: string[] = [];
    for (const id of ids) {
      const d = defs.find((x) => inRange(id, x));
      if (d) phaseOf.set(id, d.id);
      else rest.push(id);
    }
    const blocks = Math.ceil(rest.length / EXT_BLOCK);
    for (let b = 0; b < blocks; b++) {
      const chunk = rest.slice(b * EXT_BLOCK, (b + 1) * EXT_BLOCK);
      const pid = `X${b + 1}`;
      phases.push(mk(pid, blocks === 1 ? "Extensions" : `Extensions ${b + 1}`,
        `outside the declared phases, block of ${EXT_BLOCK} tasks by order number: ${chunk[0]}–${chunk[chunk.length - 1]}`, true));
      for (const id of chunk) phaseOf.set(id, pid);
    }
  }

  const tasks: MapTask[] = base.map((t) => {
    const ds = deps.get(t.id) ?? [];
    const missing = [...new Set(t.deps)].filter((d) => !byId.has(d));
    const waiting = [...new Set(t.deps)].some((d) => byId.get(d)?.state !== "done");
    const kind: Kind = t.state === "todo" ? (waiting ? "blocked" : "ready") : t.state;
    const eff = parseEffort(t.description);
    const tier = t.tier.trim().toLowerCase();
    return {
      id: t.id, state: t.state, kind, deps: ds, missing,
      cycleDeps: ds.filter((d) => lv.cycleEdges.has(`${d}>${t.id}`)),
      tier, effort: eff ?? deduceEffort(tier), effortDeduced: eff === null,
      harness: t.harness, description: t.description,
      phase: phaseOf.get(t.id) ?? phases[0].id, level: lv.level.get(t.id) ?? 0,
    };
  });

  const effort = { S: { total: 0, remaining: 0, deduced: 0 }, M: { total: 0, remaining: 0, deduced: 0 },
    L: { total: 0, remaining: 0, deduced: 0 }, "?": { total: 0, remaining: 0, deduced: 0 } };
  const ph = new Map(phases.map((p) => [p.id, p]));
  for (const t of tasks) {
    const p = ph.get(t.phase)!;
    p.total++;
    effort[t.effort].total++;
    if (t.effortDeduced) effort[t.effort].deduced++;
    if (t.kind === "done") { p.done++; continue; }
    if (t.kind === "in-progress" || t.kind === "review") p.active++;
    p.remaining[t.effort]++;
    p.remainingWeight += EFFORT_WEIGHT[t.effort];
    effort[t.effort].remaining++;
  }
  for (const p of phases) {
    p.status = p.total === 0 ? "vuota" : p.done === p.total ? "completata" : p.done > 0 || p.active > 0 ? "in corso" : "da iniziare";
  }
  const edges: TaskMapModel["edges"] = [];
  for (const t of tasks) for (const d of t.deps) edges.push({ from: d, to: t.id, cycle: lv.cycleEdges.has(`${d}>${t.id}`) });
  const crit = criticalPath(tasks, lv);
  return {
    tasks, phases, hasPhasesSection: defs.length > 0, edges, critical: crit.path, criticalWeight: crit.weight, effort, duplicates,
  };
}
