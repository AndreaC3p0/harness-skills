// Raccolta dei dati: solo lettura di file locali e un comando fisso via execFile.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { copilotRateLimited, lastLogLines, LogLine, parseEffort } from "./log";
import { EVENTS_TAIL, logCounts, readTailText } from "./logs";
import { parsePlan, PlanSummary, summarizePlan } from "./plan";
import { parseQuotaSign, QuotaSign } from "./quota";
import {
  classifySharing, isValidRemoteName, LsRemote, otherAuthors, OtherAuthor, parseGitLog,
  parseLsRemote, parseMaintainers, parseRemoteBranches, parseRemotes, Remote, RemoteBranch, Sharing,
} from "./remote";
import {
  ClaudeUsage,
  parseClaudeUsage,
  parseCopilotUsage,
  parseRelayOutput,
  parseRelayProcs,
  parseStopped,
  RelayParse,
  RelayProc,
} from "./relay";
import { isSessionActive, parseSession, processExists, Session } from "./sessions";
import { fail, isValidTaskId, ok, Result } from "./util";

const MAX_READ = 1024 * 1024;

export interface SessionInfo extends Session {
  active: boolean;
}
export interface LockInfo {
  task: string;
  session: string;
  active: boolean;
  since: number | null; // data di modifica del file di lock
}

export interface RemoteInfo {
  sharing: Sharing;
  maintainers: string[];
  remotes: Remote[];
  authors: OtherAuthor[];
  branches: RemoteBranch[];
  lastFetch: number | null; // epoch, null se mai
}

export type RemoteCheck = { at: number; remote: string; result: Result<LsRemote> };

export interface Snapshot {
  now: number;
  top: string | null;
  common: string | null;
  relay: Result<RelayParse>;
  procs: Result<RelayProc[]>; // processi lanciati dal relay (state.json)
  claudeUsage: Result<ClaudeUsage | null>;
  copilot: Result<{ name: string; remaining: number }[]>;
  copilotBlocked: Result<{ at: number; log: string } | null>; // ultima esecuzione fermata da un 429
  sessions: Result<SessionInfo[]>;
  locks: Result<LockInfo[]>;
  mergeLock: Result<LockInfo | null>;
  quotaSigns: Result<QuotaSign[]>;
  plan: Result<PlanSummary>;
  briefs: Record<string, string>; // task -> effort ("" se il brief non ha Effort)
  logs: Record<string, number>; // task -> numero di log di sessioni che l'hanno lavorato
  stopped: Record<string, number>; // task interrotti dall'utente (agents-relay stop) -> epoch
  log: Result<LogLine[]>;
  rulesVersion: Result<string>;
  remote: Result<RemoteInfo>;
}

/** Legge un file di testo, al massimo 1 MB; null se assente. */
export function readSmall(file: string): string | null {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(MAX_READ);
    const n = fs.readSync(fd, buf, 0, MAX_READ, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function run(cmd: string, args: string[], cwd: string): Promise<{ stdout: string; stderr: string; failed: boolean; code?: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: 10_000, maxBuffer: 256 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({
        stdout,
        stderr,
        failed: err !== null,
        code: err ? String((err as NodeJS.ErrnoException).code ?? "") : undefined,
      });
    });
  });
}

