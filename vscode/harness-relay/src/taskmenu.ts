// Menu di un task (brief, log delle sessioni, eventi del relay, interrompi, riavvia) e log in tempo reale.
// Sola lettura dei file; le azioni passano dal relay (`agents-relay stop|restart <task>`) con execFile.
import { execFile } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { briefPath, readSmall } from "./core/collect";
import { disjointParallelBatch, parsePlan, summarizePlan } from "./core/plan";
import {
  EVENTS_TAIL, eventLinesFor, isSessionLive, MAX_LOG_READ, readFrom, readTailText, safeLogPath, TaskLog, taskLogs,
} from "./core/logs";
import { processExists } from "./core/sessions";
import { escapeHtml, isValidTaskId, sanitizeOutput } from "./core/util";
import type { StatusView } from "./view";

const SCHEME = "harness-relay-log";
const LIVE_TAIL = 256 * 1024;

const relayDir = (common: string): string => path.join(common, "agents", "relay");
const readEvents = (common: string): string => readTailText(path.join(relayDir(common), "log"), EVENTS_TAIL)?.text ?? "";

/** Documenti virtuali in sola lettura: un log (coda se oltre 1 MiB) o le righe degli eventi di un task. */
class LogProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly view: StatusView) {}
  provideTextDocumentContent(uri: vscode.Uri): string {
    const common = this.view.common();
    if (!common) return "repository non trovato";
    const log = /^\/log\/([^/]+)$/.exec(uri.path);
    if (log) {
      const file = safeLogPath(relayDir(common), log[1]);
      if (!file) return "log non valido o fuori dalla directory del relay";
      const r = readTailText(file, MAX_LOG_READ);
      if (!r) return "log non trovato";
      return (r.truncated ? `[... solo la coda: ultimo MiB di ${log[1]} ...]\n` : "") + r.text;
    }
    const ev = /^\/events\/([^/]+)\.txt$/.exec(uri.path);
    if (ev && isValidTaskId(ev[1])) {
      const lines = eventLinesFor(readEvents(common), ev[1]);
      return lines.length ? lines.join("\n") + "\n" : `nessun evento del relay cita ${ev[1]}`;
    }
    return "documento non valido";
  }
}

async function showDoc(uri: vscode.Uri): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: true });
}

const liveLogs = new Map<string, vscode.WebviewPanel>();

