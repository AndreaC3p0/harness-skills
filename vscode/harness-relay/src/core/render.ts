// Rendering HTML puro. Ogni dato non fidato passa da escapeHtml.
import type { RemoteCheck, Snapshot } from "./collect";
import { disjointParallelBatch, parallelReady, type PlanTask } from "./plan";
import { MAP_CSS, renderMap } from "./mapsvg";
import { FLOW_CSS, FLOW_SCRIPT, renderFlowView } from "./flowsvg";
import type { UsageData } from "./usagecollect";
import { buildTaskMap } from "./taskmap";
import { renderTaskMapBody, TASKMAP_CSS, TASKMAP_SCRIPT } from "./taskmapsvg";
import { renderUsageBody, renderUsageCompact, USAGE_CSS } from "./usagesvg";
import { computeWaits } from "./waits";
import { escapeHtml as e, formatRelative, formatTime, truncate } from "./util";

export interface RenderCtx {
  nonce: string;
  cspSource: string;
  check: RemoteCheck | null;
  checking: boolean;
  usage?: { data: UsageData | null; error: string | null };
}

interface Quota {
  label: string;
  pct: number | null; // 0..100
  kind: "used" | "left";
  reset: number | null;
}

export function quotas(s: Snapshot): Quota[] {
  const out: Quota[] = [];
  const relay = s.relay.ok && s.relay.value.kind === "ok" ? s.relay.value.status : null;
  const cu = s.claudeUsage.ok ? s.claudeUsage.value : null;
  out.push({ label: "Claude 5h (usata)", pct: relay?.claudeUsed5h ?? cu?.used5 ?? null, kind: "used", reset: cu?.reset5 ?? null });
  out.push({ label: "Claude 7d (usata)", pct: relay?.claudeUsed7d ?? cu?.used7 ?? null, kind: "used", reset: cu?.reset7 ?? null });
  const ag = relay?.antigravity;
  out.push({ label: "Antigravity 5h (residua)", pct: ag?.remaining5h != null ? ag.remaining5h * 100 : null, kind: "left", reset: ag?.reset5h ?? null });
  out.push({ label: "Antigravity sett. (residua)", pct: ag?.remainingWeekly != null ? ag.remainingWeekly * 100 : null, kind: "left", reset: ag?.resetWeekly ?? null });
  if (s.copilot.ok) {
    for (const c of s.copilot.value) out.push({ label: `${c.name} (residua)`, pct: c.remaining * 100, kind: "left", reset: null });
  }
  return out;
}

export function statusBar(s: Snapshot, check: RemoteCheck | null = null): { text: string; tooltip: string; warn: boolean } {
  const q = quotas(s);
  const claude = q[0].pct;
  // Per Antigravity conta la finestra più stretta tra 5h e settimana.
  const agyWin = [q[2].pct, q[3].pct].filter((x): x is number => x !== null);
  const agy = agyWin.length ? Math.min(...agyWin) : null;
  const holder = s.relay.ok
    ? s.relay.value.kind === "ok" ? s.relay.value.status.holder : s.relay.value.kind === "inactive" ? "relay spento" : "relay ?"
    : "relay ?";
  const text = `$(pulse) Claude usata ${claude === null ? "?" : Math.round(claude) + "%"} · AG residua ${agy === null ? "?" : Math.round(agy) + "%"} · ${holder}`;
  const waits = computeWaits(s, check);
  const lines = q.map((x) => `${x.label}: ${x.pct === null ? "n/d" : Math.round(x.pct) + "%"}${x.reset ? ` (ripristino ${formatTime(x.reset)}, ${formatRelative(x.reset, s.now)})` : ""}`);
  for (const w of waits) lines.push(`Attesa: ${w.text}`);
  const warn = (claude !== null && claude >= 80) || waits.some((w) => w.blocking);
  return { text, tooltip: lines.join("\n"), warn };
}

