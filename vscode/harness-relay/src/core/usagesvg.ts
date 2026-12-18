// Visualizzazione dei consumi: SVG a barre impilate per giorno, barre orizzontali d'impatto e tabella
// equivalente. Nessuna libreria; ogni testo preso dai file passa da escapeHtml.
import type { UsageData } from "./usagecollect";
import { fmtTokens, ModelUsage, rangeTotal, shares, Tok, total, UsageReport } from "./usage";
import { escapeHtml as e, truncate } from "./util";

// Palette di Okabe e Ito: distinguibile anche con daltonismo; i testi e gli assi usano i colori del tema.
const PALETTE = ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#999999"];
const MAX_SERIES = PALETTE.length;

/** Serie del grafico: i primi modelli per consumo, il resto raggruppato in «altri». */
function series(report: UsageReport): { name: string; days: Record<string, number>; total: number }[] {
  const ranked = report.models
    .map((m) => ({ m, t: rangeTotal(report, m) })).filter((x) => x.t > 0).sort((a, b) => b.t - a.t);
  const one = (m: ModelUsage, name = m.model) => ({ name, days: Object.fromEntries(report.days.map((d) => [d, m.days[d] ? total(m.days[d]) : 0])), total: 0 });
  const out = ranked.slice(0, MAX_SERIES - (ranked.length > MAX_SERIES ? 1 : 0)).map((x) => ({ ...one(x.m), total: x.t }));
  if (ranked.length > MAX_SERIES) {
    const rest = ranked.slice(MAX_SERIES - 1);
    const days: Record<string, number> = {};
    for (const d of report.days) days[d] = rest.reduce((a, x) => a + (x.m.days[d] ? total(x.m.days[d]) : 0), 0);
    out.push({ name: `altri (${rest.length})`, days, total: rest.reduce((a, x) => a + x.t, 0) });
  }
  return out;
}

const shortDay = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Grafico a barre impilate: un giorno per barra, una serie per modello. */
export function stackSvg(report: UsageReport): string {
  const ser = series(report);
  const W = 640, H = 240, L = 50, R = 8, T = 10, B = 26;
  const pw = W - L - R, ph = H - T - B;
  const sums = report.days.map((d) => ser.reduce((a, s) => a + s.days[d], 0));
  const max = Math.max(1, ...sums);
  const step = pw / report.days.length;
  const bw = step * 0.7;
  const summary = `Token per giorno negli ultimi ${report.days.length} giorni, per modello: ` +
    (ser.map((s) => `${s.name} ${fmtTokens(s.total)}`).join("; ") || "nessun consumo");
  let out = `<svg class="usagechart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(summary)}"><title>${e(summary)}</title>`;
  for (let i = 0; i <= 4; i++) {
    const y = T + ph - (ph * i) / 4;
    out += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>` +
      `<text class="ax" x="${L - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end">${e(fmtTokens((max * i) / 4))}</text>`;
  }
  report.days.forEach((d, di) => {
    const x = L + di * step + (step - bw) / 2;
    let y = T + ph;
    ser.forEach((s, si) => {
      const v = s.days[d];
      if (v <= 0) return;
      const h = (v / max) * ph;
      y -= h;
      out += `<rect class="bar s${si}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}"><title>${e(`${s.name}, ${d}: ${fmtTokens(v)} token`)}</title></rect>`;
    });
    if (di % 2 === report.days.length % 2 || report.days.length <= 7) {
      out += `<text class="ax" x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${e(shortDay(d))}</text>`;
    }
  });
  return out + "</svg>" + `<ul class="legend">${ser.map((s, i) => `<li><span class="sw s${i}"></span>${e(truncate(s.name, 48))}</li>`).join("")}</ul>`;
}

/** Dettaglio di oggi: barre orarie impilate per modello (24 ore locali). I log di Copilot non hanno l'ora. */
export function dayHoursSvg(report: UsageReport): string {
  const act = report.models.filter((m) => total(m.today) > 0).sort((a, b) => total(b.today) - total(a.today));
  const ser = act.slice(0, MAX_SERIES - (act.length > MAX_SERIES ? 1 : 0)).map((m) => ({ name: m.model, hours: m.todayHours }));
  if (act.length > MAX_SERIES) {
    const rest = act.slice(MAX_SERIES - 1);
    ser.push({ name: `altri (${rest.length})`, hours: Array.from({ length: 24 }, (_, h) => rest.reduce((a, m) => a + m.todayHours[h], 0)) });
  }
  const W = 640, H = 200, L = 50, R = 8, T = 10, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const sums = Array.from({ length: 24 }, (_, h) => ser.reduce((a, s) => a + s.hours[h], 0));
  const max = Math.max(1, ...sums);
  const step = pw / 24, bw = step * 0.7;
  const summary = `Token di oggi per ora locale, per modello: ` + (ser.map((s) => `${s.name} ${fmtTokens(s.hours.reduce((a, v) => a + v, 0))}`).join("; ") || "nessun consumo");
  let out = `<svg class="usagechart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(summary)}"><title>${e(summary)}</title>`;
  for (let i = 0; i <= 4; i++) {
    const y = T + ph - (ph * i) / 4;
    out += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>` +
      `<text class="ax" x="${L - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end">${e(fmtTokens((max * i) / 4))}</text>`;
  }
  for (let h = 0; h < 24; h++) {
    const x = L + h * step + (step - bw) / 2;
    let y = T + ph;
    ser.forEach((s, si) => {
      const v = s.hours[h];
      if (v <= 0) return;
      const hh = (v / max) * ph;
      y -= hh;
      out += `<rect class="bar s${si}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(hh, 0.5).toFixed(1)}"><title>${e(`${s.name}, ore ${String(h).padStart(2, "0")}:00: ${fmtTokens(v)} token`)}</title></rect>`;
    });
    if (h % 3 === 0) out += `<text class="ax" x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${String(h).padStart(2, "0")}</text>`;
  }
  return out + "</svg>" + `<ul class="legend">${ser.map((s, i) => `<li><span class="sw s${i}"></span>${e(truncate(s.name, 48))}</li>`).join("")}</ul>`;
}

