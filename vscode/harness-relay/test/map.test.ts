import { test } from "node:test";
import * as assert from "node:assert/strict";
import { buildMap, formatDuration, normHarness } from "../src/core/map";
import { renderMap } from "../src/core/mapsvg";
import { parseRelayOutput, parseRelayProcs } from "../src/core/relay";
import { renderBody } from "../src/core/render";
import { fail, ok } from "../src/core/util";
import type { Snapshot } from "../src/core/collect";

const NOW = 100_000;
const task = (id: string, state: string, harness: string, extra = {}) =>
  ({ id, state, deps: [], tier: "standard", files: "", harness, description: `desc ${id}`, ...extra });
const sess = (id: string, harness: string, branch: string, active = true) =>
  ({ id, harness, model: "m-" + harness, pid: null, branch, worktree: "/w", started: NOW - 7200, heartbeat: NOW - 60, active });

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    now: NOW, top: "/t", common: "/c",
    relay: ok({ kind: "ok", status: { holder: "claude-code", reason: "r", since: NOW - 3600, lastEvent: "", claudeUsed5h: 30, claudeUsed7d: 10,
      claudeExhaustedUntil: null, yieldRequestedAt: null,
      antigravity: { state: "low", remaining5h: 1, remainingWeekly: 0.1, reset5h: null, resetWeekly: null } } }),
    procs: ok([]), claudeUsage: ok(null), copilot: ok([{ name: "Copilot", remaining: 0.5 }]), copilotBlocked: ok(null),
    sessions: ok([]), locks: ok([]), mergeLock: ok(null), quotaSigns: ok([]),
    plan: ok({ counts: { todo: 0, "in-progress": 0, review: 0, done: 0 }, inProgress: [], review: [], ready: [], blocked: [] }),
    briefs: {}, log: ok([]), rulesVersion: ok("1"), remote: fail("x"),
    ...over,
  } as unknown as Snapshot;
}
const plan = (inProgress: unknown[], review: unknown[] = [], ready: unknown[] = [], blocked: unknown[] = []) =>
  ok({ counts: {}, inProgress, review, ready, blocked });

test("map: engines with quota, holder and state", () => {
  const m = buildMap(snap());
  const claude = m.nodes.find((n) => n.id === "e:claude-code")!;
  assert.equal(claude.holder, true);
  assert.equal(claude.state, "ok");
  assert.match(claude.sub, /70% remaining/);
  assert.equal(m.nodes.find((n) => n.id === "e:antigravity")!.state, "low");
  assert.equal(m.nodes.find((n) => n.id === "e:copilot")!.holder, false);
  assert.equal(normHarness("Claude Code"), "claude-code");
  assert.equal(normHarness("-"), "");
  assert.equal(formatDuration(7200), "2 h");
});

test("map: exhausted engine", () => {
  const s = snap({ relay: ok({ kind: "ok", status: { holder: "antigravity", reason: "", since: null, lastEvent: "", claudeUsed5h: 100,
    claudeUsed7d: 40, claudeExhaustedUntil: NOW + 600, yieldRequestedAt: null, antigravity: null } }) });
  const m = buildMap(s);
  assert.equal(m.nodes.find((n) => n.id === "e:claude-code")!.state, "exhausted");
  assert.equal(m.nodes.find((n) => n.id === "e:antigravity")!.holder, true);
});

