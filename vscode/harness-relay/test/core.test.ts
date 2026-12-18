import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseSession, isSessionActive } from "../src/core/sessions";
import { disjointParallelBatch, filesConflict, parallelReady, parseFileScopes, parsePlan, summarizePlan } from "../src/core/plan";
import { parseRelayOutput, parseClaudeUsage, parseCopilotUsage } from "../src/core/relay";
import { parseQuotaSign } from "../src/core/quota";
import { copilotRateLimited, lastLogLines, parseEffort } from "../src/core/log";
import { escapeHtml, isValidTaskId, formatRelative } from "../src/core/util";
import { briefPath } from "../src/core/collect";
import { renderBody, statusBar } from "../src/core/render";
import { computeWaits } from "../src/core/waits";
import type { Snapshot } from "../src/core/collect";
import { fail, ok } from "../src/core/util";
import {
  parseRemotes, sanitizeUrl, parseGitLog, otherAuthors, parseRemoteBranches, parseLsRemote,
  parseMaintainers, classifySharing, isValidRemoteName,
} from "../src/core/remote";

const alive = () => true;
const dead = () => false;

test("sessioni: attiva/scaduta", () => {
  const s = parseSession("a1", "harness=claude-code\nmodel=m\npid=-\nbranch=b\nworktree=/w\nstarted=1\nheartbeat=1000\n");
  assert.equal(s.pid, null);
  assert.equal(s.harness, "claude-code");
  assert.equal(isSessionActive(s, 1500, 1800, alive), true);
  assert.equal(isSessionActive(s, 2800, 1800, alive), false);
  const p = parseSession("a2", "pid=4242\nheartbeat=1000");
  assert.equal(isSessionActive(p, 1100, 1800, alive), true);
  assert.equal(isSessionActive(p, 1100, 1800, dead), false);
  assert.equal(isSessionActive(parseSession("x", ""), 1, 1800, alive), false);
});

const PLAN = `# Piano
| ID | Stato | Dipende da | Tier | File | Harness | Descrizione |
|----|-------|------------|------|------|---------|-------------|
| T001 | done | - | frontier | a | claude-code | uno |
| T002 | in-progress | T001 | standard | b | claude-code | due |
| T003 | todo | T001, T002 | standard | c | - | tre con \\| pipe |
| T004 | todo | T001 | standard | c | - | quattro |
| T005 | review | - | standard | c | x | cinque |
| rotta | todo |
| T006 | strano | - | a | b | c | d |
`;

test("piano: righe valide, malformate, pronti e in attesa", () => {
  const t = parsePlan(PLAN);
  assert.deepEqual(t.map((x) => x.id), ["T001", "T002", "T003", "T004", "T005"]);
  assert.deepEqual(t[2].deps, ["T001", "T002"]);
  assert.deepEqual(t[0].deps, []);
  assert.equal(t[2].description, "tre con | pipe");
  const s = summarizePlan(t);
  assert.equal(s.counts.done, 1);
  assert.deepEqual(s.ready.map((x) => x.id), ["T004"]);
  assert.deepEqual(s.blocked.map((b) => [b.task.id, b.waiting]), [["T003", ["T002"]]]);
  assert.equal(s.review.length, 1);
});

test("relay: ok, non attivo, errore, JSON non valido", () => {
  const json = JSON.stringify({ holder: "claude-code", reason: "r", since: 5, last_event: "e", claude_used_5h: 87, claude_used_7d: 38,
    claude_exhausted_until: null, yield_requested_at: null,
    antigravity: { state: "low", windows: { "5h": 1.0, weekly: 0.138 }, resets: { "5h": 10, weekly: 20 } } });
  const r = parseRelayOutput(json, "", false);
  assert.equal(r.kind, "ok");
  if (r.kind === "ok") {
    assert.equal(r.status.holder, "claude-code");
    assert.equal(r.status.antigravity?.remainingWeekly, 0.138);
    assert.equal(r.status.claudeExhaustedUntil, null);
  }
  assert.equal(parseRelayOutput("", "relay non attivo per /x\n", true).kind, "inactive");
  assert.equal(parseRelayOutput("", "boom", true).kind, "error");
  assert.equal(parseRelayOutput("{no", "", false).kind, "error");
  assert.equal(parseRelayOutput("[1]", "", false).kind, "error");
  assert.deepEqual(parseClaudeUsage('{"used5":84,"reset5":1,"used7":37,"reset7":2}'), { used5: 84, reset5: 1, used7: 37, reset7: 2 });
  assert.equal(parseClaudeUsage("x"), null);
  assert.equal(parseCopilotUsage('{"ts":1,"remaining":0.5}')?.remaining, 0.5);
  assert.equal(parseCopilotUsage("{}"), null);
});

