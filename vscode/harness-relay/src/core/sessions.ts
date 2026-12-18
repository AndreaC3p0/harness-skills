import { parseKeyValues } from "./util";

export interface Session {
  id: string;
  harness: string;
  model: string;
  pid: number | null;
  branch: string;
  worktree: string;
  started: number | null;
  heartbeat: number | null;
}

function num(v: string | undefined): number | null {
  if (v === undefined || v === "" || v === "-") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function parseSession(id: string, text: string): Session {
  const kv = parseKeyValues(text);
  const pid = num(kv.pid);
  return {
    id,
    harness: kv.harness ?? "?",
    model: kv.model ?? "?",
    pid: pid !== null && Number.isInteger(pid) && pid > 0 ? pid : null,
    branch: kv.branch ?? "",
    worktree: kv.worktree ?? "",
    started: num(kv.started),
    heartbeat: num(kv.heartbeat),
  };
}

/** Active: recent heartbeat and, if the pid is known, an existing process. */
export function isSessionActive(
  s: Session,
  nowSec: number,
  ttlSec: number,
  pidAlive: (pid: number) => boolean,
): boolean {
  if (s.heartbeat === null || nowSec - s.heartbeat >= ttlSec) return false;
  if (s.pid !== null && !pidAlive(s.pid)) return false;
  return true;
}

export function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