/** Tabella di oggi per modello: messaggi, token per tipo, totale e quota sul giorno. */
export function dayDetailTable(report: UsageReport): string {
  const pct = new Map(shares(report, "today").map((x) => [x.model, x.pct]));
  const head = "<th>messaggi</th><th>input</th><th>output</th><th>cache letta</th><th>cache creata</th><th>totale</th><th>quota di oggi</th>";
  const rows = report.models.filter((m) => total(m.today) > 0).map((m) =>
    `<tr><th scope="row">${e(m.model)}</th><td class="n">${m.todayN}</td>${cells(m.today)}<td class="n">${(pct.get(m.model) ?? 0).toFixed(1)}%</td></tr>`).join("");
  return `<table class="usage"><caption>Consumo di oggi per modello (ora locale)</caption><thead><tr><th>modello</th>${head}</tr></thead>` +
    `<tbody>${rows || `<tr><td colspan="9" class="dim">nessun consumo oggi</td></tr>`}</tbody>` +
    `<tfoot><tr class="sum"><th scope="row">somma</th><td class="n">${report.models.reduce((a, m) => a + m.todayN, 0)}</td>${cells(report.grandToday)}<td class="n">100%</td></tr></tfoot></table>`;
}

/** Barre orizzontali d'impatto: quota di ciascun modello sul totale, con etichetta «modello NN%». */
export function impactSvg(report: UsageReport, which: "range" | "today", compact = false): string {
  const rows = shares(report, which).slice(0, compact ? 5 : 12);
  const label = which === "today" ? "oggi" : `ultimi ${report.days.length} giorni`;
  if (!rows.length) return `<p class="dim">nessun consumo ${e(label)}</p>`;
  const W = 640, rh = compact ? 20 : 26, lw = compact ? 0 : 0;
  const H = rows.length * rh + 4;
  const summary = `Impatto dei modelli (${label}): ` + rows.map((r) => `${r.model} ${r.pct}%`).join("; ");
  const order = new Map(series(report).map((s, i) => [s.name, i]));
  let out = `<svg class="impact${compact ? " compact" : ""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(summary)}"><title>${e(summary)}</title>`;
  rows.forEach((r, i) => {
    const y = 2 + i * rh;
    const w = Math.max(2, ((W - lw) * r.pct) / 100);
    const idx = order.get(r.model);
    const cls = idx !== undefined ? `s${idx}` : `s${MAX_SERIES - 1}`;
    out += `<g><title>${e(`${r.model}: ${fmtTokens(r.tokens)} token, ${r.pct}%`)}</title>` +
      `<rect class="trk" x="0" y="${y}" width="${W}" height="${rh - 6}" rx="3"/>` +
      `<rect class="bar ${cls}" x="0" y="${y}" width="${w.toFixed(1)}" height="${rh - 6}" rx="3"/>` +
      `<text class="il" x="6" y="${y + rh - 10}">${e(truncate(r.model, 60))} ${r.pct}%</text></g>`;
  });
  return out + "</svg>";
}

function cells(t: Tok): string {
  return [t.input, t.output, t.cacheRead, t.cacheCreate, total(t)].map((v) => `<td class="n" title="${v}">${e(fmtTokens(v))}</td>`).join("");
}