test("map: lock, branch and process link the task to its source", () => {
  const s = snap({
    sessions: ok([sess("a1", "claude-code", "agent/claude-code/T1"), sess("a2", "claude-code", "agent/claude-code/T2"), sess("old", "claude-code", "x", false)]),
    locks: ok([{ task: "T1", session: "a1", active: true, since: NOW - 600 }]),
    procs: ok([{ harness: "copilot", pid: 5, alive: true, since: NOW - 300, model: "gpt", task: "T3" }]),
    plan: plan([task("T1", "in-progress", "claude-code"), task("T2", "in-progress", "claude-code"), task("T3", "in-progress", "copilot")]),
  });
  const m = buildMap(s);
  assert.ok(!m.nodes.some((n) => n.id === "s:old"));
  const link = (to: string) => m.edges.find((x) => x.to === to && x.from !== "e:claude-code" && x.from !== "e:copilot");
  assert.equal(link("t:T1")?.from, "s:a1");
  assert.match(m.nodes.find((n) => n.id === "t:T1")!.title, /collegamento: lock/);
  assert.equal(m.nodes.find((n) => n.id === "t:T1")!.since, NOW - 600);
  assert.equal(link("t:T2")?.from, "s:a2");
  assert.match(m.nodes.find((n) => n.id === "t:T2")!.title, /collegamento: branch/);
  assert.equal(link("t:T3")?.from, "p:copilot");
  assert.equal(m.edges.find((x) => x.from === "e:claude-code" && x.to === "s:a1")?.kind, "work");
  assert.equal(m.stalled, 0);
});

test("map: in-progress task with nobody working on it is stalled", () => {
  const m = buildMap(snap({ plan: plan([task("T9", "in-progress", "antigravity")], [task("T8", "review", "claude-code")]) }));
  const t = m.nodes.find((n) => n.id === "t:T9")!;
  assert.equal(t.state, "stalled");
  assert.match(t.sub, /FERMO/);
  assert.equal(m.stalled, 1);
  assert.ok(!m.edges.some((x) => x.to === "t:T9"));
  const r = m.nodes.find((n) => n.id === "t:T8")!;
  assert.equal(r.state, "review");
  assert.equal(m.edges.find((x) => x.to === "t:T8")?.kind, "review");
});

test("map: dead process absent; a live process supports the task of its harness", () => {
  const dead = [{ harness: "antigravity", pid: 7, alive: false, since: 1, model: "", task: "" }];
  const live = [{ harness: "antigravity", pid: 7, alive: true, since: 1, model: "", task: "" }];
  const p = plan([task("T5", "in-progress", "antigravity")]);
  const a = buildMap(snap({ procs: ok(dead), plan: p }));
  assert.ok(!a.nodes.some((n) => n.kind === "process"));
  assert.equal(a.stalled, 1);
  const b = buildMap(snap({ procs: ok(live), plan: p }));
  assert.ok(b.nodes.some((n) => n.id === "p:antigravity"));
  const ed = b.edges.find((x) => x.to === "t:T5")!;
  assert.equal(ed.from, "p:antigravity");
  assert.equal(ed.inferred, true);
  assert.equal(b.stalled, 0);
  const st = parseRelayProcs(JSON.stringify({ agy_pid: 7, last_agy_wake: 5, copilot_pid: 8, copilot_last: { model: "m", task: "T1" } }), (x) => x === 7);
  assert.deepEqual(st.map((x) => [x.harness, x.alive, x.task]), [["antigravity", true, ""], ["copilot", false, "T1"]]);
  assert.deepEqual(parseRelayProcs("rotto", () => true), []);
});

test("map: ready and waiting collapsed", () => {
  const m = buildMap(snap({ plan: plan([], [], [task("T1", "todo", ""), task("T2", "todo", "", { tier: "frontier" })],
    [{ task: task("T3", "todo", ""), waiting: ["T1"] }]) }));
  const w = m.nodes.find((n) => n.id === "w:ready")!;
  assert.equal(w.label, "2 ready, waiting");
  assert.match(w.sub, /frontier 1 · standard 1/);
  assert.ok(m.nodes.some((n) => n.id === "w:blocked"));
});

const withStrategy = (strategy: unknown, over: Record<string, unknown> = {}): Snapshot => {
  const base = snap();
  const r = base.relay as unknown as { value: { status: Record<string, unknown> } };
  return snap({ relay: ok({ kind: "ok", status: { ...r.value.status, strategy } }), ...over });
};
const entry = (id: string, extra = {}) =>
  ({ id, stato: "todo", tier: "standard", effort: "M", engine: "copilot", wait: false, reason: "adeguato, costo minimo", model: "kimi-k2", ...extra });

