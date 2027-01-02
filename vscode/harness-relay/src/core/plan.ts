export type TaskState = "todo" | "in-progress" | "review" | "done";

export interface PlanTask {
  id: string;
  state: TaskState;
  deps: string[];
  tier: string;
  files: string;
  harness: string;
  description: string;
}

export interface PlanSummary {
  counts: Record<TaskState, number>;
  inProgress: PlanTask[];
  review: PlanTask[];
  ready: PlanTask[];
  blocked: { task: PlanTask; waiting: string[] }[];
}

const STATES = ["todo", "in-progress", "review", "done"];
const ID = /^T[0-9A-Za-z_-]{1,32}$/;

function splitCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** Reads the plan table; malformed rows are skipped. */
export function parsePlan(text: string): PlanTask[] {
  const tasks: PlanTask[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const c = splitCells(line);
    if (c.length < 7) continue;
    const [id, state, deps, tier, files, harness] = c;
    if (!ID.test(id) || !STATES.includes(state)) continue;
    tasks.push({
      id,
      state: state as TaskState,
      deps: deps.split(/[\s,]+/).filter((d) => d !== "" && d !== "-"),
      tier,
      files,
      harness: harness === "-" ? "" : harness,
      description: c.slice(6).join("|"),
    });
  }
  return tasks;
}

/** Ids of the rows on hold (`rinviato`/`deferred`): nobody takes them. */
export function parseDeferred(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const [id, state] = splitCells(line);
    if (ID.test(id ?? "") && /^(rinviato|deferred)$/i.test(state ?? "")) out.push(id);
  }
  return out;
}

export function summarizePlan(tasks: PlanTask[]): PlanSummary {
  const state = new Map(tasks.map((t) => [t.id, t.state]));
  const counts: Record<TaskState, number> = { todo: 0, "in-progress": 0, review: 0, done: 0 };
  const sum: PlanSummary = { counts, inProgress: [], review: [], ready: [], blocked: [] };
  for (const t of tasks) {
    counts[t.state]++;
    if (t.state === "in-progress") sum.inProgress.push(t);
    else if (t.state === "review") sum.review.push(t);
    else if (t.state === "todo") {
      const waiting = t.deps.filter((d) => state.get(d) !== "done");
      if (waiting.length === 0) sum.ready.push(t);
      else sum.blocked.push({ task: t, waiting });
    }
  }
  return sum;
}

const BACKTICK_RE = /`([^`]+)`/g;
const NORM_PREFIX = /^ap\//;

function normalizeScope(raw: string): string {
  const s = raw.trim().replace(NORM_PREFIX, "src/agentplatform/").replace(/\/+$/, "");
  return s;
}

/** Extracts the paths/prefixes of competence from the column `File di competenza`. */
export function parseFileScopes(filesCell: string): string[] {
  const cell = filesCell.trim();
  if (!cell || cell === "-") return [];
  const out: string[] = [];
  let m: RegExpExecArray | null;
  BACKTICK_RE.lastIndex = 0;
  while ((m = BACKTICK_RE.exec(cell)) !== null) {
    const p = normalizeScope(m[1]);
    if (p && p !== "test" && p !== "-" && !p.includes(" ") && !out.includes(p)) out.push(p);
  }
  if (out.length > 0) return out;
  for (const part of cell.split(",")) {
    const clean = normalizeScope(part.replace(/\([^)]*\)/g, ""));
    if (clean && clean !== "test" && clean !== "-" && !out.includes(clean)) out.push(clean);
  }
  return out;
}

/** True if two lists of paths/prefixes can touch the same files. */
export function filesConflict(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  for (const x of a) {
    for (const y of b) {
      if (x === y || x.startsWith(y + "/") || y.startsWith(x + "/")) return true;
    }
  }
  return false;
}

export interface ReadyParallelInfo {
  task: PlanTask;
  conflictsWith: string[];
  parallelizable: boolean;
}

/** For each ready task, lists the file conflicts with the already active tasks (`in-progress`/`review`, including the `Da rivedere` branches). */
export function parallelReady(summary: PlanSummary, reviewIds?: ReadonlySet<string>): ReadyParallelInfo[] {
  const active = [
    ...summary.inProgress,
    ...summary.review,
    ...summary.ready.filter((t) => reviewIds?.has(t.id)),
  ].map((t) => ({ id: t.id, scopes: parseFileScopes(t.files) }));
  return summary.ready
    .filter((task) => !reviewIds?.has(task.id))
    .map((task) => {
      const scopes = parseFileScopes(task.files);
      const conflictsWith = active.filter((a) => filesConflict(scopes, a.scopes)).map((a) => a.id);
      return { task, conflictsWith, parallelizable: conflictsWith.length === 0 };
    });
}

/** Greedy maximal subset of ready tasks with no conflicts among themselves or with the active tasks. */
export function disjointParallelBatch(summary: PlanSummary, reviewIds?: ReadonlySet<string>): PlanTask[] {
  const chosen: { task: PlanTask; scopes: string[] }[] = [];
  for (const info of parallelReady(summary, reviewIds)) {
    if (!info.parallelizable) continue;
    const scopes = parseFileScopes(info.task.files);
    if (chosen.some((c) => filesConflict(scopes, c.scopes))) continue;
    chosen.push({ task: info.task, scopes });
  }
  return chosen.map((c) => c.task);
}