/** Tabella per modello: totali e oggi. Equivalente testuale dei grafici. */
export function usageTable(report: UsageReport): string {
  const head = "<th>input</th><th>output</th><th>cache letta</th><th>cache creata</th><th>totale</th>";
  const rows = report.models.map((m) => `<tr><th scope="row">${e(m.model)}</th>${cells(m.total)}${cells(m.today)}</tr>`).join("");
  return `<table class="usage"><caption>Token per modello (tutto il periodo letto, e oggi)</caption><thead><tr><th rowspan="2">modello</th>` +
    `<th colspan="5">totale</th><th colspan="5">oggi</th></tr><tr>${head}${head}</tr></thead><tbody>${rows}` +
    `<tr class="sum"><th scope="row">somma</th>${cells(report.grand)}${cells(report.grandToday)}</tr></tbody></table>`;
}

function agyBox(d: UsageData): string {
  if (!d.agy.length) return `<p class="dim">Antigravity: token non disponibili (i suoi log non li riportano) e quota non letta.</p>`;
  return `<p class="dim">Antigravity: token non disponibili (i suoi log non li riportano); resta la quota residua dei gruppi.</p><ul>` +
    d.agy.map((g) => `<li><b>${e(g.name)}</b>: ${g.windows.map((w) => `${e(w.window)} ${w.remaining === null ? "n/d" : Math.round(w.remaining) + "% residua"}`).join(", ")}</li>`).join("") + `</ul>`;
}

/** Corpo della pagina dei consumi (pannello editor). */
export function renderUsageBody(d: UsageData | null, err: string | null): string {
  if (!d) return `<h2>Consumi per modello</h2><p class="dim">${e(err ?? "calcolo in corso...")}</p>`;
  const r = d.report;
  return `<h2>Consumi per modello</h2>` +
    `<p class="dim">Fonti locali: ${d.sources.claudeFiles} transcript di Claude Code (${d.sources.claudeEntries} messaggi con usage), ` +
    `${d.sources.copilotLogs} log di Copilot. Calcolato in ${d.ms} ms. La cache letta pesa molto: è conteggiata a parte.</p>` +
    `<h3>Per giorno (ultimi ${r.days.length})</h3>${stackSvg(r)}` +
    `<h3>Impatto: ultimi ${r.days.length} giorni</h3>${impactSvg(r, "range")}` +
    `<h3>Impatto: oggi</h3>${impactSvg(r, "today")}` +
    `<h3>Dettaglio di oggi</h3><p class="dim">Per ora locale: i log di Copilot non riportano l'ora e compaiono solo nella tabella.</p>` +
    `${dayHoursSvg(r)}${dayDetailTable(r)}` +
    `<h3>Tabella</h3>${usageTable(r)}<h3>Antigravity</h3>${agyBox(d)}`;
}

/** Riquadro compatto per la vista laterale. */
export function renderUsageCompact(d: UsageData | null, err: string | null): string {
  if (!d) return `<p class="dim">${e(err ?? "calcolo in corso...")}</p>`;
  return `<p class="dim">ultimi ${d.report.days.length} giorni, quota per modello</p>${impactSvg(d.report, "range", true)}` +
    `<p>oggi: <b>${e(fmtTokens(total(d.report.grandToday)))}</b> token · <button data-cmd="openUsage">Apri i consumi</button></p>`;
}

export const USAGE_CSS = `.usagechart,.impact{width:100%;height:auto;display:block}
.usagechart .grid{stroke:var(--vscode-editorWidget-border,#444);stroke-width:1;opacity:.6}
.usagechart .ax{fill:var(--vscode-descriptionForeground);font-size:10px;font-family:var(--vscode-font-family)}
.impact .trk{fill:var(--vscode-editorWidget-background,#252526);stroke:var(--vscode-editorWidget-border,#454545)}
.impact .il{fill:var(--vscode-foreground);font-size:12px;font-family:var(--vscode-font-family);paint-order:stroke;stroke:var(--vscode-editor-background,#1e1e1e);stroke-width:3px}
.impact.compact .il{font-size:11px}
${PALETTE.map((c, i) => `.s${i}{fill:${c};background:${c}}`).join("")}
.legend{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:4px 14px}.legend .sw{display:inline-block;width:10px;height:10px;margin-right:5px;border-radius:2px}
table.usage{border-collapse:collapse;width:100%;font-size:12px}table.usage caption{text-align:left;color:var(--vscode-descriptionForeground);padding:2px 0}
table.usage th,table.usage td{border:1px solid var(--vscode-editorWidget-border,#444);padding:2px 6px}table.usage td.n{text-align:right}
table.usage tr.sum th,table.usage tr.sum td{font-weight:bold}`;
