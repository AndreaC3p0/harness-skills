// Claude Code sub-agents: they register nothing in agents-coord, so they are read from their transcripts.
// Untrusted data, metadata only: description, model, tool name and timestamps. Message content is never kept.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { truncate } from "./util";

export interface SubAgent {
  id: string;
  task: string; // "" if the description names no task
  title: string;
  model: string;
  tool: string; // last tool called, "" if unknown
  started: number | null;
  last: number; // epoch of the last transcript write
  state: "running" | "quiet" | "finished";
}

const RECENT = 30 * 60; // older transcripts are history
const QUIET = 90; // no writes: waiting on a long command or on the model
const TAIL = 256 * 1024;

/** Folder that Claude Code uses for a project directory. */
export function projectDir(repo: string): string {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  return path.join(base, "projects", repo.replace(/[^A-Za-z0-9]/g, "-"));
}

function list(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function read(file: string, fromEnd: number): string {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, fromEnd);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, size - len);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const NAME = /^[A-Za-z0-9_.:-]{1,60}$/;
const safe = (v: unknown): string => (typeof v === "string" && NAME.test(v) ? v : "");

/** Last model and tool name in a transcript tail; `handedBack` if the agent delivered its result. */
export function parseTail(text: string): { model: string; tool: string; ended: boolean } {
  let model = "", tool = "", ended: boolean | null = null;
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0 && (model === "" || tool === "" || ended === null); i--) {
    let o: { type?: unknown; message?: { model?: unknown; stop_reason?: unknown; content?: unknown } };
    try {
      o = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (o?.type !== "assistant" && o?.type !== "user") continue;
    const m = o.message ?? {};
    const calls = Array.isArray(m.content)
      ? m.content.filter((c) => c && c.type === "tool_use").map((c) => safe(c.name)).filter(Boolean)
      : [];
    if (o.type === "assistant") {
      model ||= safe(m.model);
      tool ||= calls[calls.length - 1] ?? "";
      if (ended === null) ended = m.stop_reason === "end_turn" || calls.includes("SubagentHandback");
    } else if (ended === null && typeof m.content === "string") {
      ended = false; // a new instruction: resumed
    }
  }
  return { model, tool, ended: ended === true };
}

export function collectSubagents(repos: string[], nowSec: number): SubAgent[] {
  const out: SubAgent[] = [];
  const seen = new Set<string>();
  for (const repo of new Set(repos)) {
    const dir = projectDir(repo);
    for (const session of list(dir)) {
      const sub = path.join(dir, session, "subagents");
      for (const name of list(sub)) {
        const m = /^agent-([A-Za-z0-9_-]{1,64})\.jsonl$/.exec(name);
        if (!m || seen.has(m[1])) continue;
        let st: fs.Stats;
        try {
          st = fs.statSync(path.join(sub, name));
        } catch {
          continue;
        }
        const last = st.mtimeMs / 1000;
        if (nowSec - last > RECENT) continue;
        seen.add(m[1]);
        const metaFile = path.join(sub, `agent-${m[1]}.meta.json`);
        let meta: Record<string, unknown> = {};
        let metaAt = 0;
        try {
          metaAt = fs.statSync(metaFile).mtimeMs / 1000;
          const parsed: unknown = JSON.parse(read(metaFile, 64 * 1024));
          if (typeof parsed === "object" && parsed !== null) meta = parsed as Record<string, unknown>;
        } catch { /* no metadata: the transcript alone */ }
        const tail = parseTail(read(path.join(sub, name), TAIL));
        const title = typeof meta.description === "string" ? truncate(meta.description.replace(/\s+/g, " "), 80) : "sub-agent";
        // `finished` stays in the metadata when an agent is resumed: later writes win.
        const finished = tail.ended || meta.stoppedByUser === true || (meta.finished === true && last <= metaAt + 5);
        out.push({
          id: m[1], task: /\bT\d{2,6}[a-z]?\b/.exec(title)?.[0] ?? "", title,
          model: tail.model || safe(meta.model), tool: tail.tool,
          started: st.birthtimeMs > 0 ? st.birthtimeMs / 1000 : null, last,
          state: finished ? "finished" : nowSec - last > QUIET ? "quiet" : "running",
        });
      }
    }
  }
  return out.sort((a, b) => a.task.localeCompare(b.task) || (a.started ?? 0) - (b.started ?? 0));
}