function bar(x: Quota, now: number): string {
  if (x.pct === null) return `<div class="row"><span>${e(x.label)}</span><span class="dim">n/d</span></div>`;
  const pct = Math.max(0, Math.min(100, x.pct));
  const warn = x.kind === "used" ? pct > 80 : pct < 20;
  const reset = x.reset ? ` <span class="dim" title="${e(formatTime(x.reset))}">ripristino ${e(formatTime(x.reset))} (${e(formatRelative(x.reset, now))})</span>` : "";
  return `<div class="q"><div class="row"><span>${e(x.label)}</span><span>${Math.round(pct)}%${reset}</span></div>` +
    `<svg class="bar" width="100%" height="6" role="img" aria-label="${Math.round(pct)}%"><rect class="track" width="100%" height="6" rx="3"/><rect class="fill${warn ? " warn" : ""}" width="${pct.toFixed(0)}%" height="6" rx="3"/></svg></div>`;
}

function sec(title: string, body: string): string {
  return `<section><h2>${e(title)}</h2>${body}</section>`;
}

function unavailable(msg: string): string {
  return `<p class="dim">non disponibile: ${e(msg)}</p>`;
}

function taskRow(t: PlanTask, s: Snapshot, extra = ""): string {
  const effort = s.briefs[t.id];
  const logs = s.logs?.[t.id] ?? 0;
  const tag = effort !== undefined ? ` <span class="tag">${e(effort ? "Effort " + effort : "brief")}</span>` : "";
  const stopped = s.stopped?.[t.id] !== undefined ? ` <span class="tag warnt">interrotto</span>` : "";
  const brief = tag + stopped + (effort !== undefined || logs > 0
    ? ` <button class="ic" data-cmd="openTask" data-task="${e(t.id)}" title="Brief, log e azioni del task">&#128196;</button>` : "");
  return `<li title="${e(t.description)}"><b>${e(t.id)}</b> ${e(t.harness)} <span class="dim">${e(t.tier)}</span>${extra}${brief}<br><span class="dim">${e(truncate(t.description, 160))}</span></li>`;
}