/** Ultimi `bytes` byte di un file di testo; null se assente. */
function readTail(file: string, bytes: number): string | null {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, size - len);
    return buf.subarray(0, n).toString("utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function listDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

export async function collect(repoDir: string, nowSec = Date.now() / 1000): Promise<Snapshot> {
  const home = os.homedir();
  const stateRelay = path.join(home, ".local", "state", "agents-relay");
  const xdgState = process.env.XDG_STATE_HOME || path.join(home, ".local", "state");
  const ttl = Number(process.env.AGENTS_TTL) > 0 ? Number(process.env.AGENTS_TTL) : 1800;

  const snap: Snapshot = {
    now: nowSec, top: null, common: null,
    relay: fail("repository non trovato"), procs: fail("repository non trovato"),
    claudeUsage: fail("repository non trovato"),
    copilot: fail("n/d"), copilotBlocked: fail("repository non trovato"), sessions: fail("repository non trovato"),
    locks: fail("repository non trovato"), mergeLock: fail("repository non trovato"),
    quotaSigns: fail("n/d"), plan: fail("repository non trovato"), briefs: {}, logs: {}, stopped: {},
    log: fail("repository non trovato"), rulesVersion: fail("n/d"), remote: fail("repository non trovato"),
  };

  // Fonti indipendenti dal repository.
  snap.claudeUsage = tryRead(() => {
    const t = readSmall(path.join(stateRelay, "usage-claude-cli.json"));
    return t === null ? null : parseClaudeUsage(t);
  });
  snap.copilot = tryRead(() => {
    const out: { name: string; remaining: number }[] = [];
    for (const [name, file] of [["Copilot", "usage-copilot.json"], ["Copilot (OmniRoute)", "usage-copilot-omni.json"]]) {
      const t = readSmall(path.join(stateRelay, file));
      const u = t === null ? null : parseCopilotUsage(t);
      if (u) out.push({ name, remaining: u.remaining });
    }
    return out;
  });
  snap.quotaSigns = tryRead(() => {
    const dir = path.join(xdgState, "harness-skills", "quota");
    const out: QuotaSign[] = [];
    for (const name of listDir(dir)) {
      const t = readSmall(path.join(dir, name));
      const q = t === null ? null : parseQuotaSign(name, t, nowSec);
      if (q) out.push(q);
    }
    return out.sort((a, b) => a.until - b.until);
  });
  snap.rulesVersion = tryRead(() => {
    const t = readSmall(path.join(home, ".local", "share", "harness-skills", "VERSION"));
    if (t === null) throw new Error("file assente");
    return t.trim();
  });

  if (!repoDir) return snap;
  const top = await run("git", ["rev-parse", "--show-toplevel"], repoDir);
  const comm = await run("git", ["rev-parse", "--git-common-dir"], repoDir);
  if (top.failed || comm.failed) return snap;
  snap.top = top.stdout.trim();
  snap.common = path.resolve(snap.top, comm.stdout.trim());
  const S = path.join(snap.common, "agents");
  const topDir = snap.top;

  const r = await run("agents-relay", ["status", "--json"], topDir);
  if (r.failed && r.code === "ENOENT") snap.relay = fail("agents-relay non trovato");
  else snap.relay = ok(parseRelayOutput(r.stdout, r.stderr, r.failed));

  snap.procs = tryRead(() => {
    const t = readSmall(path.join(S, "relay", "state.json"));
    return t === null ? [] : parseRelayProcs(t, processExists);
  });
  try {
    const t = readSmall(path.join(S, "relay", "state.json"));
    if (t !== null) snap.stopped = parseStopped(t);
  } catch { /* stato illeggibile: nessun task interrotto noto */ }
  try {
    snap.logs = logCounts(readTailText(path.join(S, "relay", "log"), EVENTS_TAIL)?.text ?? "");
  } catch { /* log eventi illeggibile */ }

  const sessionMap = new Map<string, SessionInfo>();
  snap.sessions = tryRead(() => {
    const dir = path.join(S, "sessions");
    const out: SessionInfo[] = [];
    for (const id of listDir(dir)) {
      if (!/^[0-9A-Za-z_.-]{1,64}$/.test(id)) continue;
      const t = readSmall(path.join(dir, id));
      if (t === null) continue;
      const s = parseSession(id, t);
      const info = { ...s, active: isSessionActive(s, nowSec, ttl, processExists) };
      sessionMap.set(id, info);
      out.push(info);
    }
    return out.sort((a, b) => (b.heartbeat ?? 0) - (a.heartbeat ?? 0));
  });

  snap.remote = await collectRemote(topDir, snap.common);

  const lockInfo = (task: string, file: string): LockInfo | null => {
    const t = readSmall(file);
    if (t === null) return null;
    const session = t.trim().split(/\s+/)[0] ?? "";
    let since: number | null = null;
    try {
      since = fs.statSync(file).mtimeMs / 1000;
    } catch { /* lock sparito nel frattempo */ }
    return { task, session, active: sessionMap.get(session)?.active ?? false, since };
  };
  snap.locks = tryRead(() => {
    const dir = path.join(S, "locks");
    const out: LockInfo[] = [];
    for (const task of listDir(dir)) {
      if (!/^[0-9A-Za-z_.-]{1,64}$/.test(task)) continue;
      const l = lockInfo(task, path.join(dir, task));
      if (l) out.push(l);
    }
    return out.sort((a, b) => a.task.localeCompare(b.task));
  });
  snap.mergeLock = tryRead(() => lockInfo("merge", path.join(S, "merge.lock")));

  snap.plan = tryRead(() => {
    const t = readSmall(path.join(topDir, ".agents", "PLAN.md"));
    if (t === null) throw new Error("PLAN.md assente");
    return summarizePlan(parsePlan(t));
  });
  if (snap.plan.ok) {
    const p = snap.plan.value;
    const shown = [...p.inProgress, ...p.review, ...p.ready, ...p.blocked.map((b) => b.task)];
    for (const t of shown) {
      if (!isValidTaskId(t.id)) continue;
      try {
        const b = readSmall(path.join(S, "relay", "tasks", `${t.id}.md`));
        if (b !== null) snap.briefs[t.id] = parseEffort(b) ?? "";
      } catch {
        /* brief illeggibile: ignorato */
      }
    }
  }

  snap.log = tryRead(() => {
    const t = readSmall(path.join(S, "relay", "log"));
    return t === null ? [] : lastLogLines(t, 15);
  });
  snap.copilotBlocked = tryRead(() => {
    const dir = path.join(S, "relay");
    const logs = listDir(dir)
      .filter((n) => /^copilot-[0-9]{1,20}\.log$/.test(n))
      .map((n) => ({ n, m: fs.statSync(path.join(dir, n)).mtimeMs / 1000 }))
      .sort((a, b) => b.m - a.m);
    if (!logs.length) return null;
    const tail = readTail(path.join(dir, logs[0].n), 4096);
    return tail !== null && copilotRateLimited(tail) ? { at: logs[0].m, log: logs[0].n } : null;
  });
  return snap;
}

function tryRead<T>(fn: () => T): Result<T> {
  try {
    return ok(fn());
  } catch (e) {
    return fail(e);
  }
}

/** Percorso del brief, verificato dentro `S/relay/tasks`; null se l'id non è valido. */
export function briefPath(common: string, task: unknown): string | null {
  if (!isValidTaskId(task)) return null;
  const dir = path.resolve(common, "agents", "relay", "tasks");
  const file = path.resolve(dir, `${task}.md`);
  return file.startsWith(dir + path.sep) ? file : null;
}

async function collectRemote(top: string, common: string): Promise<Result<RemoteInfo>> {
  try {
    const rv = await run("git", ["remote", "-v"], top);
    const remotes = rv.failed ? [] : parseRemotes(rv.stdout);
    const em = await run("git", ["config", "user.email"], top);
    const me = em.failed ? "" : em.stdout.trim();
    const authors: OtherAuthor[] = [];
    for (const r of remotes) {
      for (const b of ["main", "master"]) {
        const ref = `refs/remotes/${r.name}/${b}`;
        const ok1 = await run("git", ["rev-parse", "--verify", "-q", ref], top);
        if (ok1.failed) continue;
        const lg = await run("git", ["log", ref, "--since=30.days", "--format=%an%x09%ae%x09%ct"], top);
        if (!lg.failed) authors.push(...otherAuthors(parseGitLog(lg.stdout), me));
        break;
      }
    }
    const fe = await run("git", ["for-each-ref", "refs/remotes",
      "--format=%(refname:short)%09%(committerdate:unix)%09%(authorname)%09%(authoremail)"], top);
    const branches = fe.failed ? [] : parseRemoteBranches(fe.stdout, me);
    let lastFetch: number | null = null;
    try {
      lastFetch = fs.statSync(path.join(common, "FETCH_HEAD")).mtimeMs / 1000;
    } catch { /* mai eseguito */ }
    const am = readSmall(path.join(top, "AGENTS.md"));
    const maintainers = am === null ? [] : parseMaintainers(am);
    return ok({ sharing: classifySharing(maintainers, remotes.length, authors.length),
      maintainers, remotes, authors, branches, lastFetch });
  } catch (e) {
    return fail(e);
  }
}

/** Unico accesso alla rete, solo su richiesta esplicita: nessun fetch, nessuna scrittura. */
export async function checkRemote(top: string, remote: string): Promise<RemoteCheck> {
  const at = Date.now() / 1000;
  if (!isValidRemoteName(remote)) return { at, remote, result: fail("nome del remote non valido") };
  const r = await new Promise<{ stdout: string; failed: boolean; stderr: string }>((resolve) => {
    execFile("git", ["ls-remote", "--refs", remote, "refs/claims/*", "refs/heads/agent/*"],
      { cwd: top, timeout: 20_000, maxBuffer: 256 * 1024, encoding: "utf8",
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout, stderr) => resolve({ stdout, stderr, failed: err !== null }));
  });
  if (r.failed) {
    // Il messaggio può contenere l'URL: non lo riportiamo, solo un esito generico.
    const offline = /resolve|connect|network|timed out/i.test(r.stderr);
    const auth = /auth|denied|permission|credential/i.test(r.stderr);
    return { at, remote, result: fail(offline ? "remote non raggiungibile" : auth ? "autenticazione non riuscita" : "controllo non riuscito") };
  }
  return { at, remote, result: ok(parseLsRemote(r.stdout)) };
}
