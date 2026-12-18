// Rendering SVG della mappa degli agenti: layout deterministico a colonne, nessuna risorsa esterna.
// Ogni testo preso dai file passa da escapeHtml; i colori vengono dal tema (variabili --vscode-*).
import type { Snapshot } from "./collect";
import { AgentMap, buildMap, formatDuration, MapEdge, MapNode } from "./map";
import { disjointParallelBatch, parallelReady } from "./plan";
import { escapeHtml as e, isValidTaskId, truncate } from "./util";

interface Dim { w: number; h: number; gx: number; gy: number; pad: number; head: number }
const FULL: Dim = { w: 220, h: 46, gx: 70, gy: 10, pad: 8, head: 20 };
const COMPACT: Dim = { w: 112, h: 28, gx: 16, gy: 5, pad: 4, head: 14 };

const HEADS = ["Engine", "Sessioni e processi", "Task"];
const HEADS_COMPACT = ["Engine", "Sessioni", "Task"];

const STATE_TEXT: Record<string, string> = {
  ok: "ok", low: "basso", exhausted: "esaurito", unknown: "n/d", active: "attivo",
  working: "in corso", review: "in revisione", stalled: "fermo", waiting: "in attesa", stopped: "interrotto",
};

export interface Placed { node: MapNode; x: number; y: number }

/** Posizioni dei nodi: colonne fisse, righe nell'ordine del grafo. */
export function layout(map: AgentMap, compact: boolean): { placed: Map<string, Placed>; width: number; height: number; dim: Dim } {
  const d = compact ? COMPACT : FULL;
  const rows = [0, 0, 0];
  const placed = new Map<string, Placed>();
  for (const n of map.nodes) {
    const r = rows[n.col]++;
    placed.set(n.id, { node: n, x: d.pad + n.col * (d.w + d.gx), y: d.pad + d.head + r * (d.h + d.gy) });
  }
  const maxRows = Math.max(1, ...rows);
  return {
    placed, dim: d,
    width: d.pad * 2 + 3 * d.w + 2 * d.gx,
    height: d.pad * 2 + d.head + maxRows * (d.h + d.gy) - d.gy,
  };
}

function canStartNode(n: MapNode): boolean {
  return Boolean(n.taskId && isValidTaskId(n.taskId) && n.kind === "task" && n.state !== "review" && n.state !== "working");
}

function nodeSvg(p: Placed, d: Dim, now: number, compact: boolean, hasBrief: boolean): string {
  const n = p.node;
  const dur = n.since !== null && n.since <= now ? `da ${formatDuration(now - n.since)}` : "";
  const maxChars = Math.floor((d.w - 14) / 6);
  const labelMax = dur ? maxChars - dur.length - 1 : maxChars;
  const link = n.taskId && isValidTaskId(n.taskId) && hasBrief;
  const attrs = link ? ` data-cmd="openTask" data-task="${e(n.taskId)}" tabindex="0" role="link"` : "";
  const cls = `node ${n.kind} st-${n.state}${n.holder ? " holder" : ""}`;
  const play = !compact && canStartNode(n)
    ? `<g class="play" data-cmd="startTask" data-task="${e(n.taskId!)}" tabindex="0" role="button"><title>Avvia ${e(n.taskId!)}</title><rect x="${d.w - 22}" y="22" width="16" height="16" rx="3"/><text x="${d.w - 14}" y="34" text-anchor="middle">&#9654;</text></g>`
    : "";
  let out = `<g class="${cls}"${attrs} transform="translate(${p.x} ${p.y})"><title>${e(n.title)}</title>` +
    `<rect width="${d.w}" height="${d.h}" rx="4"/>` +
    `<text class="l" x="7" y="${compact ? 18 : 17}">${e(truncate(n.label, labelMax))}</text>`;
  if (dur) out += `<text class="t" x="${d.w - 7}" y="${compact ? 19 : 17}" text-anchor="end">${e(dur)}</text>`;
  if (!compact) out += `<text class="s" x="7" y="34">${e(truncate(n.sub, play ? maxChars - 1 : maxChars + 4))}</text>${play}`;
  return out + "</g>";
}