export function renderBody(s: Snapshot, ctx: RenderCtx): string {
  const parts: string[] = [];
  // Indicatore progetto condiviso
  if (s.remote.ok) {
    const sh = s.remote.value.sharing;
    parts.push(`<div class="banner ${sh.shared ? "shared" : ""}"><b>${sh.shared ? "Progetto condiviso" : "Progetto personale"}</b> <span class="dim">(${e(sh.reason)})</span></div>`);
  }
  parts.push(sec("Mappa", renderMap(s, true) + `<p><button data-cmd="openMap">Apri la mappa degli agenti</button> <button data-cmd="openFlow">Flusso regole &amp; modelli</button> <button data-cmd="openTaskMap">Mappa dei task</button></p>`));
  parts.push(sec("Consumi", renderUsageCompact(ctx.usage?.data ?? null, ctx.usage?.error ?? null)));
  const waits = computeWaits(s, ctx.check);
  if (waits.length) {
    parts.push(sec("Attese", `<ul>${waits.map((w) => `<li class="${w.blocking ? "warnt" : ""}">${e(w.text)}</li>`).join("")}</ul>`));
  }
  parts.push(sec("Quote", quotas(s).map((x) => bar(x, s.now)).join("")));

  let relay: string;
  if (!s.relay.ok) relay = unavailable(s.relay.error);
  else if (s.relay.value.kind === "inactive") relay = `<p class="dim">relay non attivo</p>`;
  else if (s.relay.value.kind === "error") relay = unavailable(s.relay.value.message);
  else {
    const r = s.relay.value.status;
    relay = `<p>Detentore: <b>${e(r.holder)}</b>${r.since ? ` <span class="dim">da ${e(formatTime(r.since))} (${e(formatRelative(r.since, s.now))})</span>` : ""}</p>` +
      (r.reason ? `<p class="dim">${e(r.reason)}</p>` : "");
  }
  parts.push(sec("Relay", relay));

  if (!s.sessions.ok) parts.push(sec("Sessioni", unavailable(s.sessions.error)));
  else {
    const row = (x: (typeof s.sessions.value)[number]) =>
      `<li title="${e(x.worktree)}"><b>${e(x.harness)}</b> ${e(x.model)} <span class="dim">${e(x.branch)} · heartbeat ${x.heartbeat ? e(formatRelative(x.heartbeat, s.now)) : "?"}</span></li>`;
    const act = s.sessions.value.filter((x) => x.active);
    const old = s.sessions.value.filter((x) => !x.active);
    parts.push(sec("Sessioni", (act.length ? `<ul>${act.map(row).join("")}</ul>` : `<p class="dim">nessuna sessione attiva</p>`) +
      (old.length ? `<details><summary>${old.length} scadute</summary><ul>${old.map(row).join("")}</ul></details>` : "")));
  }

  // Task
  let tasks = "";
  if (!s.plan.ok) tasks = unavailable(s.plan.error);
  else {
    const p = s.plan.value;
    tasks += `<p>${(["todo", "in-progress", "review", "done"] as const).map((k) => `${e(k)}: <b>${p.counts[k]}</b>`).join(" · ")}</p>`;
    const list = (title: string, items: PlanTask[]) =>
      items.length ? `<h3>${e(title)}</h3><ul>${items.map((t) => taskRow(t, s)).join("")}</ul>` : "";
    const reviewIds = new Set(
      s.relay.ok && s.relay.value.kind === "ok"
        ? (s.relay.value.status.strategy ?? []).filter((x) => x.stato === "review").map((x) => x.id)
        : [],
    );
    const branchReview = p.ready.filter((t) => reviewIds.has(t.id));
    const reviewAll = [...p.review, ...branchReview];
    const readyInfo = parallelReady(p, reviewIds);
    const batch = disjointParallelBatch(p, reviewIds);
    const readyList = readyInfo.length
      ? `<h3>Pronti${batch.length >= 2 ? ` <button class="ic" data-cmd="startParallel" title="Avvia ${batch.length} task disgiunti in parallelo">&#9654;&#9654; Avvia paralleli (${batch.length})</button>` : ""}</h3><ul>` +
        readyInfo.map(({ task, conflictsWith, parallelizable }) => {
          const badge = parallelizable
            ? ` <span class="tag">parallelo</span>`
            : ` <span class="tag warnt" title="Conflitto di file con ${e(conflictsWith.join(", "))}">conflitto: ${e(conflictsWith.join(", "))}</span>`;
          const play = ` <button class="ic" data-cmd="startTask" data-task="${e(task.id)}" title="Avvia il task">&#9654;</button>`;
          return taskRow(task, s, badge + play);
        }).join("") + `</ul>`
      : "";
    tasks += list("In corso", p.inProgress) + list("In revisione", reviewAll) + readyList;
    if (p.blocked.length) {
      tasks += `<h3>In attesa di dipendenze</h3><ul>${p.blocked.map((b) => taskRow(b.task, s, ` <span class="dim">attende ${e(b.waiting.join(", "))}</span>`)).join("")}</ul>`;
    }
  }
  if (s.locks.ok && s.locks.value.length) {
    tasks += `<h3>Lock</h3><ul>${s.locks.value.map((l) => `<li><b>${e(l.task)}</b> ${e(l.session)} <span class="dim">${l.active ? "attiva" : "scaduta"}</span></li>`).join("")}</ul>`;
  } else if (!s.locks.ok) tasks += unavailable(s.locks.error);
  if (s.mergeLock.ok && s.mergeLock.value) {
    tasks += `<p>Lock di merge: <b>${e(s.mergeLock.value.session)}</b> <span class="dim">${s.mergeLock.value.active ? "attiva" : "scaduta"}</span></p>`;
  }
  tasks += `<p><button data-cmd="openPlan">Apri il piano</button> <button data-cmd="openHandoff">Apri l'handoff</button></p>`;
  parts.push(sec("Task", tasks));

  // Collaboratori remoti
  let rem = "";
  if (!s.remote.ok) rem = unavailable(s.remote.error);
  else {
    const r = s.remote.value;
    rem += `<p class="dim">ultimo fetch: ${r.lastFetch ? e(formatRelative(r.lastFetch, s.now)) : "mai"}</p>`;
    if (r.maintainers.length) rem += `<p>Maintainer: ${e(r.maintainers.join(", "))}</p>`;
    if (r.remotes.length) rem += `<ul>${r.remotes.map((x) => `<li><b>${e(x.name)}</b> <span class="dim">${e(x.url)}</span></li>`).join("")}</ul>`;
    else rem += `<p class="dim">nessun remote</p>`;
    if (r.authors.length) rem += `<h3>Altri autori (30 giorni)</h3><ul>${r.authors.map((a) => `<li>${e(a.name)} <span class="dim">${a.commits} commit · ultimo ${e(formatRelative(a.last, s.now))}${a.domain ? " · @" + e(a.domain) : ""}</span></li>`).join("")}</ul>`;
    if (r.branches.length) rem += `<h3>Branch remoti di altri</h3><ul>${r.branches.map((b) => `<li>${e(b.ref)} <span class="dim">${e(b.author)} · ${e(formatRelative(b.ts, s.now))}</span></li>`).join("")}</ul>`;
    if (ctx.check) {
      rem += `<h3>Controllo del remote ${e(ctx.check.remote)} <span class="dim">${e(formatRelative(ctx.check.at, s.now))}</span></h3>`;
      if (!ctx.check.result.ok) rem += unavailable(ctx.check.result.error);
      else {
        const c = ctx.check.result.value;
        const planState = new Map<string, string>();
        if (s.plan.ok) {
          const p = s.plan.value;
          for (const t of [...p.inProgress, ...p.review, ...p.ready, ...p.blocked.map((b) => b.task)]) planState.set(t.id, t.state);
        }
        rem += c.claims.length ? `<ul>${c.claims.map((t) => `<li>claim <b>${e(t)}</b>${planState.has(t) ? ` <span class="dim">${e(planState.get(t))}</span>` : ""}</li>`).join("")}</ul>` : `<p class="dim">nessun claim remoto</p>`;
        if (c.branches.length) rem += `<ul>${c.branches.map((b) => `<li>${e(b)}</li>`).join("")}</ul>`;
      }
    }
    rem += `<p><button data-cmd="checkRemote"${ctx.checking || !r.remotes.length ? " disabled" : ""}>${ctx.checking ? "Controllo in corso…" : "Controlla il remote"}</button> <span class="dim">usa la rete, solo su clic</span></p>`;
  }
  parts.push(sec("Collaboratori remoti", rem));

  if (s.quotaSigns.ok && s.quotaSigns.value.length) {
    parts.push(sec("Quote esaurite", `<ul>${s.quotaSigns.value.map((q) => `<li>${e(q.harness)} / ${e(q.model)} <span class="dim">fino alle ${e(formatTime(q.until))}</span></li>`).join("")}</ul>`));
  }
  parts.push(sec("Eventi recenti", !s.log.ok ? unavailable(s.log.error) : s.log.value.length
    ? `<ul class="log">${s.log.value.map((l) => `<li title="${e(l.text)}"><span class="dim">${e(l.time.slice(5, 16).replace("T", " "))}</span> ${e(truncate(l.text, 200))}</li>`).join("")}</ul>`
    : `<p class="dim">nessun evento</p>`));
  parts.push(sec("Regole", s.rulesVersion.ok ? `<p>Versione ${e(s.rulesVersion.value)}</p>` : unavailable(s.rulesVersion.error)));
  return parts.join("\n");
}

