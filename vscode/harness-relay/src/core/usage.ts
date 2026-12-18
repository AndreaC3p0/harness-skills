// Consumi di token per modello: funzioni pure (nessun accesso a file né a vscode).
// Dei transcript di Claude Code si leggono solo i campi numerici di usage, il modello, l'id del messaggio,
// la richiesta e la data: mai il contenuto dei messaggi.

export interface Tok {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
}

export const zero = (): Tok => ({ input: 0, output: 0, cacheRead: 0, cacheCreate: 0 });
export const total = (t: Tok): number => t.input + t.output + t.cacheRead + t.cacheCreate;
function add(a: Tok, b: Tok): void {
  a.input += b.input;
  a.output += b.output;
  a.cacheRead += b.cacheRead;
  a.cacheCreate += b.cacheCreate;
}

/** Un messaggio (o un riepilogo di sessione) con il suo consumo, attribuito a un modello e a un giorno. */
export interface UsageEntry extends Tok {
  model: string;
  day: string; // AAAA-MM-GG, ora locale
  hour?: number; // 0-23, ora locale; assente per i log di Copilot (non riportano l'ora)
  key: string | null; // message.id|requestId: serve a non contare due volte lo stesso messaggio
}

/** Ora locale 0-23 di un istante (epoch secondi o stringa ISO); null se non valido. */
export function hourOf(ts: unknown): number | null {
  const d = typeof ts === "number" ? new Date(ts * 1000) : typeof ts === "string" ? new Date(ts) : null;
  return d && !Number.isNaN(d.getTime()) ? d.getHours() : null;
}

/** Giorno locale AAAA-MM-GG di un istante (epoch secondi o stringa ISO); null se non valido. */
export function dayOf(ts: unknown): string | null {
  const d = typeof ts === "number" ? new Date(ts * 1000) : typeof ts === "string" ? new Date(ts) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const p = (x: number): string => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const cnt = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Una riga di un transcript di Claude Code. null se malformata o senza usage/modello/data. */
export function parseClaudeLine(line: string): UsageEntry | null {
  if (!line.includes('"usage"')) return null; // scarto rapido: la maggior parte delle righe non ha consumi
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof o !== "object" || o === null) return null;
  const rec = o as Record<string, unknown>;
  const msg = rec.message;
  if (typeof msg !== "object" || msg === null) return null;
  const m = msg as Record<string, unknown>;
  const u = m.usage;
  if (typeof u !== "object" || u === null || typeof m.model !== "string" || !m.model) return null;
  if (m.model.startsWith("<")) return null; // «<synthetic>»: messaggi locali senza chiamata al modello
  const day = dayOf(rec.timestamp);
  const hour = hourOf(rec.timestamp);
  if (!day || hour === null) return null;
  const x = u as Record<string, unknown>;
  const e: UsageEntry = {
    model: m.model.slice(0, 80), day, hour, key: null,
    input: cnt(x.input_tokens), output: cnt(x.output_tokens),
    cacheCreate: cnt(x.cache_creation_input_tokens), cacheRead: cnt(x.cache_read_input_tokens),
  };
  if (total(e) === 0) return null;
  if (typeof m.id === "string" && m.id) e.key = `${m.id}|${typeof rec.requestId === "string" ? rec.requestId : ""}`;
  return e;
}

const UNIT: Record<string, number> = { "": 1, k: 1e3, m: 1e6 };
/** «5.8m», «66.6k», «123» -> numero. NaN se non interpretabile. */
export function parseAmount(num: string, unit: string): number {
  const v = Number(num.replace(/,/g, ""));
  const f = UNIT[unit.toLowerCase()];
  return Number.isFinite(v) && f !== undefined ? Math.round(v * f) : NaN;
}

const AMT = String.raw`([0-9][0-9.,]*)\s*([kKmM]?)`;
const COPILOT_TOKENS = new RegExp(
  String.raw`Tokens\s+↑\s*${AMT}(?:\s*\(\s*${AMT}\s*cached\s*\))?\s*•\s*↓\s*${AMT}(?:\s*\(\s*${AMT}\s*reasoning\s*\))?`, "g");

/**
 * Ultimo riepilogo «Tokens ↑ 5.8m (5.5m cached) • ↓ 66.6k (36.6k reasoning)» di un log di Copilot.
 * Gli importi sono arrotondati dal log (unità k e m). ↑ comprende la cache letta: input = ↑ - cached.
 */
export function parseCopilotTokens(text: string): Tok | null {
  let last: RegExpExecArray | null = null;
  for (const m of text.matchAll(COPILOT_TOKENS)) last = m;
  if (!last) return null;
  const up = parseAmount(last[1], last[2]);
  const cached = last[3] ? parseAmount(last[3], last[4]) : 0;
  const down = parseAmount(last[5], last[6]);
  if (Number.isNaN(up) || Number.isNaN(cached) || Number.isNaN(down)) return null;
  const c = Math.min(cached, up);
  return { input: up - c, output: down, cacheRead: c, cacheCreate: 0 };
}

/** Giorno dal timestamp nel nome `copilot-<ts>.log`. */
export function dayOfLogName(name: string): string | null {
  const m = /^(?:copilot|agy)-(\d+)\.log$/.exec(name);
  return m ? dayOf(Number(m[1])) : null;
}

/** Modello di ogni log di Copilot, dalle righe «Copilot avviato (... log <nome>)» del log eventi. */
export function copilotModels(eventsText: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of eventsText.split(/\r?\n/)) {
    if (!/ Copilot avviato \(/.test(line)) continue;
    const file = /\blog (copilot-\d+\.log)\b/.exec(line)?.[1];
    const model = /\btask \S+?, (?:omniroute (\S+?)|piano GitHub (\S+?)),/.exec(line)?.slice(1, 3).find(Boolean);
    if (file && model) out.set(file, model);
  }
  return out;
}

