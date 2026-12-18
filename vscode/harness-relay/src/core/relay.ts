import { isValidTaskId } from "./util";

/** Voce della strategia del relay: chi prenderà il lavoro, o perché attende. */
export interface StrategyEntry {
  id: string;
  stato: string;
  tier: string;
  effort: string;
  engine: string; // "" se in attesa
  wait: boolean;
  reason: string;
  model: string; // "" se non noto
}

export interface RelayStatus {
  holder: string;
  reason: string;
  since: number | null;
  lastEvent: string;
  claudeUsed5h: number | null;
  claudeUsed7d: number | null;
  claudeExhaustedUntil: number | null;
  yieldRequestedAt: number | null;
  antigravity: {
    state: string;
    remaining5h: number | null;
    remainingWeekly: number | null;
    reset5h: number | null;
    resetWeekly: number | null;
  } | null;
  strategy?: StrategyEntry[] | null; // assente con un relay vecchio
}

export type RelayParse =
  | { kind: "ok"; status: RelayStatus }
  | { kind: "inactive" }
  | { kind: "error"; message: string };

function n(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function s(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Strategia dal JSON di status, in modo difensivo: voci malformate scartate, campi di tipo sbagliato ignorati. */
export function parseStrategy(v: unknown): StrategyEntry[] | null {
  if (!Array.isArray(v)) return null;
  const out: StrategyEntry[] = [];
  for (const x of v) {
    if (typeof x !== "object" || x === null || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== "string" || !isValidTaskId(o.id)) continue;
    out.push({
      id: o.id, stato: s(o.stato), tier: s(o.tier), effort: s(o.effort), engine: s(o.engine),
      wait: o.wait === true, reason: s(o.reason), model: s(o.model),
    });
  }
  return out;
}

/** Interpreta l'esito di `agents-relay status --json`. */
export function parseRelayOutput(stdout: string, stderr: string, failed: boolean): RelayParse {
  if (failed) {
    if (/relay non attivo/i.test(stderr)) return { kind: "inactive" };
    return { kind: "error", message: (stderr.trim().split("\n")[0] || "comando fallito").slice(0, 120) };
  }
  let j: unknown;
  try {
    j = JSON.parse(stdout);
  } catch {
    return { kind: "error", message: "JSON non valido" };
  }
  if (typeof j !== "object" || j === null || Array.isArray(j)) {
    return { kind: "error", message: "JSON non valido" };
  }
  const o = j as Record<string, unknown>;
  let ag: RelayStatus["antigravity"] = null;
  if (typeof o.antigravity === "object" && o.antigravity !== null) {
    const a = o.antigravity as Record<string, unknown>;
    const w = (a.windows ?? {}) as Record<string, unknown>;
    const r = (a.resets ?? {}) as Record<string, unknown>;
    ag = {
      state: s(a.state),
      remaining5h: n(w["5h"]),
      remainingWeekly: n(w.weekly),
      reset5h: n(r["5h"]),
      resetWeekly: n(r.weekly),
    };
  }
  return {
    kind: "ok",
    status: {
      holder: s(o.holder) || "?",
      reason: s(o.reason),
      since: n(o.since),
      lastEvent: s(o.last_event),
      claudeUsed5h: n(o.claude_used_5h),
      claudeUsed7d: n(o.claude_used_7d),
      claudeExhaustedUntil: n(o.claude_exhausted_until),
      yieldRequestedAt: n(o.yield_requested_at),
      antigravity: ag,
      strategy: parseStrategy(o.strategy),
    },
  };
}

export interface ClaudeUsage {
  used5: number | null;
  reset5: number | null;
  used7: number | null;
  reset7: number | null;
}

export function parseClaudeUsage(text: string): ClaudeUsage | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    return { used5: n(o.used5), reset5: n(o.reset5), used7: n(o.used7), reset7: n(o.reset7) };
  } catch {
    return null;
  }
}

/** Quota residua di Copilot (0..1) da `{"ts":..,"remaining":..}`. */
export function parseCopilotUsage(text: string): { ts: number | null; remaining: number } | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const r = n(o.remaining);
    return r === null ? null : { ts: n(o.ts), remaining: r };
  } catch {
    return null;
  }
}

/** Processo lanciato dal relay (da `relay/state.json`): Antigravity o Copilot. */
export interface RelayProc {
  harness: "antigravity" | "copilot";
  pid: number;
  alive: boolean;
  since: number | null; // ultimo avvio noto
  model: string; // "" se non noto
  task: string; // "" se non noto
}

function pidOf(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
}

/** Processi registrati in `state.json` del relay; `alive` dice se il pid esiste ancora. */
export function parseRelayProcs(text: string, pidAlive: (pid: number) => boolean): RelayProc[] {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof o !== "object" || o === null || Array.isArray(o)) return [];
  const st = o as Record<string, unknown>;
  const out: RelayProc[] = [];
  const agy = pidOf(st.agy_pid);
  if (agy !== null) {
    out.push({ harness: "antigravity", pid: agy, alive: pidAlive(agy), since: n(st.last_agy_wake), model: "", task: "" });
  }
  const cop = pidOf(st.copilot_pid);
  if (cop !== null) {
    const last = (typeof st.copilot_last === "object" && st.copilot_last !== null ? st.copilot_last : {}) as Record<string, unknown>;
    out.push({
      harness: "copilot", pid: cop, alive: pidAlive(cop), since: n(st.last_copilot_wake),
      model: s(last.model), task: s(last.task),
    });
  }
  return out;
}

/** Task interrotti dall'utente (`agents-relay stop`): chiave `stopped` di state.json, task -> epoch. */
export function parseStopped(text: string): Record<string, number> {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const d = o.stopped;
    if (typeof d !== "object" || d === null || Array.isArray(d)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(d)) if (isValidTaskId(k)) out[k] = n(v) ?? 0;
    return out;
  } catch {
    return {};
  }
}