export const CSS = `body{font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);color:var(--vscode-foreground);padding:0 8px 16px}
h2{font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 4px;color:var(--vscode-sideBarSectionHeader-foreground)}
h3{font-size:12px;margin:8px 0 2px}ul{margin:2px 0;padding-left:16px}li{margin:3px 0}p{margin:3px 0}
.dim{color:var(--vscode-descriptionForeground)}.row{display:flex;justify-content:space-between;gap:8px}
.bar{display:block;margin:2px 0 6px}.track{fill:var(--vscode-editorWidget-border,#444)}
.fill{fill:var(--vscode-charts-green,#3a3)}.fill.warn{fill:var(--vscode-charts-red,#d33)}
.warnt{color:var(--vscode-editorWarning-foreground)}.tag{border:1px solid var(--vscode-widget-border,#555);border-radius:3px;padding:0 4px;font-size:10px}
.banner{margin-top:8px;padding:4px 6px;border-left:3px solid var(--vscode-charts-blue,#38f)}.banner.shared{border-left-color:var(--vscode-charts-orange,#e90)}
button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;padding:2px 8px;cursor:pointer}
button:disabled{opacity:.5;cursor:default}button.ic{background:none;color:inherit;padding:0 2px}
${MAP_CSS}
${FLOW_CSS}
${USAGE_CSS}
${TASKMAP_CSS}`;