test("map: todo task worked by Copilot appears with an animated edge", () => {
  const s = snap({
    procs: ok([{ harness: "copilot", pid: 5, alive: true, since: NOW - 300, model: "kimi", task: "T106" }]),
    plan: plan([], [], [task("T106", "todo", "")]),
  });
  const m = buildMap(s);
  const n = m.nodes.find((x) => x.id === "t:T106")!;
  assert.equal(n.state, "working");
  assert.ok(m.edges.some((x) => x.from === "p:copilot" && x.to === "t:T106" && x.kind === "work"));
  assert.ok(!m.nodes.some((x) => x.id === "w:ready"));
  // also a task waiting for dependencies, if worked by a session with branch agent/...
  const m2 = buildMap(snap({
    sessions: ok([sess("a1", "claude-code", "agent/claude-code/T9")]),
    plan: plan([], [], [], [{ task: task("T9", "todo", ""), waiting: ["T1"] }]),
  }));
  assert.equal(m2.nodes.find((x) => x.id === "t:T9")!.state, "working");
  assert.ok(m2.edges.some((x) => x.to === "t:T9" && x.kind === "work"));
  // a done task does not appear
  assert.ok(!buildMap(snap({ procs: ok([{ harness: "copilot", pid: 5, alive: true, since: null, model: "", task: "T7" }]),
    plan: plan([], [], []) })).nodes.some((x) => x.id === "t:T7"));
});

test("map: queue from the strategy with engine, wait and +N", () => {
  const strat = [entry("T1"), entry("T2", { engine: "", wait: true, reason: "attesa del ripristino: claude-code", model: "" }),
    ...[3, 4, 5, 6, 7, 8].map((i) => entry(`T${i}`, { engine: "antigravity", model: "" }))];
  const m = buildMap(withStrategy(strat, { plan: plan([], [], [task("T1", "todo", "")]) }));
  const q1 = m.nodes.find((x) => x.id === "q:T1")!;
  assert.match(q1.sub, /→ copilot \(kimi-k2\)/);
  assert.ok(m.edges.some((x) => x.from === "e:copilot" && x.to === "q:T1" && x.kind === "queue"));
  const q2 = m.nodes.find((x) => x.id === "q:T2")!;
  assert.match(q2.sub, /waiting: attesa del ripristino/);
  assert.match(q2.title, /attesa del ripristino: claude-code/);
  assert.ok(!m.edges.some((x) => x.to === "q:T2"));
  assert.equal(m.nodes.filter((x) => x.id.startsWith("q:")).length, 6);
  assert.equal(m.nodes.find((x) => x.id === "w:more")!.label, "+2 queued");
  assert.ok(!m.nodes.some((x) => x.id === "w:ready"));
  // an entry that is already a node (task in progress) is not repeated in the queue
  const m2 = buildMap(withStrategy([entry("T1", { stato: "in-progress" })], { plan: plan([task("T1", "in-progress", "claude-code")]) }));
  assert.ok(!m2.nodes.some((x) => x.id === "q:T1"));
});

test("map: without a strategy the collapsed node remains", () => {
  const m = buildMap(withStrategy(undefined, { plan: plan([], [], [task("T1", "todo", "")]) }));
  assert.equal(m.nodes.find((x) => x.id === "w:ready")!.label, "1 ready, waiting");
});

test("relay: strategia difensiva", () => {
  const out = (strategy: unknown) => {
    const r = parseRelayOutput(JSON.stringify({ holder: "claude-code", strategy }), "", false);
    return r.kind === "ok" ? r.status.strategy : undefined;
  };
  assert.equal(out(undefined), null);
  assert.equal(out("x"), null);
  assert.deepEqual(out([null, 3, { id: "../x" }, { id: 5 }]), []);
  assert.deepEqual(out([{ id: "T5", tier: 3, wait: "si", engine: "copilot", reason: "ok" }]),
    [{ id: "T5", stato: "", tier: "", effort: "", engine: "copilot", wait: false, reason: "ok", model: "" }]);
});

