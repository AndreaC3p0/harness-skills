import * as crypto from "node:crypto";
import * as vscode from "vscode";
import * as path from "node:path";
import { checkRemote, collect, readSmall, RemoteCheck, Snapshot } from "./core/collect";
import { renderHtml, renderMapHtml, renderTaskMapHtml, renderUsageHtml, statusBar } from "./core/render";
import { collectUsage, knownRelayDirs, UsageData } from "./core/usagecollect";

const COMMANDS = new Set(["refresh", "openPlan", "openHandoff", "openBrief", "checkRemote", "openMap", "openFlow", "openTask", "openUsage", "openTaskMap", "startTask", "startParallel"]);

export class StatusView implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private snap?: Snapshot;
  private check: RemoteCheck | null = null;
  private checking = false;
  private busy = false;
  private panel?: vscode.WebviewPanel;
  private mapTab: "map" | "flow" = "map";
  private usagePanel?: vscode.WebviewPanel;
  private taskMapPanel?: vscode.WebviewPanel;
  private taskMapKey = "";
  private usage: UsageData | null = null;
  private usageError: string | null = null;
  private usageBusy = false;
  /** Chiamata a ogni nuovo snapshot (per riagganciare i watcher se cambia il repository). */
  onSnapshot?: (common: string | null) => void;

  constructor(
    private readonly extUri: vscode.Uri,
    private readonly bar: vscode.StatusBarItem,
    private readonly dispatch: (cmd: string, task?: unknown) => void,
  ) {}

  repoDir(): string {
    const cfg = vscode.workspace.getConfiguration("harnessRelay").get<string>("repository", "").trim();
    if (cfg) return cfg;
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
  }

  top(): string | null {
    return this.snap?.top ?? null;
  }
  common(): string | null {
    return this.snap?.common ?? null;
  }
  reviewIds(): Set<string> {
    if (!this.snap?.relay.ok || this.snap.relay.value.kind !== "ok") return new Set();
    return new Set((this.snap.relay.value.status.strategy ?? []).filter((x) => x.stato === "review").map((x) => x.id));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extUri, "media")] };
    view.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    view.onDidChangeVisibility(() => view.visible && void this.refresh());
    this.paint();
    void this.refresh();
  }

  /** Apre (o porta in primo piano) il pannello con la mappa grande. */
  openMap(tab: "map" | "flow" = "map"): void {
    this.mapTab = tab;
    if (this.panel) {
      this.paint();
      this.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("harnessRelay.map", "Mappa degli agenti", vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.panel = panel;
    panel.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    panel.onDidDispose(() => { this.panel = undefined; });
    this.paint();
    void this.refresh();
  }

  /** Apre il pannello della mappa direttamente sulla vista Flusso Regole & Modelli. */
  openFlow(): void {
    this.openMap("flow");
  }

  /** Apre (o porta in primo piano) il pannello con la mappa dei task del piano. */
  openTaskMap(): void {
    if (this.taskMapPanel) {
      this.taskMapPanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("harnessRelay.taskmap", "Harness Relay: mappa dei task", vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.taskMapPanel = panel;
    this.taskMapKey = "";
    panel.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    panel.onDidDispose(() => { this.taskMapPanel = undefined; });
    this.paint();
    void this.refresh();
  }

  /** Apre (o porta in primo piano) il pannello dei consumi per modello. */
  openUsage(): void {
    if (this.usagePanel) {
      this.usagePanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("harnessRelay.usage", "Harness Relay: consumi per modello", vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.usagePanel = panel;
    panel.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    panel.onDidDispose(() => { this.usagePanel = undefined; });
    this.paint();
    void this.refreshUsage();
  }

  /** Calcolo asincrono e incrementale dei consumi: non blocca l'estensione; uno alla volta. */
  async refreshUsage(): Promise<void> {
    if (this.usageBusy) return;
    this.usageBusy = true;
    try {
      this.usage = await collectUsage({ relayDirs: knownRelayDirs(this.snap?.common ?? null) });
      this.usageError = null;
    } catch (e) {
      this.usageError = `consumi non disponibili: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 120) : "errore"}`;
    } finally {
      this.usageBusy = false;
    }
    this.paint();
  }

  private onMessage(m: unknown): void {
    if (typeof m !== "object" || m === null) return;
    const { cmd, task } = m as { cmd?: unknown; task?: unknown };
    if (typeof cmd !== "string" || !COMMANDS.has(cmd)) return;
    this.dispatch(cmd, task);
  }

  /** Aggiornamento: se uno è in corso, salta. */
  async refresh(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.snap = await collect(this.repoDir());
      this.onSnapshot?.(this.snap.common);
      this.paint();
      void this.refreshUsage();
    } finally {
      this.busy = false;
    }
  }

  /** Unico accesso alla rete: solo su clic. */
  async runCheckRemote(): Promise<void> {
    const remotes = this.snap?.remote.ok ? this.snap.remote.value.remotes : [];
    const top = this.snap?.top;
    if (!top || remotes.length === 0 || this.checking) return;
    const r = remotes.find((x) => x.name === "origin") ?? remotes[0];
    this.checking = true;
    this.paint();
    try {
      this.check = await checkRemote(top, r.name);
    } finally {
      this.checking = false;
      this.paint();
    }
  }

  private paint(): void {
    if (!this.snap) return;
    const sb = statusBar(this.snap, this.check);
    this.bar.text = sb.text;
    this.bar.tooltip = sb.tooltip;
    this.bar.backgroundColor = sb.warn ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
    this.bar.show();
    if (this.panel) {
      const n = crypto.randomBytes(16).toString("base64");
      this.panel.webview.html = renderMapHtml(this.snap, { nonce: n, cspSource: this.panel.webview.cspSource }, this.mapTab);
    }
    if (this.taskMapPanel) {
      let text: string | null = null;
      try { text = this.snap.top ? readSmall(path.join(this.snap.top, ".agents", "PLAN.md")) : null; } catch { text = null; }
      const n = crypto.randomBytes(16).toString("base64");
      const html = renderTaskMapHtml(text, { nonce: n, cspSource: this.taskMapPanel.webview.cspSource });
      // Se il piano non è cambiato non si riscrive la pagina: si conservano filtri, zoom e fuoco.
      const key = html.split(n).join("");
      if (key !== this.taskMapKey) {
        this.taskMapKey = key;
        this.taskMapPanel.webview.html = html;
      }
    }
    if (this.usagePanel) {
      const n = crypto.randomBytes(16).toString("base64");
      this.usagePanel.webview.html = renderUsageHtml(this.usage, this.usageError, { nonce: n, cspSource: this.usagePanel.webview.cspSource });
    }
    if (!this.view) return;
    const nonce = crypto.randomBytes(16).toString("base64");
    this.view.webview.html = renderHtml(this.snap, { nonce, cspSource: this.view.webview.cspSource, check: this.check, checking: this.checking,
      usage: { data: this.usage, error: this.usageError } });
  }
}
