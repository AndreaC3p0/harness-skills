import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { briefPath } from "./core/collect";
import { watchTargets } from "./core/watch";
import { registerTaskCommands } from "./taskmenu";
import { StatusView } from "./view";

export function activate(ctx: vscode.ExtensionContext): void {
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  bar.command = "harnessRelay.view.focus";
  bar.text = "$(pulse) Harness Relay";

  const open = async (file: string | null, what: string): Promise<void> => {
    if (!file || !fs.existsSync(file)) {
      void vscode.window.showWarningMessage(`${what}: file not found.`);
      return;
    }
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
  };

  let view!: StatusView;
  const dispatch = (cmd: string, task?: unknown): void => {
    // Only known commands arrive from the webview; each argument is validated further below.
    void vscode.commands.executeCommand(`harnessRelay.${cmd}`, task);
  };
  view = new StatusView(ctx.extensionUri, bar, dispatch);

  const reg = (name: string, fn: (...a: unknown[]) => unknown) =>
    ctx.subscriptions.push(vscode.commands.registerCommand(`harnessRelay.${name}`, fn));
  reg("refresh", () => view.refresh());
  reg("openMap", () => view.openMap("map"));
  reg("openFlow", () => view.openFlow());
  reg("openUsage", () => view.openUsage());
  reg("openTaskMap", () => view.openTaskMap());
  registerTaskCommands(ctx, view);
  reg("checkRemote", () => view.runCheckRemote());
  reg("openPlan", () => { const t = view.top(); return open(t && path.join(t, ".agents", "PLAN.md"), "Piano"); });
  reg("openHandoff", () => { const t = view.top(); return open(t && path.join(t, ".agents", "HANDOFF.md"), "Handoff"); });
  reg("openBrief", (task: unknown) => {
    const c = view.common();
    return open(c ? briefPath(c, task) : null, "Brief");
  });

  ctx.subscriptions.push(
    bar,
    vscode.window.registerWebviewViewProvider("harnessRelay.view", view),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("harnessRelay") && void view.refresh()),
  );

  const watcher = vscode.workspace.createFileSystemWatcher("**/.agents/PLAN.md");
  watcher.onDidChange(() => void view.refresh());
  watcher.onDidCreate(() => void view.refresh());
  watcher.onDidDelete(() => void view.refresh());
  ctx.subscriptions.push(watcher);

  // Agent state changes: sessions, locks, relay, quotas and sub-agent transcripts. Throttled, not
  // debounced: transcripts are written continuously and a debounce would never fire.
  let pending: NodeJS.Timeout | undefined;
  const soon = (): void => {
    pending ??= setTimeout(() => { pending = undefined; void view.refresh(); }, 2000);
  };
  let stateWatchers: vscode.Disposable[] = [];
  let watched: string | null = null;
  const drop = (): void => { stateWatchers.forEach((w) => w.dispose()); stateWatchers = []; };
  view.onSnapshot = (common) => {
    if (common === watched) return;
    watched = common;
    drop();
    if (!common) return;
    for (const [dir, pattern] of watchTargets(common)) {
      // outside the workspace only «**» patterns are recursive: one watcher per folder
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), pattern));
      w.onDidChange(soon);
      w.onDidCreate(soon);
      w.onDidDelete(soon);
      stateWatchers.push(w);
    }
  };
  ctx.subscriptions.push({ dispose: () => { drop(); if (pending) clearTimeout(pending); } });

  let timer: NodeJS.Timeout | undefined;
  const schedule = (): void => {
    if (timer) clearInterval(timer);
    const s = Math.max(10, vscode.workspace.getConfiguration("harnessRelay").get<number>("refreshSeconds", 30));
    timer = setInterval(() => void view.refresh(), s * 1000);
  };
  schedule();
  ctx.subscriptions.push(
    { dispose: () => timer && clearInterval(timer) },
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("harnessRelay.refreshSeconds") && schedule()),
  );
  void view.refresh();
}

export function deactivate(): void {}