export interface ModelUsage {
  model: string;
  total: Tok;
  today: Tok;
  todayN: number; // messaggi (o sessioni Copilot) di oggi
  todayHours: number[]; // token di oggi per ora locale (0-23); esclude le righe senza ora
  days: Record<string, Tok>;
}

export interface UsageReport {
  models: ModelUsage[]; // dal maggior consumo
  days: string[]; // gli ultimi N giorni, dal più vecchio, AAAA-MM-GG
  grand: Tok;
  grandToday: Tok;
}

/** Elimina i duplicati: lo stesso message.id + requestId compare su più righe e file; vale la riga più completa. */
export function dedupe(entries: Iterable<UsageEntry>): UsageEntry[] {
  const byKey = new Map<string, UsageEntry>();
  const out: UsageEntry[] = [];
  for (const e of entries) {
    if (e.key === null) {
      out.push(e);
      continue;
    }
    const old = byKey.get(e.key);
    if (!old || total(e) > total(old)) byKey.set(e.key, e);
  }
  return [...out, ...byKey.values()];
}

/** Giorni AAAA-MM-GG degli ultimi `n` giorni fino a `today` compreso, dal più vecchio. */
export function lastDays(today: string, n: number): string[] {
  const [y, m, d] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayOf(new Date(y, m - 1, d - i, 12).getTime() / 1000)!);
  return out;
}

/** Aggregazione per modello e giorno (con deduplica). `today` è AAAA-MM-GG; `n` i giorni del grafico. */
export function aggregate(entries: Iterable<UsageEntry>, today: string, n = 14): UsageReport {
  const days = lastDays(today, n);
  const by = new Map<string, ModelUsage>();
  const grand = zero();
  const grandToday = zero();
  for (const e of dedupe(entries)) {
    let mu = by.get(e.model);
    if (!mu) by.set(e.model, (mu = { model: e.model, total: zero(), today: zero(), todayN: 0, todayHours: Array(24).fill(0), days: {} }));
    add(mu.total, e);
    add((mu.days[e.day] ??= zero()), e);
    add(grand, e);
    if (e.day === today) {
      add(mu.today, e);
      add(grandToday, e);
      mu.todayN++;
      if (e.hour !== undefined) mu.todayHours[e.hour] += total(e);
    }
  }
  const models = [...by.values()].sort((a, b) => total(b.total) - total(a.total) || a.model.localeCompare(b.model));
  return { models, days, grand, grandToday };
}

/** Consumo di un modello nel periodo del grafico (i giorni di `report.days`). */
export function rangeTotal(report: UsageReport, m: ModelUsage): number {
  return report.days.reduce((a, d) => a + (m.days[d] ? total(m.days[d]) : 0), 0);
}

/**
 * Quota di ciascun modello sul totale, in percentuale con un decimale, dal maggiore: `range` = ultimi
 * giorni del grafico, `today` = oggi, `all` = tutto il periodo letto. Vuoto se il totale è 0.
 */
export function shares(report: UsageReport, which: "range" | "today" | "all"): { model: string; tokens: number; pct: number }[] {
  const tok = (m: ModelUsage): number => (which === "range" ? rangeTotal(report, m) : total(which === "today" ? m.today : m.total));
  const rows = report.models.map((m) => ({ model: m.model, tokens: tok(m) })).filter((x) => x.tokens > 0);
  const tot = rows.reduce((a, x) => a + x.tokens, 0);
  if (tot <= 0) return [];
  return rows.map((x) => ({ ...x, pct: Math.round((x.tokens / tot) * 1000) / 10 })).sort((a, b) => b.tokens - a.tokens);
}

/** Compatto: 1.2k, 3.4m, 5.6g. */
export function fmtTokens(n: number): string {
  const a = Math.abs(n);
  if (a < 1000) return String(Math.round(n));
  if (a < 1e6) return `${(n / 1e3).toFixed(a < 1e4 ? 1 : 0)}k`;
  if (a < 1e9) return `${(n / 1e6).toFixed(a < 1e7 ? 2 : 1)}m`;
  return `${(n / 1e9).toFixed(2)}g`;
}

export interface AgyGroup {
  name: string;
  windows: { window: string; remaining: number | null; reset: string }[];
}

/** Quota residua dei gruppi di Antigravity da `usage-agy.json` (i log di agy non riportano token). */
export function parseAgyGroups(text: string): AgyGroup[] {
  try {
    const o = JSON.parse(text) as { data?: { groups?: unknown } };
    const groups = o?.data?.groups;
    if (!Array.isArray(groups)) return [];
    const out: AgyGroup[] = [];
    for (const g of groups) {
      if (typeof g !== "object" || g === null) continue;
      const x = g as Record<string, unknown>;
      if (typeof x.name !== "string" || !Array.isArray(x.buckets)) continue;
      const windows = (x.buckets as unknown[]).flatMap((b) => {
        if (typeof b !== "object" || b === null) return [];
        const y = b as Record<string, unknown>;
        if (typeof y.window !== "string") return [];
        const r = y.remaining_fraction;
        return [{ window: y.window.slice(0, 12), remaining: typeof r === "number" && Number.isFinite(r) ? r * 100 : null,
          reset: typeof y.reset_time === "string" ? y.reset_time.slice(0, 32) : "" }];
      });
      out.push({ name: x.name.slice(0, 60), windows });
    }
    return out;
  } catch {
    return [];
  }
}
