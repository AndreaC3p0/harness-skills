// Rendering della mappa dei task: grafo SVG a livelli (una corsia per macro fase), tabella e riepiloghi.
// Ogni testo preso dal piano passa da escapeHtml; classi e attributi derivano solo da insiemi chiusi; colori dal tema.
import {
  Effort, EFFORTS, EFFORT_WEIGHT, Kind, levelize, MapTask, PhaseInfo, TaskMapModel,
} from "./taskmap";
import { escapeHtml as e, isValidTaskId, truncate } from "./util";

const W = 92, H = 32, GX = 44, GY = 8, PAD = 10, LANE_HEAD = 18;

const KIND_TEXT: Record<Kind, string> = {
  done: "completato", "in-progress": "in corso", review: "in revisione", ready: "pronto", blocked: "bloccato",
};
const KIND_GLYPH: Record<Kind, string> = {
  done: "&#10003;", "in-progress": "&#9654;", review: "&#9678;", ready: "&#9679;", blocked: "&#9675;",
};
const KINDS: Kind[] = ["ready", "in-progress", "review", "blocked", "done"];
const TIER_CLASS = new Set(["frontier", "standard", "veloce"]);
const TIER_SHORT: Record<string, string> = { frontier: "fr", standard: "st", veloce: "ve" };
const EFFORT_TEXT: Record<Effort, string> = { S: "S", M: "M", L: "L", "?": "n/d" };

const tierClass = (t: string): string => (TIER_CLASS.has(t) ? t : "altro");
const effLabel = (t: MapTask): string => `${EFFORT_TEXT[t.effort]}${t.effortDeduced ? "~" : ""}`;
const link = (id: string): boolean => isValidTaskId(id);

interface Placed { t: MapTask; x: number; y: number }
interface Lane { phase: PhaseInfo; y: number; h: number }
export interface GraphLayout { placed: Map<string, Placed>; lanes: Lane[]; width: number; height: number; cycle: Set<string> }

/** Layout a livelli: x = profondità di dipendenza, corsia = fase; con `onlyOpen` si ricalcolano i livelli senza i task completati. */
export function layoutGraph(m: TaskMapModel, onlyOpen: boolean): GraphLayout {
  const tasks = onlyOpen ? m.tasks.filter((t) => t.kind !== "done") : m.tasks;
  const level = new Map<string, number>();
  let cycle: Set<string>;
  if (onlyOpen) {
    const lv = levelize(tasks.map((t) => t.id), new Map(tasks.map((t) => [t.id, t.deps])));
    for (const [k, v] of lv.level) level.set(k, v);
    cycle = lv.cycleEdges;
  } else {
    for (const t of tasks) level.set(t.id, t.level);
    cycle = new Set(m.edges.filter((x) => x.cycle).map((x) => `${x.from}>${x.to}`));
  }
  const byPhase = new Map<string, MapTask[]>();
  for (const t of tasks) {
    const l = byPhase.get(t.phase);
    if (l) l.push(t); else byPhase.set(t.phase, [t]);
  }
  const placed = new Map<string, Placed>();
  const lanes: Lane[] = [];
  let y = PAD, maxLevel = 0;
  for (const p of m.phases) {
    const list = byPhase.get(p.id);
    if (!list || list.length === 0) continue;
    const stack = new Map<number, number>();
    let rows = 1;
    for (const t of list) {
      const lv = level.get(t.id) ?? 0;
      const r = stack.get(lv) ?? 0;
      stack.set(lv, r + 1);
      rows = Math.max(rows, r + 1);
      maxLevel = Math.max(maxLevel, lv);
      placed.set(t.id, { t, x: PAD + lv * (W + GX), y: y + LANE_HEAD + r * (H + GY) });
    }
    const h = LANE_HEAD + rows * (H + GY) + 4;
    lanes.push({ phase: p, y, h });
    y += h + 6;
  }
  return { placed, lanes, width: PAD * 2 + (maxLevel + 1) * (W + GX) - GX, height: Math.max(y + PAD - 6, 40), cycle };
}