export const SCRIPT = `const api=acquireVsCodeApi();
document.addEventListener('click',function(ev){var t=ev.target;if(!(t instanceof Element))return;var b=t.closest('[data-cmd]');if(!b)return;
api.postMessage({cmd:b.getAttribute('data-cmd'),task:b.getAttribute('data-task')||undefined});});
document.addEventListener('keydown',function(ev){if(ev.key!=='Enter'&&ev.key!==' ')return;var t=ev.target;if(!(t instanceof Element)||t.getAttribute('role')!=='link')return;ev.preventDefault();t.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
window.addEventListener('scroll',function(){var s=api.getState()||{};s.y=window.scrollY;api.setState(s);});
var st=api.getState();if(st&&typeof st.y==='number')window.scrollTo(0,st.y);`;

export function renderHtml(s: Snapshot, ctx: RenderCtx): string {
  const csp = `default-src 'none'; style-src ${ctx.cspSource} 'nonce-${ctx.nonce}'; script-src 'nonce-${ctx.nonce}';`;
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style nonce="${ctx.nonce}">${CSS}</style></head><body>${renderBody(s, ctx)}<script nonce="${ctx.nonce}">${SCRIPT}</script></body></html>`;
}

/** Pagina della mappa grande (pannello editor): stesse regole di CSP della vista laterale. */
export function renderMapHtml(s: Snapshot, ctx: { nonce: string; cspSource: string }, initialTab: "map" | "flow" = "map"): string {
  const csp = `default-src 'none'; style-src ${ctx.cspSource} 'nonce-${ctx.nonce}'; script-src 'nonce-${ctx.nonce}';`;
  const isMap = initialTab === "map";
  const tabs = `<div class="tabbar" role="tablist" aria-label="Viste mappa">` +
    `<button class="tab-btn${isMap ? " is-active" : ""}" role="tab" aria-selected="${isMap}" data-tab="map">Mappa degli agenti</button>` +
    `<button class="tab-btn${!isMap ? " is-active" : ""}" role="tab" aria-selected="${!isMap}" data-tab="flow">Flusso Regole &amp; Modelli</button>` +
    `</div>`;
  const body = tabs +
    `<div class="tab-panel${isMap ? "" : " is-hidden"}" data-panel="map" role="tabpanel"><h2>Mappa degli agenti</h2>${renderMap(s, false)}</div>` +
    `<div class="tab-panel${!isMap ? "" : " is-hidden"}" data-panel="flow" role="tabpanel"><h2>Flusso interattivo: Harness, Modelli e Regole</h2>${renderFlowView(s)}</div>`;
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style nonce="${ctx.nonce}">${CSS}</style></head><body>${body}` +
    `<script nonce="${ctx.nonce}">${SCRIPT}\n${FLOW_SCRIPT}</script></body></html>`;
}

/** Pagina dei consumi per modello (pannello editor): stessa CSP della vista laterale. */
export function renderUsageHtml(data: UsageData | null, error: string | null, ctx: { nonce: string; cspSource: string }): string {
  const csp = `default-src 'none'; style-src ${ctx.cspSource} 'nonce-${ctx.nonce}'; script-src 'nonce-${ctx.nonce}';`;
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style nonce="${ctx.nonce}">${CSS}</style></head><body>${renderUsageBody(data, error)}` +
    `<script nonce="${ctx.nonce}">${SCRIPT}</script></body></html>`;
}

/** Pagina della mappa dei task (pannello editor): stessa CSP; `planText` nullo se PLAN.md manca. */
export function renderTaskMapHtml(planText: string | null, ctx: { nonce: string; cspSource: string }): string {
  const csp = `default-src 'none'; style-src ${ctx.cspSource} 'nonce-${ctx.nonce}'; script-src 'nonce-${ctx.nonce}';`;
  const body = renderTaskMapBody(planText === null ? null : buildTaskMap(planText));
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style nonce="${ctx.nonce}">${CSS}</style></head><body>${body}` +
    `<script nonce="${ctx.nonce}">${SCRIPT}\n${TASKMAP_SCRIPT}</script></body></html>`;
}