test("svg: the wait reason is escaped", () => {
  const evil = `<img src=x onerror=alert(1)> "q" & <b>`;
  const html = renderMap(withStrategy([entry("T2", { engine: "", wait: true, reason: evil, model: "" })],
    { plan: plan([], [], [task("T2", "todo", "")]) }), false);
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<b>"));
  assert.match(html, /&lt;img/);
});

test("svg: nomi malevoli scappati", () => {
  const evil = `"><script>alert(1)</script><img src=x onerror=alert(1)>`;
  const s = snap({
    sessions: ok([sess("a1", evil, evil)]),
    locks: ok([{ task: "T1", session: "a1", active: true, since: NOW }]),
    plan: plan([task("T1", "in-progress", evil, { description: evil, tier: evil })]),
    briefs: { T1: "M" },
  });
  for (const compact of [true, false]) {
    const out = renderMap(s, compact);
    assert.ok(!out.includes("<script"), "script");
    assert.ok(!out.includes("<img"), "img");
    assert.ok(!/"><s/.test(out));
  }
  const body = renderBody(s, { nonce: "n", cspSource: "c", check: null, checking: false });
  assert.ok(!body.includes("<script>alert"));
  assert.ok(renderMap(s, false).includes('data-task="T1"'));
});

test("svg: deterministic layout, accessible, no external resources", () => {
  const s = snap({
    sessions: ok([sess("a1", "claude-code", "agent/claude-code/T1"), sess("a2", "antigravity", "agent/antigravity/T2")]),
    plan: plan([task("T1", "in-progress", "claude-code"), task("T2", "in-progress", "antigravity")]),
    briefs: { T1: "" },
  });
  const a = renderMap(s, false);
  assert.equal(renderMap(s, false), a);
  assert.equal(renderMap(structuredClone(s), false), a);
  assert.match(a, /role="img" aria-label="Agent map: 3 engines, 2 active sessions and processes, 2 tasks/);
  assert.match(a, /<ul class="maplist">/);
  assert.ok(!/https?:|href=|<image|style="/.test(a));
  assert.ok(a.includes('class="edge work"'));
  assert.ok(renderMap(s, true).includes('class="agentmap compact"'));
});

test("map: task stopped by the user is marked and clickable if it has logs", () => {
  const s = snap({
    plan: plan([task("T7", "in-progress", "copilot")]),
    stopped: { T7: NOW - 10 }, logs: { T7: 2 },
  });
  const m = buildMap(s);
  const n = m.nodes.find((x) => x.id === "t:T7")!;
  assert.equal(n.state, "stopped");
  assert.match(n.sub, /INTERROTTO/);
  assert.equal(m.stalled, 0);
  const svg = renderMap(s, false);
  assert.match(svg, /data-cmd="openTask" data-task="T7"/); // clickable for the logs even without a brief
  assert.match(svg, /stopped/);
  assert.doesNotMatch(renderMap(snap({ plan: plan([task("T8", "in-progress", "copilot")]) }), false), /data-cmd="openTask" data-task="T8"/);
});

test("svg: start-task and start-in-parallel buttons in the full map", () => {
  const s = withStrategy([entry("T2"), entry("T3")], {
    plan: plan([], [], [
      task("T2", "todo", "", { files: "`a.ts`", description: "Primo" }),
      task("T3", "todo", "", { files: "`b.ts`", description: "Secondo" }),
    ]),
  });
  const full = renderMap(s, false);
  assert.match(full, /data-cmd="startTask" data-task="T2"/);
  assert.match(full, /data-cmd="startTask" data-task="T3"/);
  assert.match(full, /data-cmd="startParallel"/);
  const compact = renderMap(s, true);
  assert.doesNotMatch(compact, /data-cmd="startTask"/);
});
