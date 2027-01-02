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
  private again = false;
  private panel?: vscode.WebviewPanel;
  private mapTab: "map" | "flow" = "map";
  private usagePanel?: vscode.WebviewPanel;
  private taskMapPanel?: vscode.WebviewPanel;
  private taskMapKey = "";
  private usage: UsageData | null = null;
  private usageError: string | null = null;
  private usageBusy = false;
  /** Called on each new snapshot (to reattach the watchers if the repository changes). */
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

  /** Opens (or brings to front) the large map panel. */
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

  /** Opens the map panel directly on the Rules & Models Flow view. */
  openFlow(): void {
    this.openMap("flow");
  }

  /** Opens (or brings to front) the plan's task map panel. */
  openTaskMap(): void {
    if (this.taskMapPanel) {
      this.taskMapPanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("harnessRelay.taskmap", "Harness Relay: task map", vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.taskMapPanel = panel;
    this.taskMapKey = "";
    panel.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    panel.onDidDispose(() => { this.taskMapPanel = undefined; });
    this.paint();
    void this.refresh();
  }

  /** Opens (or brings to front) the per-model usage panel. */
  openUsage(): void {
    if (this.usagePanel) {
      this.usagePanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel("harnessRelay.usage", "Harness Relay: usage per model", vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.usagePanel = panel;
    panel.webview.onDidReceiveMessage((m: unknown) => this.onMessage(m));
    panel.onDidDispose(() => { this.usagePanel = undefined; });
    this.paint();
    void this.refreshUsage();
  }

  /** Asynchronous, incremental usage computation: does not block the extension; one at a time. */
  async refreshUsage(): Promise<void> {
    if (this.usageBusy) return;
    this.usageBusy = true;
    try {
      this.usage = await collectUsage({ relayDirs: knownRelayDirs(this.snap?.common ?? null) });
      this.usageError = null;
    } catch (e) {
      this.usageError = `usage not available: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 120) : "error"}`;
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

  /** Refresh: if one is in progress, skip. */
  async refresh(): Promise<void> {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      this.snap = await collect(this.repoDir());
      this.onSnapshot?.(this.snap.common);
      this.paint();
      void this.refreshUsage();
    } finally {
      this.busy = false;
      // a change arrived while collecting: do not lose it
      if (this.again) { this.again = false; void this.refresh(); }
    }
  }

  /** The only network access: on click only. */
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
      // If the plan has not changed the page is not rewritten: filters, zoom and focus are kept.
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