function nodeTitle(t: MapTask): string {
  const bits = [`${t.id}: ${KIND_TEXT[t.kind]}`, `tier ${t.tier || "n/d"}`, `effort ${EFFORT_TEXT[t.effort]}${t.effortDeduced ? " (dedotto dal tier)" : ""}`];
  if (t.harness) bits.push(t.harness);
  if (t.missing.length) bits.push(`dipendenze mancanti: ${t.missing.join(", ")}`);
  if (t.cycleDeps.length) bits.push(`ciclo con: ${t.cycleDeps.join(", ")}`);
  return `${bits.join(" · ")}. ${truncate(t.description, 200)}`;
}

function nodeSvg(p: Placed, crit: Set<string>): string {
  const t = p.t;
  const open = link(t.id);
  const attrs = open ? ` data-cmd="openTask" data-task="${e(t.id)}" tabindex="0" role="link"` : ` tabindex="0"`;
  const warn = t.missing.length || t.cycleDeps.length ? " !" : "";
  const ring = crit.has(t.id) ? `<rect class="ring" x="-3" y="-3" width="${W + 6}" height="${H + 6}" rx="6"/>` : "";
  return `<g class="n k-${t.kind} t-${tierClass(t.tier)}" data-id="${e(t.id)}"${attrs} transform="translate(${p.x} ${p.y})">` +
    `<title>${e(nodeTitle(t))}</title>${ring}<rect width="${W}" height="${H}" rx="4"/>` +
    `<text class="l" x="6" y="13">${e(t.id)}${warn}</text><text class="g" x="${W - 6}" y="13" text-anchor="end">${KIND_GLYPH[t.kind]}</text>` +
    `<text class="s" x="6" y="26">${e(TIER_SHORT[t.tier] ?? truncate(t.tier || "n/d", 4))} · ${e(effLabel(t))}</text></g>`;
}

