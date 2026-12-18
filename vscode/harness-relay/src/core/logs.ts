// Log delle sessioni del relay: collegamento task -> file dal log eventi, validazione dei nomi,
// lettura della coda e lettura incrementale. Nessun import di vscode.
import * as fs from "node:fs";
import * as path from "node:path";
import { isValidTaskId } from "./util";

export const MAX_LOG_READ = 1024 * 1024; // oltre 1 MiB si legge solo la coda
export const EVENTS_TAIL = 2 * 1024 * 1024; // il log eventi si legge dalla coda

const LOG_NAME = /^(copilot|agy)-\d+\.log$/;

/** Solo `copilot-<ts>.log` e `agy-<ts>.log`: nessun separatore di percorso, nessun `..`. */
export function isValidLogName(name: unknown): name is string {
  return typeof name === "string" && LOG_NAME.test(name);
}

export interface TaskLog {
  file: string; // nome validato
  engine: "copilot" | "antigravity";
  time: string; // ISO della riga del log eventi
  model: string;
  pid: number | null;
}

const START = /^(\S+) (Copilot|Antigravity) avviato \((.*)\)/;

/** Sessioni avviate dal relay, dalle righe «Copilot/Antigravity avviato (...)» del log eventi. */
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

/** Log che hanno lavorato il task, dal più recente (l'ordine del file è cronologico). */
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

/** Numero di log per task, per sapere se il nodo della mappa è cliccabile. */
export function logCounts(eventsText: string): Record<string, number> {
  const files = new Map<string, Set<string>>();
  for (const s of parseStarts(eventsText)) {
    if (!files.has(s.task)) files.set(s.task, new Set());
    files.get(s.task)!.add(s.file);
  }
  return Object.fromEntries([...files].map(([k, v]) => [k, v.size]));
}

/** Le sole righe del log eventi che citano il task (come parola intera). */
export function eventLinesFor(eventsText: string, task: string): string[] {
  if (!isValidTaskId(task)) return [];
  const rx = new RegExp(`(?<![0-9A-Za-z_-])${task.replace(/[-_]/g, "\\$&")}(?![0-9A-Za-z_-])`);
  return eventsText.split(/\r?\n/).filter((l) => l !== "" && rx.test(l));
}

/**
 * Percorso reale di un log, solo se il nome è valido e il file sta davvero dentro la directory relay
 * (realpath: un link simbolico che esce dalla directory viene rifiutato). null altrimenti.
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

/** Ultimi `max` byte di un file di testo (tutto se più piccolo); `truncated` se ha tagliato. null se assente. */
export function readTailText(file: string, max = MAX_LOG_READ): { text: string; truncated: boolean } | null {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, max);
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, size - len);
    let text = buf.subarray(0, n).toString("utf8");
    if (size > len) text = text.slice(text.indexOf("\n") + 1); // scarta la riga iniziale troncata
    return { text, truncated: size > len };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Lettura incrementale: i byte nuovi da `offset`. Se il file è stato troncato riparte dall'inizio. */
export function readFrom(file: string, offset: number, maxChunk = MAX_LOG_READ): { text: string; offset: number; reset: boolean } {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const reset = size < offset;
    let start = reset ? 0 : offset;
    if (size - start > maxChunk) start = size - maxChunk; // molto output tutto insieme: solo la coda
    const len = size - start;
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, start);
    return { text: buf.subarray(0, n).toString("utf8"), offset: start + n, reset };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * La sessione è viva se il pid registrato nella riga di avvio esiste ancora ed è ancora quello che il
 * relay ha in `state.json` (un pid riusato da altro, o un worker successivo, non conta).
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