function edgeSvg(ed: MapEdge, placed: Map<string, Placed>, d: Dim): string {
  const a = placed.get(ed.from);
  const b = placed.get(ed.to);
  if (!a || !b) return "";
  const x1 = a.x + d.w, y1 = a.y + d.h / 2, x2 = b.x, y2 = b.y + d.h / 2;
  const mx = (x1 + x2) / 2;
  return `<path class="edge ${ed.kind}${ed.inferred ? " inferred" : ""}" d="M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
}

/** Descrizione testuale equivalente: un elemento per nodo, con i collegamenti in ingresso. */
export function mapSummary(map: AgentMap): string {
  const eng = map.nodes.filter((n) => n.kind === "engine").length;
  const mid = map.nodes.filter((n) => n.col === 1).length;
  const tasks = map.nodes.filter((n) => n.kind === "task").length;
  return `Mappa degli agenti: ${eng} engine, ${mid} tra sessioni e processi attivi, ${tasks} task in corso o in revisione` +
    (map.stalled ? `, ${map.stalled} fermi` : "");
}

function listItem(n: MapNode, map: AgentMap, byId: Map<string, MapNode>, now: number, hasBrief: boolean): string {
  const from = map.edges.filter((x) => x.to === n.id).map((x) => byId.get(x.from)?.label).filter(Boolean);
  const dur = n.since !== null && n.since <= now ? `, da ${formatDuration(now - n.since)}` : "";
  const text = `${n.label}: ${STATE_TEXT[n.state] ?? n.state}${n.holder ? ", detentore del relay" : ""}${n.sub ? `, ${n.sub}` : ""}${dur}` +
    (from.length ? `; collegato a ${from.join(", ")}` : "");
  const startBtn = canStartNode(n)
    ? ` <button class="ic" data-cmd="startTask" data-task="${e(n.taskId!)}" title="Avvia il task">&#9654;</button>` : "";
  const btn = n.taskId && isValidTaskId(n.taskId) && hasBrief
    ? ` <button class="ic" data-cmd="openTask" data-task="${e(n.taskId)}" title="Brief, log e azioni del task">&#128196;</button>` : "";
  return `<li class="st-${e(n.state)}">${e(text)}${startBtn}${btn}</li>`;
}

/** Il nodo task è cliccabile se c'è un brief o almeno un log di sessione. */
export function hasTaskData(s: Snapshot, task: string): boolean {
  return s.briefs?.[task] !== undefined || (s.logs?.[task] ?? 0) > 0;
}

/** Mappa completa: SVG più elenco testuale equivalente (se non compatta). */
export function renderMap(s: Snapshot, compact: boolean): string {
  const map = buildMap(s);
  const { placed, width, height, dim } = layout(map, compact);
  const heads = (compact ? HEADS_COMPACT : HEADS).map((h, i) => `<text class="h" x="${dim.pad + i * (dim.w + dim.gx)}" y="${dim.pad + 11}">${e(h)}</text>`).join("");
  const svg = `<svg class="agentmap${compact ? " compact" : ""}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${e(mapSummary(map))}">` +
    `<title>${e(mapSummary(map))}</title>${heads}` +
    map.edges.map((x) => edgeSvg(x, placed, dim)).join("") +
    [...placed.values()].map((p) => nodeSvg(p, dim, s.now, compact, !!p.node.taskId && hasTaskData(s, p.node.taskId))).join("") +
    `</svg>`;
  if (compact) return svg;
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const legend = `<p class="dim">Linea animata: lavoro in corso. Linea ferma: revisione o nessun task. Linea puntinata: collegamento dedotto dal piano. Linea tratteggiata ferma: task in coda, assegnato dal relay all'engine. Bordo rosso tratteggiato: task fermo.</p>`;
  const list = `<h2>Elenco testuale</h2><ul class="maplist">${map.nodes.map((n) => listItem(n, map, byId, s.now, !!n.taskId && hasTaskData(s, n.taskId))).join("")}</ul>`;
  let readyHtml = "";
  if (s.plan.ok) {
    const reviewIds = new Set(
      s.relay.ok && s.relay.value.kind === "ok"
        ? (s.relay.value.status.strategy ?? []).filter((x) => x.stato === "review").map((x) => x.id)
        : [],
    );
    const readyInfo = parallelReady(s.plan.value, reviewIds);
    if (readyInfo.length) {
      const batch = disjointParallelBatch(s.plan.value, reviewIds);
      readyHtml = `<h2>Pronti / Avviabili${batch.length >= 2 ? ` <button class="ic" data-cmd="startParallel" title="Avvia ${batch.length} task disgiunti in parallelo">&#9654;&#9654; Avvia paralleli (${batch.length})</button>` : ""}</h2><ul class="maplist">` +
        readyInfo.map(({ task, conflictsWith, parallelizable }) => {
          const badge = parallelizable
            ? ` <span class="tag">parallelo</span>`
            : ` <span class="tag warnt" title="Conflitto di file con ${e(conflictsWith.join(", "))}">conflitto: ${e(conflictsWith.join(", "))}</span>`;
          const play = ` <button class="ic" data-cmd="startTask" data-task="${e(task.id)}" title="Avvia il task">&#9654;</button>`;
          const openBtn = hasTaskData(s, task.id)
            ? ` <button class="ic" data-cmd="openTask" data-task="${e(task.id)}" title="Brief, log e azioni del task">&#128196;</button>` : "";
          return `<li><strong>${e(task.id)}</strong> <span class="dim">${e(task.tier)}</span>${badge}${play}${openBtn} <span class="dim">${e(truncate(task.description, 120))}</span></li>`;
        }).join("") + `</ul>`;
    }
  }
  return svg + legend + list + readyHtml;
}