function edgeSvg(a: Placed, b: Placed, cyc: boolean, crit: boolean): string {
  const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
  const mx = (x1 + x2) / 2;
  return `<path class="e${cyc ? " cyc" : ""}${crit ? " crit" : ""}" data-f="${e(a.t.id)}" data-t="${e(b.t.id)}" d="M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
}

export function graphSummary(m: TaskMapModel, onlyOpen: boolean): string {
  const n = onlyOpen ? m.tasks.filter((t) => t.kind !== "done").length : m.tasks.length;
  return `Grafo dei task${onlyOpen ? " non completati" : ""}: ${n} task in ${m.phases.filter((p) => p.total > 0).length} fasi, ` +
    `${m.edges.length} dipendenze; percorso critico di ${m.critical.length} task`;
}

/** Un grafo SVG (completo o solo non completati); l'elenco testuale equivalente è la tabella. */
export function renderGraph(m: TaskMapModel, onlyOpen: boolean): string {
  const g = layoutGraph(m, onlyOpen);
  const crit = new Set(m.critical);
  const critEdge = new Set<string>();
  for (let i = 1; i < m.critical.length; i++) critEdge.add(`${m.critical[i - 1]}>${m.critical[i]}`);
  const lanes = g.lanes.map((l) =>
    `<rect class="lane" x="2" y="${l.y}" width="${g.width - 4}" height="${l.h}" rx="4"/>` +
    `<text class="lh" x="8" y="${l.y + 12}">${e(l.phase.id)} ${e(l.phase.name)} (${l.phase.done}/${l.phase.total})</text>`).join("");
  const edges: string[] = [];
  for (const ed of m.edges) {
    const a = g.placed.get(ed.from), b = g.placed.get(ed.to);
    if (!a || !b) continue;
    edges.push(edgeSvg(a, b, g.cycle.has(`${ed.from}>${ed.to}`), critEdge.has(`${ed.from}>${ed.to}`)));
  }
  const label = graphSummary(m, onlyOpen);
  return `<svg class="tmg" data-set="${onlyOpen ? "open" : "all"}" data-w="${g.width}" data-h="${g.height}" width="${g.width}" height="${g.height}" ` +
    `viewBox="0 0 ${g.width} ${g.height}" role="img" aria-label="${e(label)}"${onlyOpen ? " hidden" : ""}><title>${e(label)}</title>` +
    `${lanes}${edges.join("")}${[...g.placed.values()].map((p) => nodeSvg(p, crit)).join("")}</svg>`;
}

const natKey = (id: string): string => id.replace(/\d+/g, (d) => d.padStart(8, "0"));
const remText = (r: Record<Effort, number>): string => {
  const s = EFFORTS.filter((k) => r[k] > 0).map((k) => `${EFFORT_TEXT[k]} ${r[k]}`);
  return s.length ? s.join(" · ") : "nessuno";
};

function bar(done: number, total: number): string {
  const w = 120, f = total ? Math.round((done / total) * w) : 0;
  return `<svg class="pbar" width="${w}" height="8" viewBox="0 0 ${w} 8" role="img" aria-label="${done} di ${total} completati">` +
    `<rect class="track" width="${w}" height="8" rx="2"/><rect class="fillb" width="${f}" height="8" rx="2"/></svg>`;
}

function phaseTable(m: TaskMapModel): string {
  const rows = m.phases.map((p) =>
    `<tr><th scope="row">${e(p.id)} ${e(p.name)}${p.derived ? ` <span class="tag" title="${e(p.range)}">dedotta</span>` : ""}</th>` +
    `<td>${e(p.derived ? "regola" : p.range)}</td><td>${bar(p.done, p.total)} ${p.done}/${p.total}</td>` +
    `<td>${e(remText(p.remaining))}</td><td>${p.remainingWeight}</td><td>${e(p.status)}</td></tr>`).join("");
  return `<table class="tmt"><caption>Riepilogo per fase</caption><thead><tr><th>Fase</th><th>Intervallo</th><th>Avanzamento</th>` +
    `<th>Effort residuo</th><th>Peso residuo</th><th>Stato</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function effortTable(m: TaskMapModel): string {
  const rows = EFFORTS.filter((k) => m.effort[k].total > 0).map((k) =>
    `<tr><th scope="row">${EFFORT_TEXT[k]}</th><td>${m.effort[k].total}</td><td>${m.effort[k].deduced}</td>` +
    `<td>${m.effort[k].remaining}</td><td>${m.effort[k].remaining * EFFORT_WEIGHT[k]}</td></tr>`).join("");
  return `<table class="tmt"><caption>Effort</caption><thead><tr><th>Effort</th><th>Task</th><th>di cui dedotti</th><th>Residui (non completati)</th><th>Peso residuo</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>` +
    `<p class="dim">Effort letto dalla riga «Effort: S|M|L» della descrizione; se manca è dedotto dal tier (veloce→S, standard→M, frontier→L), marcato «~». ` +
    `Peso: S=1, M=2, L=4, n/d=2.</p>`;
}

function anomalies(m: TaskMapModel): string {
  const items: string[] = [];
  const miss = m.tasks.filter((t) => t.missing.length);
  if (miss.length) items.push(`Dipendenze mancanti: ${miss.map((t) => `${t.id} → ${t.missing.join(", ")}`).join("; ")}`);
  const cyc = m.edges.filter((x) => x.cycle);
  if (cyc.length) items.push(`Cicli di dipendenze (archi ignorati per livelli e percorso critico): ${cyc.map((x) => `${x.from} → ${x.to}`).join("; ")}`);
  if (m.duplicates.length) items.push(`Id duplicati (si usa la prima riga): ${[...new Set(m.duplicates)].join(", ")}`);
  if (!items.length) return "";
  return `<div class="banner shared" role="status"><b>Anomalie del piano</b><ul>${items.map((x) => `<li>${e(truncate(x, 600))}</li>`).join("")}</ul></div>`;
}

function select(name: string, label: string, opts: [string, string][]): string {
  return `<label>${e(label)} <select data-flt="${name}"><option value="">tutti</option>` +
    `${opts.map(([v, t]) => `<option value="${e(v)}">${e(t)}</option>`).join("")}</select></label>`;
}

function table(m: TaskMapModel): string {
  const ph = new Map(m.phases.map((p) => [p.id, p]));
  const harnesses = [...new Set(m.tasks.map((t) => t.harness).filter(Boolean))].sort();
  const tiers = [...new Set(m.tasks.map((t) => t.tier || "n/d"))].sort();
  const filters = `<div class="tmbar">` +
    select("kind", "Stato", KINDS.map((k) => [k, KIND_TEXT[k]])) +
    select("phase", "Fase", m.phases.filter((p) => p.total).map((p) => [p.id, `${p.id} ${p.name}`])) +
    select("effort", "Effort", EFFORTS.filter((k) => m.effort[k].total).map((k) => [k, EFFORT_TEXT[k]])) +
    select("tier", "Tier", tiers.map((t) => [t, t])) +
    select("harness", "Harness", harnesses.map((h) => [h, h])) +
    `<label>Testo <input type="search" data-flt="q" maxlength="80" placeholder="id o parole"></label>` +
    `<span class="dim" id="tmcount" role="status"></span></div>`;
  const cols = ["ID", "Stato", "Fase", "Effort", "Tier", "Harness", "Livello", "Dipende da", "Descrizione"];
  const head = cols.map((c, i) => `<th scope="col"><button class="sortb" data-sort="${i}" title="Ordina">${c}</button></th>`).join("");
  const rows = m.tasks.map((t) => {
    const p = ph.get(t.phase);
    const q = `${t.id} ${t.harness} ${t.description}`.toLowerCase().slice(0, 4000);
    const deps = t.deps.length || t.missing.length
      ? t.deps.map((d) => (t.cycleDeps.includes(d) ? `${d} (ciclo)` : d)).concat(t.missing.map((d) => `${d} (mancante)`)).join(", ") : "-";
    const idCell = link(t.id)
      ? `<button class="ic" data-cmd="openTask" data-task="${e(t.id)}" title="Brief, log e azioni del task">${e(t.id)}</button>` : e(t.id);
    return `<tr data-kind="${t.kind}" data-phase="${e(t.phase)}" data-effort="${e(t.effort)}" data-tier="${e(t.tier || "n/d")}" data-harness="${e(t.harness)}" data-q="${e(q)}">` +
      `<td data-v="${e(natKey(t.id))}">${idCell}</td><td data-v="${KINDS.indexOf(t.kind)}"><span class="chip k-${t.kind}">${KIND_GLYPH[t.kind]} ${KIND_TEXT[t.kind]}</span></td>` +
      `<td data-v="${e(t.phase)}">${e(t.phase)}${p ? ` <span class="dim">${e(p.name)}</span>` : ""}</td>` +
      `<td data-v="${EFFORTS.indexOf(t.effort)}">${e(EFFORT_TEXT[t.effort])}${t.effortDeduced ? ' <span class="tag">dedotto</span>' : ""}</td>` +
      `<td>${e(t.tier || "n/d")}</td><td>${e(t.harness || "-")}</td><td data-v="${t.level}">${t.level}</td><td>${e(deps)}</td>` +
      `<td>${e(truncate(t.description, 220))}</td></tr>`;
  }).join("");
  return `${filters}<div class="tmscroll"><table class="tmt" id="tmtable"><caption class="sr">Tutti i task del piano</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function legend(): string {
  const k = KINDS.map((x) => `<span class="chip k-${x}">${KIND_GLYPH[x]} ${KIND_TEXT[x]}</span>`).join(" ");
  return `<p class="legend">${k} <span class="dim">Bordo spesso: frontier. Bordo normale: standard. Tratteggiato: veloce. ` +
    `Seconda riga del nodo: tier · effort (~ = dedotto dal tier). Anello arancione e arco spesso: percorso critico. ` +
    `Arco rosso tratteggiato: ciclo. Passa il mouse o dai il focus a un task per evidenziare antenati e discendenti; clic: menu del task. ` +
    `«!» accanto all'id: dipendenza mancante o ciclo.</span></p>`;
}

/** Corpo della pagina (senza html/head). `planText` nullo: piano assente. */
export function renderTaskMapBody(m: TaskMapModel | null): string {
  if (!m) return `<h2>Mappa dei task</h2><p class="warnt">PLAN.md non trovato nel repository osservato.</p>`;
  if (m.tasks.length === 0) return `<h2>Mappa dei task</h2><p class="dim">Il piano non contiene task.</p>`;
  const open = m.tasks.filter((t) => t.kind !== "done").length;
  const crit = m.critical.length
    ? `<p><b>Percorso critico</b> (peso ${m.criticalWeight}): ${m.critical.map((id) => e(id)).join(" → ")}</p>` : `<p class="dim">Nessun task da completare: nessun percorso critico.</p>`;
  const head = `<h2>Mappa dei task</h2><p>${m.tasks.length} task, ${m.tasks.length - open} completati, ${open} da completare, ${m.edges.length} dipendenze.</p>`;
  const toolbar = `<div class="tmbar"><span role="tablist" aria-label="Viste">` +
    `<button class="tm-tab" role="tab" data-tm-tab="graph">Grafo</button><button class="tm-tab" role="tab" data-tm-tab="table">Tabella</button></span>` +
    `<label><input type="checkbox" id="tmonly"> Solo non completati</label>` +
    `<span class="tmzoom" data-zoom-group><button data-z="out" title="Riduci" aria-label="Riduci">&minus;</button><button data-z="fit" title="Adatta alla larghezza">Adatta</button><button data-z="in" title="Ingrandisci" aria-label="Ingrandisci">+</button></span></div>`;
  const panels = `<div class="tm-panel" data-tm-panel="graph">${legend()}<div class="tmdet" id="tmdet" role="status"></div>` +
    `<div class="tmwrap" id="tmwrap" tabindex="0" aria-label="Grafo dei task, scorrevole">${renderGraph(m, false)}${renderGraph(m, true)}</div></div>` +
    `<div class="tm-panel" data-tm-panel="table" hidden>${table(m)}</div>`;
  return `<div id="tm">${head}${anomalies(m)}${crit}${effortTable(m)}${phaseTable(m)}${toolbar}${panels}</div>`;
}

export const TASKMAP_CSS = `.tmt{border-collapse:collapse;margin:6px 0;font-size:12px}
.tmt caption{text-align:left;font-weight:600;padding:4px 0;color:var(--vscode-sideBarSectionHeader-foreground)}
.tmt th,.tmt td{border-bottom:1px solid var(--vscode-editorWidget-border,#444);padding:2px 8px;text-align:left;vertical-align:top}
.tmt thead th{color:var(--vscode-descriptionForeground)}
.sr{position:absolute;left:-9999px}
.pbar .track{fill:var(--vscode-editorWidget-border,#444)}.pbar .fillb{fill:var(--vscode-charts-green,#3a3)}
.tmbar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:8px 0}
.tmbar select,.tmbar input[type=search]{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,#555)}
.tm-tab{background:var(--vscode-tab-inactiveBackground,#2d2d2d);color:var(--vscode-tab-inactiveForeground,inherit);margin-right:2px;padding:3px 12px}
.tm-tab.is-active{background:var(--vscode-tab-activeBackground,#1e1e1e);color:var(--vscode-tab-activeForeground,inherit);border-bottom:2px solid var(--vscode-charts-blue,#38f)}
.tmzoom button{margin-right:2px}
[hidden]{display:none!important}
.sortb{background:none;color:inherit;padding:0;font-weight:600}
.tmscroll{overflow:auto;max-height:70vh}
.tmwrap{overflow:auto;max-height:75vh;border:1px solid var(--vscode-editorWidget-border,#444);cursor:grab}
.tmwrap.drag{cursor:grabbing}
.tmdet{min-height:1.4em;color:var(--vscode-descriptionForeground);font-size:12px}
.tmg{display:block}
.tmg .lane{fill:var(--vscode-editorWidget-background,#252526);fill-opacity:.5;stroke:var(--vscode-editorWidget-border,#454545)}
.tmg .lh{fill:var(--vscode-descriptionForeground,#888);font-size:11px;font-family:var(--vscode-font-family)}
.tmg .n rect:not(.ring){fill-opacity:.3;stroke:var(--vscode-foreground,#ccc);stroke-opacity:.75;stroke-width:1.5}
.tmg .n text{fill:var(--vscode-foreground,#ccc);font-size:11px;font-family:var(--vscode-font-family)}
.tmg .n .s{fill:var(--vscode-descriptionForeground);font-size:10px}
.tmg .n.t-frontier rect:not(.ring){stroke-width:3.5}
.tmg .n.t-veloce rect:not(.ring){stroke-dasharray:4 3}
.tmg .n.t-altro rect:not(.ring){stroke-dasharray:1 3}
.tmg .n .ring{fill:none;stroke:var(--vscode-charts-orange,#e90);stroke-width:2}
.tmg .n[data-cmd]{cursor:pointer}.tmg .n:focus{outline:none}.tmg .n:focus rect:not(.ring){stroke-width:4;stroke-opacity:1}
.tmg .k-done rect:not(.ring),.chip.k-done{fill:var(--vscode-charts-green,#3a3);background:var(--vscode-charts-green,#3a3)}
.tmg .k-in-progress rect:not(.ring),.chip.k-in-progress{fill:var(--vscode-charts-blue,#38f);background:var(--vscode-charts-blue,#38f)}
.tmg .k-review rect:not(.ring),.chip.k-review{fill:var(--vscode-charts-purple,#a6d);background:var(--vscode-charts-purple,#a6d)}
.tmg .k-ready rect:not(.ring),.chip.k-ready{fill:var(--vscode-charts-yellow,#cc3);background:var(--vscode-charts-yellow,#cc3)}
.tmg .k-blocked rect:not(.ring),.chip.k-blocked{fill:var(--vscode-descriptionForeground,#888);background:var(--vscode-descriptionForeground,#888)}
.chip{display:inline-block;border-radius:3px;padding:0 5px;font-size:11px;color:var(--vscode-editor-background,#000)}
.tmg .e{fill:none;stroke:var(--vscode-descriptionForeground,#888);stroke-width:1;opacity:.5}
.tmg .e.crit{stroke:var(--vscode-charts-orange,#e90);stroke-width:2.5;opacity:.95}
.tmg .e.cyc{stroke:var(--vscode-charts-red,#d33);stroke-dasharray:4 3;opacity:.9}
.tmg.foc .n{opacity:.18}.tmg.foc .e{opacity:.04}
.tmg.foc .n.hl{opacity:1}.tmg.foc .e.hl{opacity:1;stroke:var(--vscode-charts-blue,#38f);stroke-width:2}
@media (prefers-reduced-motion:no-preference){.tmg .n,.tmg .e{transition:opacity .12s}}`;

export const TASKMAP_SCRIPT = `(function(){var root=document.getElementById('tm');if(!root)return;
var prev=(api.getState()||{}).tm||{};
var S={tab:prev.tab==='table'?'table':'graph',only:prev.only===true,zoom:typeof prev.zoom==='number'?prev.zoom:0,f:(prev.f&&typeof prev.f==='object')?prev.f:{},sort:(prev.sort&&typeof prev.sort.col==='number')?prev.sort:null};
function save(){var s=api.getState()||{};s.tm=S;api.setState(s);}
var wrap=document.getElementById('tmwrap'),only=document.getElementById('tmonly'),det=document.getElementById('tmdet');
var svgs=Array.prototype.slice.call(root.querySelectorAll('svg.tmg'));
function cur(){return svgs.filter(function(s){return !s.hasAttribute('hidden');})[0]||svgs[0];}
function fitZoom(s){var w=wrap.clientWidth||0,sw=Number(s.getAttribute('data-w'))||1;return w>0?Math.max(0.15,Math.min(1,(w-4)/sw)):1;}
function applyZoom(){svgs.forEach(function(s){var z=S.zoom>0?S.zoom:fitZoom(s);s.setAttribute('width',String(Math.round(Number(s.getAttribute('data-w'))*z)));s.setAttribute('height',String(Math.round(Number(s.getAttribute('data-h'))*z)));});}
function showTab(){root.querySelectorAll('.tm-panel').forEach(function(p){p.hidden=p.getAttribute('data-tm-panel')!==S.tab;});
root.querySelectorAll('.tm-tab').forEach(function(b){var on=b.getAttribute('data-tm-tab')===S.tab;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));});
root.querySelector('[data-zoom-group]').hidden=S.tab!=='graph';applyZoom();}
function showSet(){only.checked=S.only;svgs.forEach(function(s){s.toggleAttribute('hidden',(s.getAttribute('data-set')==='open')!==S.only);});applyZoom();filterRows();}
root.querySelectorAll('.tm-tab').forEach(function(b){b.addEventListener('click',function(){S.tab=b.getAttribute('data-tm-tab')==='table'?'table':'graph';save();showTab();});});
only.addEventListener('change',function(){S.only=only.checked;save();showSet();});
root.querySelectorAll('[data-z]').forEach(function(b){b.addEventListener('click',function(){var s=cur(),z=S.zoom>0?S.zoom:fitZoom(s),k=b.getAttribute('data-z');
S.zoom=k==='fit'?0:Math.max(0.1,Math.min(3,k==='in'?z*1.25:z/1.25));save();applyZoom();});});
wrap.addEventListener('wheel',function(ev){if(!ev.ctrlKey)return;ev.preventDefault();var s=cur(),z=S.zoom>0?S.zoom:fitZoom(s);S.zoom=Math.max(0.1,Math.min(3,ev.deltaY<0?z*1.1:z/1.1));save();applyZoom();},{passive:false});
var drag=null,wasDrag=false;wrap.addEventListener('click',function(ev){if(wasDrag){ev.stopPropagation();ev.preventDefault();wasDrag=false;}},true);wrap.addEventListener('mousedown',function(ev){if(ev.button!==0)return;drag={x:ev.clientX,y:ev.clientY,l:wrap.scrollLeft,t:wrap.scrollTop,m:false};});
window.addEventListener('mousemove',function(ev){if(!drag)return;var dx=ev.clientX-drag.x,dy=ev.clientY-drag.y;if(!drag.m&&Math.abs(dx)+Math.abs(dy)<4)return;drag.m=true;wrap.classList.add('drag');wrap.scrollLeft=drag.l-dx;wrap.scrollTop=drag.t-dy;});
window.addEventListener('mouseup',function(){wasDrag=!!(drag&&drag.m);if(wasDrag)setTimeout(function(){wasDrag=false;},60);drag=null;wrap.classList.remove('drag');});
function build(s){var nodes={},edges=[],up={},down={};s.querySelectorAll('.n').forEach(function(n){nodes[n.getAttribute('data-id')]=n;});
s.querySelectorAll('.e').forEach(function(x){var f=x.getAttribute('data-f'),t=x.getAttribute('data-t');edges.push([x,f,t]);if(x.classList.contains('cyc'))return;(down[f]=down[f]||[]).push(t);(up[t]=up[t]||[]).push(f);});
s._g={nodes:nodes,edges:edges,up:up,down:down};}
function reach(start,adj){var seen={};seen[start]=1;var st=[start];while(st.length){var c=st.pop(),a=adj[c]||[];for(var i=0;i<a.length;i++){if(!seen[a[i]]){seen[a[i]]=1;st.push(a[i]);}}}return seen;}
function clear(s){s.classList.remove('foc');s.querySelectorAll('.hl').forEach(function(x){x.classList.remove('hl');});det.textContent='';}
function focusOn(s,id){var g=s._g,A=reach(id,g.up),D=reach(id,g.down);clear(s);s.classList.add('foc');
Object.keys(A).concat(Object.keys(D)).forEach(function(k){if(g.nodes[k])g.nodes[k].classList.add('hl');});
g.edges.forEach(function(x){var f=x[1],t=x[2];if((A[f]&&A[t])||(D[f]&&D[t]))x[0].classList.add('hl');});
var n=g.nodes[id],ti=n&&n.querySelector('title');det.textContent=ti?ti.textContent:id;}
svgs.forEach(function(s){build(s);
s.addEventListener('mouseover',function(ev){var n=ev.target instanceof Element?ev.target.closest('.n'):null;if(n)focusOn(s,n.getAttribute('data-id'));});
s.addEventListener('mouseout',function(ev){var n=ev.target instanceof Element?ev.target.closest('.n'):null;if(n&&!(ev.relatedTarget instanceof Element&&n.contains(ev.relatedTarget)))clear(s);});
s.addEventListener('focusin',function(ev){var n=ev.target instanceof Element?ev.target.closest('.n'):null;if(n)focusOn(s,n.getAttribute('data-id'));});
s.addEventListener('focusout',function(){clear(s);});});
var tbl=document.getElementById('tmtable'),tb=tbl.tBodies[0],cnt=document.getElementById('tmcount');
var inputs=root.querySelectorAll('[data-flt]');
inputs.forEach(function(i){var k=i.getAttribute('data-flt');if(typeof S.f[k]==='string')i.value=S.f[k];
i.addEventListener(i.tagName==='INPUT'?'input':'change',function(){S.f[k]=i.value;save();filterRows();});});
function filterRows(){var f=S.f,q=(f.q||'').toLowerCase().trim(),shown=0,rows=tb.rows;
for(var i=0;i<rows.length;i++){var r=rows[i],ok=!(S.only&&r.getAttribute('data-kind')==='done');
if(ok&&f.kind&&r.getAttribute('data-kind')!==f.kind)ok=false;if(ok&&f.phase&&r.getAttribute('data-phase')!==f.phase)ok=false;
if(ok&&f.effort&&r.getAttribute('data-effort')!==f.effort)ok=false;if(ok&&f.tier&&r.getAttribute('data-tier')!==f.tier)ok=false;
if(ok&&f.harness&&r.getAttribute('data-harness')!==f.harness)ok=false;if(ok&&q&&(r.getAttribute('data-q')||'').indexOf(q)<0)ok=false;
r.hidden=!ok;if(ok)shown++;}cnt.textContent=shown+' di '+rows.length+' task';}
function sortRows(){if(!S.sort)return;var c=S.sort.col,d=S.sort.dir<0?-1:1,rows=Array.prototype.slice.call(tb.rows);
function v(r){var cell=r.cells[c];return cell.getAttribute('data-v')!==null?cell.getAttribute('data-v'):cell.textContent;}
rows.sort(function(a,b){var x=v(a),y=v(b),nx=Number(x),ny=Number(y);var r=(x!==''&&y!==''&&!isNaN(nx)&&!isNaN(ny))?nx-ny:(x<y?-1:x>y?1:0);return r*d||(a.cells[0].getAttribute('data-v')<b.cells[0].getAttribute('data-v')?-1:1);});
rows.forEach(function(r){tb.appendChild(r);});}
root.querySelectorAll('.sortb').forEach(function(b){b.addEventListener('click',function(){var c=Number(b.getAttribute('data-sort'));
S.sort={col:c,dir:(S.sort&&S.sort.col===c)?-S.sort.dir:1};save();sortRows();});});
sortRows();showSet();showTab();window.addEventListener('resize',applyZoom);})();`;
