// Asynchronous usage collection from local sources, with an incremental per-file cache (size and mtime).
// Claude Code: *.jsonl transcripts read in streaming; Copilot: final summary of its logs;
// Antigravity: only the remaining quota (the logs have no tokens).
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readTailText } from "./logs";
import {
  aggregate, AgyGroup, copilotModels, dayOf, dayOfLogName, parseAgyGroups, parseClaudeLine,
  parseCopilotTokens, total, UsageEntry, UsageReport,
} from "./usage";

interface FileCache {
  size: number;
  mtimeMs: number;
  offset: number; // end of the last complete line read
  entries: UsageEntry[];
}
const claudeCache = new Map<string, FileCache>();
const copilotCache = new Map<string, { size: number; mtimeMs: number; model: string; entry: UsageEntry | null }>();

const CHUNK = 1024 * 1024;
const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Reads the complete lines from `start`, without keeping the file in memory; returns the final offset. */
async function scanLines(file: string, start: number, onLine: (buf: Buffer) => void): Promise<number> {
  const fh = await fs.promises.open(file, "r");
  try {
    let pos = start;
    let rest: Buffer = Buffer.alloc(0);
    const chunk = Buffer.alloc(CHUNK);
    for (;;) {
      const { bytesRead } = await fh.read(chunk, 0, CHUNK, pos);
      if (bytesRead === 0) break;
      pos += bytesRead;
      const buf = rest.length ? Buffer.concat([rest, chunk.subarray(0, bytesRead)]) : Buffer.from(chunk.subarray(0, bytesRead));
      let from = 0;
      for (let nl = buf.indexOf(10, from); nl !== -1; nl = buf.indexOf(10, from)) {
        onLine(buf.subarray(from, nl));
        from = nl + 1;
      }
      rest = buf.subarray(from);
      await tick(); // does not block the extension
    }
    return pos - rest.length;
  } finally {
    await fh.close();
  }
}

async function listJsonl(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    let ents: fs.Dirent[];
    try {
      ents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p); // symlinks are not followed
      else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  await walk(root);
  return out;
}

/** Usage entries of all transcripts under `root` (recursive, includes subagents/). */
export async function collectClaude(root: string): Promise<{ entries: UsageEntry[]; files: number }> {
  const files = await listJsonl(root);
  const live = new Set(files);
  for (const k of claudeCache.keys()) if (!live.has(k)) claudeCache.delete(k);
  const all: UsageEntry[] = [];
  for (const f of files) {
    let st: fs.Stats;
    try {
      st = await fs.promises.stat(f);
    } catch {
      continue;
    }
    let c = claudeCache.get(f);
    if (!c || st.size < c.size) c = { size: 0, mtimeMs: 0, offset: 0, entries: [] };
    if (st.size !== c.size || st.mtimeMs !== c.mtimeMs) {
      const entries = c.entries;
      try {
        const offset = await scanLines(f, c.offset, (b) => {
          if (!b.includes('"usage"')) return;
          const e = parseClaudeLine(b.toString("utf8"));
          if (e) entries.push(e);
        });
        c = { size: st.size, mtimeMs: st.mtimeMs, offset, entries };
        claudeCache.set(f, c);
      } catch {
        continue; // file vanished or unreadable: ignored
      }
    }
    all.push(...c.entries);
  }
  return { entries: all, files: files.length };
}

const TAIL = 256 * 1024;

/** Usage of the Copilot logs in the given relay directories (the summary is at the end of the log). */
export async function collectCopilot(relayDirs: string[]): Promise<UsageEntry[]> {
  const out: UsageEntry[] = [];
  for (const dir of relayDirs) {
    let names: string[];
    let events = "";
    try {
      names = (await fs.promises.readdir(dir)).filter((n) => /^copilot-\d+\.log$/.test(n));
      if (!names.length) continue;
      events = readTailText(path.join(dir, "log"), 2 * 1024 * 1024)?.text ?? "";
    } catch {
      continue;
    }
    const models = copilotModels(events);
    for (const n of names) {
      const f = path.join(dir, n);
      try {
        const st = await fs.promises.stat(f);
        const model = models.get(n) ?? "copilot (modello n/a)";
        let c = copilotCache.get(f);
        if (!c || c.size !== st.size || c.mtimeMs !== st.mtimeMs || c.model !== model) {
          const tok = parseCopilotTokens(readTailText(f, TAIL)?.text ?? "");
          const day = dayOfLogName(n);
          c = { size: st.size, mtimeMs: st.mtimeMs, model, entry: tok && day ? { ...tok, model, day, key: null } : null };
          copilotCache.set(f, c);
        }
        if (c.entry) out.push(c.entry);
      } catch {
        /* log illeggibile: ignorato */
      }
    }
  }
  return out;
}

export interface UsageData {
  at: number; // epoch secondi
  report: UsageReport;
  agy: AgyGroup[];
  sources: { claudeFiles: number; claudeEntries: number; copilotLogs: number };
  ms: number;
}

export interface UsageOpts {
  claudeRoot?: string;
  relayDirs: string[];
  agyFile?: string;
  now?: number; // epoch secondi
}

export async function collectUsage(o: UsageOpts): Promise<UsageData> {
  const t0 = Date.now();
  const home = os.homedir();
  const now = o.now ?? Date.now() / 1000;
  const claude = await collectClaude(o.claudeRoot ?? path.join(home, ".claude", "projects"));
  const copilot = await collectCopilot(o.relayDirs);
  let agy: AgyGroup[] = [];
  try {
    agy = parseAgyGroups(await fs.promises.readFile(o.agyFile ?? path.join(home, ".local", "state", "agents-relay", "usage-agy.json"), "utf8"));
  } catch { /* absent */ }
  const report = aggregate([...claude.entries, ...copilot], dayOf(now)!);
  return {
    at: now, report, agy,
    sources: { claudeFiles: claude.files, claudeEntries: claude.entries.length, copilotLogs: copilot.filter((e) => total(e) > 0).length },
    ms: Date.now() - t0,
  };
}

/** Relay directories of the known repositories: the observed one plus those listed by agents-relay. */
export function knownRelayDirs(observedCommon: string | null): string[] {
  const dirs = new Set<string>();
  if (observedCommon) dirs.add(path.join(observedCommon, "agents", "relay"));
  try {
    const txt = fs.readFileSync(path.join(os.homedir(), ".local", "state", "agents-relay", "repos"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const r = line.trim();
      if (r && path.isAbsolute(r)) dirs.add(path.join(r, ".git", "agents", "relay"));
    }
  } catch { /* no list */ }
  return [...dirs];
}