export const MAP_CSS = `.agentmap{width:100%;height:auto;display:block}
.agentmap .node rect{fill:var(--vscode-editorWidget-background,#252526);stroke:var(--vscode-editorWidget-border,#454545);stroke-width:1}
.agentmap .node text{fill:var(--vscode-foreground);font-size:11px;font-family:var(--vscode-font-family)}
.agentmap .node .s,.agentmap .node .t{fill:var(--vscode-descriptionForeground);font-size:10px}
.agentmap .h{fill:var(--vscode-descriptionForeground);font-size:10px;text-transform:uppercase;font-family:var(--vscode-font-family)}
.agentmap.compact .node text{font-size:10px}
.agentmap .st-ok rect,.agentmap .st-active rect{stroke:var(--vscode-charts-green,#3a3)}
.agentmap .st-low rect{stroke:var(--vscode-charts-orange,#e90)}
.agentmap .st-exhausted rect{stroke:var(--vscode-charts-red,#d33)}
.agentmap .st-working rect{stroke:var(--vscode-charts-blue,#38f)}
.agentmap .st-review rect{stroke:var(--vscode-charts-purple,#a6d)}
.agentmap .st-stalled rect{stroke:var(--vscode-charts-red,#d33);stroke-width:2;stroke-dasharray:4 3}
.agentmap .st-stopped rect{stroke:var(--vscode-charts-orange,#e90);stroke-width:2;stroke-dasharray:1 3}
.agentmap .st-waiting rect,.agentmap .st-unknown rect{stroke-dasharray:2 3}
.agentmap .holder rect{stroke-width:3}
.agentmap .node[data-cmd]{cursor:pointer}
.agentmap .node[data-cmd]:hover rect,.agentmap .node[data-cmd]:focus rect{stroke-width:3;outline:none}
.agentmap .play{cursor:pointer}.agentmap .play rect{fill:var(--vscode-button-background,#0e639c);stroke:none}.agentmap .play text{fill:var(--vscode-button-foreground,#fff);font-size:9px}.agentmap .play:hover rect{opacity:.85}
.agentmap .edge{fill:none;stroke:var(--vscode-descriptionForeground);stroke-width:1.5;opacity:.45}
.agentmap .edge.work{stroke:var(--vscode-charts-blue,#38f);opacity:.9;stroke-dasharray:6 4;animation:c3flow 1s linear infinite}
.agentmap .edge.review{stroke:var(--vscode-charts-purple,#a6d);opacity:.9}
.agentmap .edge.queue{stroke-dasharray:5 4;opacity:.7}
.agentmap .edge.inferred{stroke-dasharray:2 4;opacity:.6}
@keyframes c3flow{to{stroke-dashoffset:-20}}
@media (prefers-reduced-motion:reduce){.agentmap .edge.work{animation:none}}
.maplist li.st-stalled{color:var(--vscode-editorWarning-foreground)}`;
