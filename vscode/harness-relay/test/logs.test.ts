import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  eventLinesFor, isSessionLive, isValidLogName, logCounts, readFrom, readTailText, safeLogPath, taskLogs,
} from "../src/core/logs";
import { sanitizeOutput } from "../src/core/util";
import { parseStopped } from "../src/core/relay";
import { copilotModels } from "../src/core/usage";

const EV = [
  "2026-12-13T21:00:00+01:00 Copilot avviato (task T106, omniroute nvidia/moonshotai/kimi-k3.1-pro, pid 3298147, log copilot-1797185602.log)",
  "2026-12-13T21:10:00+01:00 Antigravity avviato (claude-opus-5-5-high, task T117 L (da 2 h), pid 2494008, log agy-1797161842.log)",
  "2026-12-13T21:20:00+01:00 task T106 interrotto dall'utente",
  "2026-12-13T21:30:00+01:00 Copilot avviato (task T106, piano GitHub auto, quota chat 80%, pid 5, log copilot-1797190000.log); saltati: x",
  "2026-12-13T21:40:00+01:00 Copilot avviato (task T1060, omniroute m/x, pid 6, log copilot-1797191000.log)",
  "2026-12-13T21:50:00+01:00 Copilot avviato (task T106, omniroute m/y, pid 7, log ../../etc/passwd)",
  "riga rotta",
].join("\n");

test("associazione task -> log dalle righe del log eventi, dal più recente", () => {
  const l = taskLogs(EV, "T106");
  assert.deepEqual(l.map((x) => x.file), ["copilot-1797190000.log", "copilot-1797185602.log"]);
  assert.equal(l[0].model, "auto");
  assert.equal(l[1].model, "nvidia/moonshotai/kimi-k3.1-pro");
  assert.equal(l[1].pid, 3298147);
  const a = taskLogs(EV, "T117");
  assert.equal(a.length, 1);
  assert.equal(a[0].engine, "antigravity");
  assert.equal(a[0].model, "claude-opus-5-5-high");
  assert.deepEqual(taskLogs(EV, "T1060").map((x) => x.file), ["copilot-1797191000.log"]); // T106 non confonde T1060
  assert.deepEqual(taskLogs(EV, "../x"), []);
  assert.deepEqual(logCounts(EV), { T106: 2, T117: 1, T1060: 1 });
  assert.equal(copilotModels(EV).get("copilot-1797185602.log"), "nvidia/moonshotai/kimi-k3.1-pro");
});

test("eventi del relay per un task: solo le righe che lo citano come parola intera", () => {
  const l = eventLinesFor(EV, "T106");
  assert.equal(l.length, 4); // 3 avvii validi + «interrotto» + quello con log malevolo = 4 righe con T106
  assert.ok(l.every((x) => /\bT106\b/.test(x)));
  assert.ok(!l.some((x) => x.includes("T1060")));
  assert.deepEqual(eventLinesFor(EV, "T9"), []);
});

test("validazione del nome del file di log", () => {
  for (const ok of ["copilot-1797185602.log", "agy-1.log"]) assert.ok(isValidLogName(ok), ok);
  for (const bad of ["../copilot-1.log", "copilot-1.log/../x", "/etc/passwd", "copilot-1.log\n", "copilot-.log", "agy-1.log.bak",
    "claude-1.log", "..", "copilot-1.log ", "sub/copilot-1.log", "copilot-1\\.log", "", 5, null, undefined]) {
    assert.equal(isValidLogName(bad), false, String(bad));
  }
});

test("safeLogPath: dentro la directory relay (realpath), un link simbolico verso l'esterno è rifiutato", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "c3logs-"));
  const relay = path.join(base, "relay");
  fs.mkdirSync(relay);
  fs.writeFileSync(path.join(relay, "copilot-1.log"), "ciao\n");
  fs.writeFileSync(path.join(base, "esterno"), "segreto\n");
  fs.symlinkSync(path.join(base, "esterno"), path.join(relay, "copilot-2.log"));
  assert.equal(safeLogPath(relay, "copilot-1.log"), fs.realpathSync(path.join(relay, "copilot-1.log")));
  assert.equal(safeLogPath(relay, "copilot-2.log"), null);
  assert.equal(safeLogPath(relay, "copilot-3.log"), null); // assente
  assert.equal(safeLogPath(relay, "../esterno"), null);
  assert.equal(safeLogPath(relay, "..%2festerno"), null);
  fs.rmSync(base, { recursive: true });
});

test("lettura: coda oltre il limite e lettura incrementale con offset", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "c3tail-"));
  const f = path.join(d, "copilot-1.log");
  fs.writeFileSync(f, "riga1\nriga2\nriga3\n");
  assert.deepEqual(readTailText(f, 1024), { text: "riga1\nriga2\nriga3\n", truncated: false });
  const t = readTailText(f, 9)!; // ultimi 9 byte: "ga2\nriga3\n"... tagliato alla riga intera
  assert.equal(t.truncated, true);
  assert.equal(t.text, "riga3\n");
  assert.equal(readTailText(path.join(d, "assente"), 10), null);
  let r = readFrom(f, 0);
  assert.equal(r.text, "riga1\nriga2\nriga3\n");
  fs.appendFileSync(f, "riga4\n");
  r = readFrom(f, r.offset);
  assert.deepEqual([r.text, r.reset], ["riga4\n", false]);
  fs.writeFileSync(f, "x\n"); // troncato
  assert.deepEqual([readFrom(f, r.offset).text, readFrom(f, r.offset).reset], ["x\n", true]);
  fs.rmSync(d, { recursive: true });
});

test("sessione viva solo se il pid della riga di avvio è ancora quello dello stato del relay", () => {
  const log = taskLogs(EV, "T106")[1];
  const alive = (): boolean => true;
  assert.equal(isSessionLive(JSON.stringify({ copilot_pid: 3298147 }), log, alive), true);
  assert.equal(isSessionLive(JSON.stringify({ copilot_pid: 99 }), log, alive), false);
  assert.equal(isSessionLive(JSON.stringify({ copilot_pid: 3298147 }), log, () => false), false);
  assert.equal(isSessionLive(null, log, alive), false);
  assert.equal(isSessionLive("{rotto", log, alive), false);
});

test("task interrotti dallo stato del relay e output dei comandi senza URL né percorsi", () => {
  assert.deepEqual(parseStopped(JSON.stringify({ stopped: { T1: 5, "../x": 1, T2: "x" } })), { T1: 5, T2: 0 });
  assert.deepEqual(parseStopped("rotto"), {});
  assert.equal(sanitizeOutput("\ntask T1 interrotto; vedi /home/u/progetti/x/.git/agents e https://example.com/a?b=1\nseconda"),
    "task T1 interrotto; vedi … e …");
  assert.equal(sanitizeOutput("x".repeat(400)).length, 160);
});
