import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseAgyUsage, type Snapshot } from "../src/core/collect";
import { buildMap } from "../src/core/map";
import { buildNow, engineLines } from "../src/core/now";
import { parseDeferred } from "../src/core/plan";
import { parseRelayProcs } from "../src/core/relay";
import { renderBody, renderNow } from "../src/core/render";
import { collectSubagents, parseTail, projectDir } from "../src/core/subagents";
import { findTestRuns, parseWorktrees, testRunner } from "../src/core/testruns";
import { fail, ok } from "../src/core/util";

const NOW = 100_000;
const task = (id: string, harness = "-", state = "todo") =>
  ({ id, state, deps: [], tier: "standard", files: "", harness, description: `**desc** ${id}` });
const agent = (id: string, t: string, state = "running") =>
  ({ id, task: t, title: `${t}: <b>lavoro</b>`, model: "claude-sonnet-5-6", tool: "Bash", started: NOW - 600, last: NOW - 5, state });

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    now: NOW, top: "/t", common: "/c", relay: fail("x"), procs: ok([]), claudeUsage: ok({ used5: 4, used7: 38, reset5: null, reset7: null }),
    copilot: ok([{ name: "Copilot", remaining: 1 }]), copilotBlocked: ok(null), sessions: ok([]), locks: ok([]), mergeLock: ok(null),
    quotaSigns: ok([]), briefs: {}, log: ok([]), rulesVersion: ok("1"), remote: fail("x"),
    plan: ok({ counts: { todo: 0, "in-progress": 0, review: 0, done: 0 }, inProgress: [], review: [], ready: [task("T662"), task("T674", "copilot")], blocked: [] }),
    ...over,
  } as unknown as Snapshot;
}

test("now: a live sub-agent marks its task busy, escaped, and never «ready»", () => {
  const s = snap({ subagents: [agent("a1", "T662"), agent("a2", "T1", "finished")] });
  const m = buildNow(s);
  assert.deepEqual(m.working.map((r) => r.task), ["T662"]);
  assert.match(m.working[0].who, /Claude Code · sonnet-5-6 · sub-agent/);
  assert.equal(m.finished.length, 1);
  assert.ok(!renderNow(s).includes("<b>lavoro"));
  const html = renderBody(s, { nonce: "n", cspSource: "c", check: null, checking: false });
  assert.ok(!html.includes('data-cmd="startTask" data-task="T662"'));
  assert.ok(html.includes('data-cmd="startTask" data-task="T674"'));
  const map = buildMap(s);
  assert.ok(map.edges.some((x) => x.from === "a:a1" && x.to === "t:T662"));
});

test("now: expired claims and a dead Copilot run are not work", () => {
  const s = snap({
    locks: ok([{ task: "T294", session: "old", active: false, since: 1 }]),
    copilotRuns: { T674: { at: NOW - 60, denied: true } },
  });
  const m = buildNow(s);
  assert.equal(m.working.length, 0);
  assert.match(m.attention.map((r) => r.detail).join("\n"), /denied command/);
  assert.match(m.attention.map((r) => r.title).join("\n"), /expired sessions: T294/);
});

test("engines: sign-in needed and an exhausted model group are said as such", () => {
  assert.equal(parseAgyUsage('{"data":null,"error":"login"}')!.error, "login");
  assert.match(engineLines(snap({ agy: parseAgyUsage('{"data":null,"error":"login"}') }))[1].text, /sign-in needed: run `agy`/);
  const agy = parseAgyUsage(JSON.stringify({ data: { groups: [
    { name: "Gemini Models", buckets: [{ window: "weekly", remaining_fraction: 0.99 }] },
    { name: "Claude and GPT models", buckets: [{ window: "weekly", remaining_fraction: 0, reset_time: "2027-01-05T10:00:00Z" },
      { window: "5h", remaining_fraction: 1, disabled: true }] },
  ] } }));
  const line = engineLines(snap({ agy }))[1];
  assert.equal(line.state, "low");
  assert.match(line.text, /Gemini 99% left · Claude and GPT exhausted until 05\/01/);
});

test("sub-agents: state from the transcript, content never kept", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "now-"));
  process.env.CLAUDE_CONFIG_DIR = home;
  try {
    const dir = path.join(projectDir("/r"), "s1", "subagents");
    fs.mkdirSync(dir, { recursive: true });
    const line = (content: unknown[], stop: string) =>
      JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5-6", stop_reason: stop, content } });
    const put = (id: string, last: string, meta: object) => {
      fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
      fs.writeFileSync(path.join(dir, `agent-${id}.jsonl`), last + "\n");
    };
    put("run", line([{ type: "tool_use", name: "Edit", input: { secret: "SEGRETO" } }], "tool_use"), { description: "T663: chat" });
    put("end", line([{ type: "text", text: "SEGRETO" }], "end_turn"), { description: "Revisione T662", finished: true });
    const got = collectSubagents(["/r"], Date.now() / 1000);
    assert.deepEqual(got.map((a) => [a.id, a.task, a.state, a.tool]), [["end", "T662", "finished", ""], ["run", "T663", "running", "Edit"]]);
    assert.ok(!JSON.stringify(got).includes("SEGRETO"));
    assert.equal(collectSubagents(["/r"], Date.now() / 1000 + 3600).length, 0);
    fs.writeFileSync(path.join(dir, "agent-run.meta.json"), "null");
    assert.equal(collectSubagents(["/r"], Date.now() / 1000).length, 2);
    assert.equal(parseTail(line([{ type: "tool_use", name: "SubagentHandback" }], "tool_use")).ended, true);
  } finally {
    delete process.env.CLAUDE_CONFIG_DIR;
    fs.rmSync(home, { recursive: true });
  }
});

test("test runs: recognised by runner, grouped by worktree", () => {
  assert.equal(testRunner(["/w/.venv/bin/python", "-m", "pytest", "x"]), "pytest");
  assert.equal(testRunner(["vim", "pytest.ini"]), "");
  assert.equal(parseWorktrees("worktree /a\nHEAD x\nbranch refs/heads/agent/claude-code/T1\n")[0].branch, "agent/claude-code/T1");
  const proc = fs.mkdtempSync(path.join(os.tmpdir(), "proc-"));
  try {
    for (const pid of ["1", "2"]) {
      fs.mkdirSync(path.join(proc, pid));
      fs.symlinkSync("/repo-T662", path.join(proc, pid, "cwd"));
      fs.writeFileSync(path.join(proc, pid, "cmdline"), "python\0-m\0pytest\0");
    }
    const runs = findTestRuns([{ path: "/repo-T662", branch: "" }], proc);
    assert.deepEqual(runs.map((r) => [r.runner, r.worktree, r.task]), [["pytest", "repo-T662", "T662"]]);
  } finally {
    fs.rmSync(proc, { recursive: true });
  }
});

test("relay processes: one per task; on-hold plan rows are listed", () => {
  const procs = parseRelayProcs('{"copilot_pids":{"T1":5,"T2":6},"copilot_pid":6}', (pid) => pid === 5);
  assert.deepEqual(procs.map((p) => [p.task, p.alive]), [["T1", true], ["T2", false]]);
  assert.deepEqual(parseDeferred("| T559 | rinviato | - | frontier | f | - | social |"), ["T559"]);
});
