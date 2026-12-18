import { test } from "node:test";
import * as assert from "node:assert/strict";
import { renderFlowView } from "../src/core/flowsvg";
import { renderMapHtml } from "../src/core/render";
import { fail, ok } from "../src/core/util";
import type { Snapshot } from "../src/core/collect";

const NOW = 100_000;

function makeSnap(over: Record<string, unknown> = {}): Snapshot {
  return {
    now: NOW, top: "/t", common: "/c",
    relay: ok({
      kind: "ok",
      status: {
        holder: "claude-code", reason: "r", since: NOW - 1800, lastEvent: "",
        claudeUsed5h: 25, claudeUsed7d: 10, claudeExhaustedUntil: null, yieldRequestedAt: null,
        antigravity: { state: "ok", remaining5h: 0.9, remainingWeekly: 0.8, reset5h: null, resetWeekly: null },
      },
    }),
    procs: ok([]), claudeUsage: ok(null), copilot: ok([{ name: "Copilot", remaining: 0.7 }]), copilotBlocked: ok(null),
    sessions: ok([]), locks: ok([]), mergeLock: ok(null), quotaSigns: ok([]),
    plan: ok({ counts: { todo: 1, "in-progress": 0, review: 0, done: 0 }, inProgress: [], review: [], ready: [], blocked: [] }),
    briefs: {}, log: ok([]), rulesVersion: ok("2.13.0"), remote: fail("x"),
    ...over,
  } as unknown as Snapshot;
}

test("flowsvg: contiene harness, modelli per tier, fasi e scenari", () => {
  const html = renderFlowView(makeSnap());
  for (const needle of [
    "Claude Code", "Antigravity", "Copilot CLI", "Codex",
    "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5",
    "gemini-4-carbon-high", "gemini-4-neon-medium", "gemini-4-hydrogen-medium",
    "nvidia/moonshotai/kimi-k3.1-pro", "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
    "1. Pianificazione", "2. Coding &amp; Worktree", "3. Sicurezza &amp; Segreti", "4. Revisione &amp; Escalation", "5. Merge &amp; Handoff",
    "Ciclo Standard", "Relay &amp; Quota", "Sicurezza &amp; Sandbox", "Bocciatura &amp; Escalation",
  ]) {
    assert.ok(html.includes(needle), `manca: ${needle}`);
  }
});

test("flowsvg: scenario live segue quota esaurita e revisioni", () => {
  const relayHtml = renderFlowView(makeSnap({
    relay: ok({
      kind: "ok",
      status: {
        holder: "antigravity", reason: "yield", since: NOW - 100, lastEvent: "",
        claudeUsed5h: 100, claudeUsed7d: 50, claudeExhaustedUntil: NOW + 3600, yieldRequestedAt: null,
        antigravity: { state: "ok", remaining5h: 0.9, remainingWeekly: 0.8, reset5h: null, resetWeekly: null },
      },
    }),
  }));
  assert.match(relayHtml, /data-live-scenario="relay"/);

  const reviewHtml = renderFlowView(makeSnap({
    plan: ok({
      counts: { todo: 0, "in-progress": 0, review: 1, done: 0 },
      inProgress: [], review: [{ id: "T074", state: "review", deps: [], tier: "standard", files: "", harness: "copilot", description: "d" }],
      ready: [], blocked: [],
    }),
  }));
  assert.match(reviewHtml, /data-live-scenario="reject"/);
});

test("renderMapHtml: espone entrambe le viste con tab, nonce CSP ed escaping", () => {
  const evil = makeSnap({
    relay: ok({
      kind: "ok",
      status: {
        holder: "<script>alert(1)</script>", reason: "r", since: NOW - 100, lastEvent: "",
        claudeUsed5h: 10, claudeUsed7d: 10, claudeExhaustedUntil: null, yieldRequestedAt: null,
      },
    }),
  });
  const html = renderMapHtml(evil, { nonce: "NONCE123", cspSource: "vscode-webview:" }, "flow");
  assert.ok(html.includes('data-tab="map"'));
  assert.ok(html.includes('data-tab="flow"'));
  assert.ok(html.includes('class="tab-btn is-active" role="tab" aria-selected="true" data-tab="flow"'));
  assert.ok(html.includes('nonce="NONCE123"'));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});
