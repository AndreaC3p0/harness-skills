// Pure utility functions: no vscode import.

/** Result of a source: an error in one source does not block the others. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail<T>(error: unknown): Result<T> {
  const msg = error instanceof Error ? error.message : String(error);
  return { ok: false, error: msg.split("\n")[0].slice(0, 120) };
}

/** Escapes the five special HTML characters: all untrusted data goes through here. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TASK_ID = /^T[0-9A-Za-z_-]{1,32}$/;

export function isValidTaskId(id: unknown): id is string {
  return typeof id === "string" && TASK_ID.test(id);
}

/** Relative duration in English ("in 25 min", "3 h ago"). Arguments in epoch seconds. */
export function formatRelative(targetSec: number, nowSec: number): string {
  const diff = targetSec - nowSec;
  const abs = Math.abs(diff);
  if (abs < 45) return "now";
  let text: string;
  if (abs < 3600) text = `${Math.max(1, Math.round(abs / 60))} min`;
  else if (abs < 48 * 3600) text = `${Math.round(abs / 3600)} h`;
  else text = `${Math.round(abs / 86400)} d`;
  return diff > 0 ? `in ${text}` : `${text} ago`;
}

/** Short local time (en-GB). */
export function formatTime(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Parsing of `key=value` lines. */
export function parseKeyValues(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i <= 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** Outcome of a command that can be shown to the user: first line, without URLs or paths, at most 160 characters. */
export function sanitizeOutput(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  return truncate(first.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "…").replace(/(?:^|\s)(?:~|\.{0,2})\/\S*/g, " …").trim(), 160);
}
