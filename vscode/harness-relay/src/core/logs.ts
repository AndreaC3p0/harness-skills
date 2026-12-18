// Relay session logs: task -> file link from the event log, name validation,
// tail reading and incremental reading. No vscode import.
import * as fs from "node:fs";
import * as path from "node:path";
import { isValidTaskId } from "./util";

export const MAX_LOG_READ = 1024 * 1024; // above 1 MiB only the tail is read
export const EVENTS_TAIL = 2 * 1024 * 1024; // the event log is read from the tail

const LOG_NAME = /^(copilot|agy)-\d+\.log$/;

/** Only `copilot-<ts>.log` and `agy-<ts>.log`: no path separator, no `..`. */
export function isValidLogName(name: unknown): name is string {
  return typeof name === "string" && LOG_NAME.test(name);
}

export interface TaskLog {
  file: string; // validated name
  engine: "copilot" | "antigravity";
  time: string; // ISO time of the event-log line
  model: string;
  pid: number | null;
}

const START = /^(\S+) (Copilot|Antigravity) avviato \((.*)\)/;

/** Sessions started by the relay, from the «Copilot/Antigravity avviato (...)» lines of the event log. */
export function parseStarts(eventsText: string): (TaskLog & { task: string })[] {
  const out: (TaskLog & { task: string })[] = [];
  for (const line of eventsText.split(/\r?\n/)) {
    const m = START.exec(line);
    if (!m) continue;
    const body = m[3];
    const file = /\blog ((?:copilot|agy)-\d+\.log)\b/.exec(body)?.[1];
    const task = /\btask ([0-9A-Za-z_-]+)/.exec(body)?.[1];
    if (!file || !task || !isValidLogName(file) || !isValidTaskId(task)) continue;
    const copilot = m[2] === "Copilot";
    const model = copilot
      ? (/\btask \S+?, (?:omniroute (\S+?)|piano GitHub (\S+?)),/.exec(body)?.slice(1, 3).find(Boolean) ?? "")
      : (/^([^\s,]+)/.exec(body)?.[1] ?? "");
    const pid = /\bpid (\d+)/.exec(body)?.[1];
    out.push({ file, engine: copilot ? "copilot" : "antigravity", time: m[1], model, pid: pid ? Number(pid) : null, task });
  }
  return out;
}

/** Logs that worked on the task, most recent first (the file order is chronological). */
export function taskLogs(eventsText: string, task: string): TaskLog[] {
  if (!isValidTaskId(task)) return [];
  const seen = new Set<string>();
  const out: TaskLog[] = [];
  for (const s of parseStarts(eventsText).reverse()) {
    if (s.task !== task || seen.has(s.file)) continue;
    seen.add(s.file);
    const { task: _t, ...rest } = s;
    out.push(rest);
  }
  return out;
}

/** Number of logs per task, to know whether the map node is clickable. */
export function logCounts(eventsText: string): Record<string, number> {
  const files = new Map<string, Set<string>>();
  for (const s of parseStarts(eventsText)) {
    if (!files.has(s.task)) files.set(s.task, new Set());
    files.get(s.task)!.add(s.file);
  }
  return Object.fromEntries([...files].map(([k, v]) => [k, v.size]));
}

/** Only the event-log lines that mention the task (as a whole word). */
export function eventLinesFor(eventsText: string, task: string): string[] {
  if (!isValidTaskId(task)) return [];
  const rx = new RegExp(`(?<![0-9A-Za-z_-])${task.replace(/[-_]/g, "\\$&")}(?![0-9A-Za-z_-])`);
  return eventsText.split(/\r?\n/).filter((l) => l !== "" && rx.test(l));
}

/**
 * Real path of a log, only if the name is valid and the file is really inside the relay directory
 * (realpath: a symlink that leaves the directory is rejected). null otherwise.
 */
export function safeLogPath(relayDir: string, name: unknown): string | null {
  if (!isValidLogName(name)) return null;
  try {
    const dir = fs.realpathSync(relayDir);
    const file = fs.realpathSync(path.join(dir, name));
    return file.startsWith(dir + path.sep) && fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/** Last `max` bytes of a text file (all of it if smaller); `truncated` if it cut. null if absent. */
export function readTailText(file: string, max = MAX_LOG_READ): { text: string; truncated: boolean } | null {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, max);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, size - len);
    let text = buf.subarray(0, n).toString("utf8");
    if (size > len) text = text.slice(text.indexOf("\n") + 1); // discard the truncated first line
    return { text, truncated: size > len };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Incremental read: the new bytes from `offset`. If the file was truncated it restarts from the beginning. */
export function readFrom(file: string, offset: number, maxChunk = MAX_LOG_READ): { text: string; offset: number; reset: boolean } {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const reset = size < offset;
    let start = reset ? 0 : offset;
    if (size - start > maxChunk) start = size - maxChunk; // a lot of output at once: only the tail
    const len = size - start;
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, start);
    return { text: buf.subarray(0, n).toString("utf8"), offset: start + n, reset };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The session is alive if the pid recorded in the start line still exists and is still the one the
 * relay has in `state.json` (a pid reused by something else, or a later worker, does not count).
 */
export function isSessionLive(stateText: string | null, log: TaskLog, pidAlive: (pid: number) => boolean): boolean {
  if (log.pid === null || !pidAlive(log.pid) || stateText === null) return false;
  try {
    const st = JSON.parse(stateText) as Record<string, unknown>;
    const cur = log.engine === "copilot" ? st.copilot_pid : st.agy_pid;
    return cur === log.pid;
  } catch {
    return false;
  }
}