test("segni di quota: futuri vs passati", () => {
  assert.deepEqual(parseQuotaSign("antigravity__claude-opus", "200\n", 100), { harness: "antigravity", model: "claude-opus", until: 200 });
  assert.equal(parseQuotaSign("antigravity__m", "50", 100), null);
  assert.equal(parseQuotaSign("senzaseparatore", "200", 100), null);
  assert.equal(parseQuotaSign("a__m", "abc", 100), null);
});

test("log: ultime N righe, dalla più recente", () => {
  const l = lastLogLines("t1 a\nt2 b\n\nt3 c d\n", 2);
  assert.deepEqual(l, [{ time: "t3", text: "c d" }, { time: "t2", text: "b" }]);
  assert.equal(parseEffort("# x\nEffort: M\n"), "M");
  assert.equal(parseEffort("niente"), null);
});

test("escapeHtml e validazione id", () => {
  assert.equal(escapeHtml(`<a href="x">&'</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(isValidTaskId("T007"), true);
  for (const bad of ["../x", "T", "t007", "T0/7", "T" + "a".repeat(33), "", 5, null, "T007\n"]) assert.equal(isValidTaskId(bad), false);
  assert.equal(briefPath("/r/.git", "../../etc"), null);
  assert.equal(briefPath("/r/.git", "T007"), "/r/.git/agents/relay/tasks/T007.md");
});

test("durate relative", () => {
  assert.equal(formatRelative(1000 + 25 * 60, 1000), "tra 25 min");
  assert.equal(formatRelative(1000 - 3 * 3600, 1000), "3 h fa");
  assert.equal(formatRelative(1010, 1000), "ora");
  assert.equal(formatRelative(1000 + 3 * 86400, 1000), "tra 3 g");
});

test("remote: URL, remote -v, log, autori", () => {
  assert.equal(sanitizeUrl("https://user:pw@github.com/a/b.git"), "https://github.com/a/b.git");
  assert.equal(sanitizeUrl("https://tok@host/x"), "https://host/x");
  assert.equal(sanitizeUrl("git@github.com:a/b.git"), "git@github.com:a/b.git");
  const r = parseRemotes("origin\thttps://u:p@h.io/a (fetch)\norigin\thttps://u:p@h.io/a (push)\nbad name\tx (fetch)\n");
  assert.deepEqual(r, [{ name: "origin", url: "https://h.io/a" }]);
  const log = parseGitLog("Io\tme@x.it\t100\nAnna\tanna@corp.com\t300\nAnna\tANNA@corp.com\t200\nrotta\n");
  assert.equal(log.length, 3);
  const o = otherAuthors(log, "ME@x.it");
  assert.deepEqual(o, [{ name: "Anna", commits: 2, last: 300, domain: "corp.com" }]);
  assert.equal(isValidRemoteName("origin"), true);
  assert.equal(isValidRemoteName("--upload-pack=x y"), false);
});

test("remote: branch, ls-remote, maintainer, classificazione", () => {
  const fe = "origin/main\t1\tIo\t<me@x.it>\norigin/agent/anna/codex/T1\t500\tAnna\t<anna@c.com>\norigin/agent/me/x/T2\t400\tIo\t<me@x.it>\n";
  assert.deepEqual(parseRemoteBranches(fe, "me@x.it"), [{ ref: "origin/agent/anna/codex/T1", ts: 500, author: "Anna" }]);
  const ls = parseLsRemote("abc1234\trefs/claims/T009\nabc1234 refs/heads/agent/a/b/T9\nabc1234 refs/heads/main\nzzz\n");
  assert.deepEqual(ls, { claims: ["T009"], branches: ["agent/a/b/T9"] });
  const md = "# Titolo\n- no\n## Maintainer\n- **Andrea Rossi** (@ar)\n- Bea - lead\n\ntesto\n## Altro\n- x\n";
  assert.deepEqual(parseMaintainers(md), ["Andrea Rossi", "Bea"]);
  assert.deepEqual(parseMaintainers("# niente"), []);
  assert.equal(classifySharing(["a"], 0, 0).shared, true);
  assert.equal(classifySharing([], 1, 2).reason, "autori diversi sul remote");
  assert.deepEqual(classifySharing([], 0, 0), { shared: false, reason: "nessun remote" });
});

test("render: dati non fidati scappati", () => {
  const evil = `<img src=x onerror=alert(1)>`;
  const s = {
    now: 1000, top: "/t", common: "/c",
    relay: ok({ kind: "inactive" }), claudeUsage: ok(null), copilot: ok([]), copilotBlocked: ok(null),
    sessions: ok([]), locks: ok([{ task: evil, session: evil, active: false }]), mergeLock: ok(null),
    quotaSigns: ok([]),
    plan: ok({ counts: { todo: 1, "in-progress": 0, review: 0, done: 0 }, inProgress: [], review: [],
      ready: [{ id: "T1", state: "todo", deps: [], tier: "s", files: "", harness: evil, description: evil }], blocked: [] }),
    briefs: {}, log: ok([{ time: evil, text: evil }]), rulesVersion: fail(evil),
    remote: fail("x"),
  } as unknown as Snapshot;
  const html = renderBody(s, { nonce: "n", cspSource: "c", check: null, checking: false });
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("relay non attivo"));
});

test("copilot: 429 nel log e attesa recente", () => {
  assert.equal(copilotRateLimited("Last error: 429 All credentials ... are cooling down"), true);
  assert.equal(copilotRateLimited("The worktree is clean and ready for review."), false);
  const s = {
    now: 10_000, relay: fail("x"), quotaSigns: ok([]), plan: fail("x"),
    copilotBlocked: ok({ at: 10_000 - 600, log: "copilot-1.log" }),
  } as unknown as Snapshot;
  assert.ok(computeWaits(s).some((w) => w.text.includes("Copilot fermo") && !w.blocking));
  const old = { ...s, copilotBlocked: ok({ at: 10_000 - 7 * 3600, log: "copilot-1.log" }) } as Snapshot;
  assert.ok(!computeWaits(old).some((w) => w.text.includes("Copilot")));
});

test("barra di stato: Antigravity mostra la finestra più stretta", () => {
  const [relay] = [parseRelayOutput(JSON.stringify({
    holder: "claude-code", claude_used_5h: 87, claude_used_7d: 38,
    antigravity: { windows: { "5h": 1.0, weekly: 0.14 }, resets: { "5h": 1, weekly: 2 } },
  }), "", false)];
  const s = {
    now: 0, relay: ok(relay), claudeUsage: ok(null), copilot: ok([]), copilotBlocked: ok(null),
    quotaSigns: ok([]), plan: fail("x"),
  } as unknown as Snapshot;
  const sb = statusBar(s);
  assert.match(sb.text, /Claude usata 87% · AG residua 14% · claude-code/);
  assert.equal(sb.warn, true);
});

test("piano: individua i task pronti in parallelo per file disgiunti", () => {
  const md = [
    "| T1 | in-progress | - | standard | `ap/web/app.py`, `ap/web/templates/a.html` | - | Attivo |",
    "| T2 | todo | - | standard | `ap/web/static/grafo.js`, `ap/web/queries.py` | - | Disgiunto |",
    "| T3 | todo | - | standard | `ap/web/app.py`, `ap/web/artifacts.py` | - | Conflitto con T1 |",
    "| T4 | todo | - | standard | `ap/runtime/skills.py` | - | Altro disgiunto |",
  ].join("\n");
  const sum = summarizePlan(parsePlan(md));
  assert.deepEqual(parseFileScopes("`ap/web/app.py`, `ap/web/templates/a.html`"), [
    "src/agentplatform/web/app.py",
    "src/agentplatform/web/templates/a.html",
  ]);
  assert.equal(filesConflict(["src/agentplatform/web/app.py"], ["src/agentplatform/web"]), true);
  assert.equal(filesConflict(["src/agentplatform/web/app.py"], ["src/agentplatform/runtime/skills.py"]), false);
  const info = parallelReady(sum);
  assert.deepEqual(info.map((x) => [x.task.id, x.parallelizable, x.conflictsWith]), [
    ["T2", true, []],
    ["T3", false, ["T1"]],
    ["T4", true, []],
  ]);
  assert.deepEqual(disjointParallelBatch(sum).map((t) => t.id), ["T2", "T4"]);
  const rev = new Set(["T2"]);
  assert.deepEqual(parallelReady(sum, rev).map((x) => x.task.id), ["T3", "T4"]);
  assert.deepEqual(disjointParallelBatch(sum, rev).map((t) => t.id), ["T4"]);
});