/** Pannello con la coda del log, aggiornato in streaming finché la sessione è viva. */
function openLive(view: StatusView, log: TaskLog): void {
  const common = view.common();
  const file = common ? safeLogPath(relayDir(common), log.file) : null;
  if (!common || !file) {
    void vscode.window.showWarningMessage("Log non valido o non trovato.");
    return;
  }
  const old = liveLogs.get(file);
  if (old) {
    old.reveal();
    return;
  }
  const panel = vscode.window.createWebviewPanel("harnessRelay.log", `Log ${log.file}`, vscode.ViewColumn.Active,
    { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
  liveLogs.set(file, panel);
  const nonce = crypto.randomBytes(16).toString("base64");
  const csp = `default-src 'none'; style-src ${panel.webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';`;
  panel.webview.html = `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style nonce="${nonce}">body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);margin:0;padding:0 8px}` +
    `#st{position:sticky;top:0;background:var(--vscode-editor-background);padding:4px 0;color:var(--vscode-descriptionForeground)}` +
    `pre{font-family:var(--vscode-editor-font-family);font-size:var(--vscode-editor-font-size);white-space:pre-wrap;word-break:break-word;margin:0}</style></head>` +
    `<body><div id="st" role="status">${escapeHtml(log.file)}</div><pre id="log"></pre><script nonce="${nonce}">` +
    `const api=acquireVsCodeApi();const pre=document.getElementById('log');const st=document.getElementById('st');` +
    `window.addEventListener('message',function(ev){const m=ev.data;if(!m||typeof m!=='object')return;` +
    `const near=window.innerHeight+window.scrollY>=document.body.scrollHeight-40;` +
    `if(m.type==='reset')pre.textContent=String(m.text||'');else if(m.type==='append'){pre.textContent+=String(m.text||'');` +
    `if(pre.textContent.length>600000)pre.textContent=pre.textContent.slice(-500000);}` +
    `if(typeof m.status==='string')st.textContent=m.status;if(near)window.scrollTo(0,document.body.scrollHeight);});` +
    `api.postMessage({ready:true});</script></body></html>`;

  let offset = 0;
  let timer: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;
  let closed = false;
  let ended = false;
  const stateFile = path.join(relayDir(common), "state.json");
  const status = (): { live: boolean; text: string } => {
    const live = isSessionLive(readSmall(stateFile), log, processExists);
    return { live, text: `${log.file}: ${live ? "sessione in corso, log in tempo reale" : "sessione terminata"}` };
  };
  const stop = (): void => {
    ended = true;
    if (timer) clearInterval(timer);
    watcher?.close();
    timer = undefined;
    watcher = undefined;
  };
  const pump = (first = false): void => {
    if (closed) return;
    try {
      const s = status();
      if (first) {
        const tail = readTailText(file, LIVE_TAIL);
        offset = fs.statSync(file).size;
        void panel.webview.postMessage({ type: "reset", text: (tail?.truncated ? "[... solo la coda ...]\n" : "") + (tail?.text ?? ""), status: s.text });
      } else {
        const r = readFrom(file, offset, LIVE_TAIL);
        offset = r.offset;
        void panel.webview.postMessage({ type: r.reset ? "reset" : "append", text: r.text, status: s.text });
      }
      if (!s.live && !first) stop(); // sessione terminata e coda letta: lo streaming si ferma
    } catch {
      stop();
    }
  };
  panel.webview.onDidReceiveMessage((m: unknown) => {
    if (typeof m !== "object" || m === null || (m as { ready?: unknown }).ready !== true || ended) return;
    pump(true);
    if (!status().live) {
      stop();
      return;
    }
    timer = setInterval(() => pump(), 1000); // riserva: fs.watch non è affidabile ovunque
    try {
      watcher = fs.watch(file, () => pump());
      watcher.on("error", () => watcher?.close());
    } catch { /* resta il polling */ }
  });
  panel.onDidDispose(() => {
    closed = true;
    stop();
    liveLogs.delete(file);
  });
}

type Act = { run: () => void | Promise<void> };
const fmtStart = (iso: string): string => iso.slice(5, 16).replace("T", " ");

/** Esegue un comando del relay con argomenti fissi e l'id del task validato; mostra l'esito senza URL né percorsi. */
async function relayAction(view: StatusView, verb: "stop" | "restart" | "start", task: string): Promise<void> {
  const top = view.top();
  if (!top || !isValidTaskId(task)) return;
  const label = verb === "stop"
    ? "Interrompere la sessione che lavora"
    : verb === "restart" ? "Riavviare" : "Avviare";
  const detail = verb === "stop"
    ? "Termina solo il processo avviato dal relay su questo task (non le sessioni interattive) e impedisce il rilancio automatico fino al riavvio."
    : verb === "restart"
      ? "Riabilita il task, ferma l'eventuale processo, chiede di riprendere il suo branch e lancia subito un passo del relay."
      : "Avvia il task sull'engine disponibile (anche in parallelo su un proprio worktree).";
  const yes = verb === "stop" ? "Interrompi" : verb === "restart" ? "Riavvia" : "Avvia";
  if ((await vscode.window.showWarningMessage(`${label} ${task}?`, { modal: true, detail }, yes)) !== yes) return;
  const r = await new Promise<{ ok: boolean; text: string }>((resolve) => {
    execFile("agents-relay", [verb, task], { cwd: top, timeout: 90_000, maxBuffer: 64 * 1024, encoding: "utf8" },
      (err, stdout, stderr) => resolve({ ok: err === null, text: sanitizeOutput(err ? stderr || stdout || "operazione non riuscita" : stdout) }));
  });
  if (r.ok) void vscode.window.showInformationMessage(r.text || `${task}: fatto`);
  else void vscode.window.showWarningMessage(r.text || `${task}: operazione non riuscita`);
  void view.refresh();
}

async function startParallel(view: StatusView): Promise<void> {
  const top = view.top();
  if (!top) return;
  const text = readSmall(path.join(top, ".agents", "PLAN.md"));
  if (!text) return;
  const batch = disjointParallelBatch(summarizePlan(parsePlan(text)), view.reviewIds());
  if (batch.length === 0) {
    void vscode.window.showInformationMessage("Nessun task pronto senza conflitti di file.");
    return;
  }
  const ids = batch.map((t) => t.id);
  const yes = `Avvia ${ids.length} task`;
  const ans = await vscode.window.showWarningMessage(
    `Avviare in parallelo ${ids.join(", ")}?`,
    { modal: true, detail: "Ogni task ha file disgiunti dai task attivi e verrà avviato sul proprio worktree." },
    yes,
  );
  if (ans !== yes) return;
  const notes: string[] = [];
  for (const id of ids) {
    const r = await new Promise<{ ok: boolean; text: string }>((resolve) => {
      execFile("agents-relay", ["start", id], { cwd: top, timeout: 90_000, maxBuffer: 64 * 1024, encoding: "utf8" },
        (err, stdout, stderr) => resolve({ ok: err === null, text: sanitizeOutput(err ? stderr || stdout || "errore" : stdout) }));
    });
    notes.push(`${id}: ${r.ok ? (r.text || "avviato") : r.text}`);
  }
  void vscode.window.showInformationMessage(notes.join(" · "));
  void view.refresh();
}

async function taskMenu(view: StatusView, task: unknown): Promise<void> {
  const common = view.common();
  if (!common || !isValidTaskId(task)) return;
  const items: (vscode.QuickPickItem & Partial<Act>)[] = [];
  const brief = briefPath(common, task);
  if (brief && fs.existsSync(brief)) {
    items.push({ label: "$(file) Brief del task", detail: "apre il brief", run: () => showDoc(vscode.Uri.file(brief)) });
  }
  const events = readEvents(common);
  const state = readSmall(path.join(relayDir(common), "state.json"));
  for (const l of taskLogs(events, task)) {
    const live = isSessionLive(state, l, processExists);
    items.push({
      label: `$(${live ? "sync~spin" : "output"}) ${l.engine === "copilot" ? "Copilot" : "Antigravity"} · ${fmtStart(l.time)}`,
      description: [l.model, live ? "in corso" : "terminata"].filter(Boolean).join(" · "),
      detail: live ? `${l.file}: si aggiorna in tempo reale` : `${l.file}: sola lettura`,
      run: () => (live ? openLive(view, l) : showDoc(vscode.Uri.parse(`${SCHEME}:/log/${l.file}`))),
    });
  }
  items.push({ label: `$(list-flat) Eventi del relay per ${task}`, detail: "le sole righe del log eventi che citano il task",
    run: () => showDoc(vscode.Uri.parse(`${SCHEME}:/events/${task}.txt`)) });
  items.push({ label: "", kind: vscode.QuickPickItemKind.Separator });
  items.push({ label: "$(play) Avvia il task", detail: "avvia il task sull'engine disponibile, anche in parallelo (chiede conferma)",
    run: () => relayAction(view, "start", task) });
  items.push({ label: "$(debug-stop) Interrompi la sessione", detail: "ferma il processo del relay su questo task (chiede conferma)",
    run: () => relayAction(view, "stop", task) });
  items.push({ label: "$(debug-restart) Riavvia il task", detail: "lo riabilita e lo riprende dal suo branch (chiede conferma)",
    run: () => relayAction(view, "restart", task) });
  const pick = await vscode.window.showQuickPick(items, { title: `Task ${task}`, placeHolder: "Brief, log delle sessioni o azioni" });
  await pick?.run?.();
}

export function registerTaskCommands(ctx: vscode.ExtensionContext, view: StatusView): void {
  ctx.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, new LogProvider(view)),
    vscode.commands.registerCommand("harnessRelay.openTask", (task: unknown) => taskMenu(view, task)),
    vscode.commands.registerCommand("harnessRelay.startTask", (task: unknown) =>
      typeof task === "string" ? relayAction(view, "start", task) : undefined),
    vscode.commands.registerCommand("harnessRelay.startParallel", () => startParallel(view)),
    { dispose: () => [...liveLogs.values()].forEach((p) => p.dispose()) },
  );
}
