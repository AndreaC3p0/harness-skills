export interface LogLine {
  time: string;
  text: string;
}

/** Ultime `max` righe `<ISO> <testo>`, dalla più recente. */
export function lastLogLines(text: string, max: number): LogLine[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  return lines
    .slice(-max)
    .reverse()
    .map((l) => {
      const i = l.indexOf(" ");
      return i < 0 ? { time: "", text: l } : { time: l.slice(0, i), text: l.slice(i + 1) };
    });
}

/** Estrae `Effort: S|M|L` da un brief. */
export function parseEffort(text: string): string | null {
  const m = /^\s*(?:[-*]\s*)?\**Effort\**\s*:\s*\**([SML])\b/im.exec(text);
  return m ? m[1].toUpperCase() : null;
}

/** Coda di un log di Copilot: vero se l'ultima esecuzione si è fermata per limite di frequenza. */
export function copilotRateLimited(tail: string): boolean {
  return /\b429\b|cooling down|rate limit/i.test(tail);
}
