import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildTaskMap, cmpIds, deduceEffort, levelize, parseEffort, parsePhases,
} from "../src/core/taskmap";
import { layoutGraph, renderTaskMapBody } from "../src/core/taskmapsvg";
import { renderTaskMapHtml } from "../src/core/render";

const HEAD = "| ID | Stato | Dipende da | Tier | File | Harness | Descrizione |\n|--|--|--|--|--|--|--|\n";
const row = (id: string, state: string, deps: string, tier: string, desc = "d", harness = "-"): string =>
  `| ${id} | ${state} | ${deps} | ${tier} | \`f\` | ${harness} | ${desc} |\n`;
const FASI = "## Fasi\n\n- **F0 Fondamenta** (T001–T003): a.\n  **Gate:** x.\n- **F1 Nucleo** (T004-T006): b.\n\n## Task\n\n";

test("parseEffort: valori, grassetto, assenza e valori strani", () => {
  assert.equal(parseEffort("blah Effort: M fine"), "M");
  assert.equal(parseEffort("**Effort: L**. Esecuzione"), "L");
  assert.equal(parseEffort("**Effort**: S"), "S");
  assert.equal(parseEffort("Effort: **M**"), "M");
  assert.equal(parseEffort("effort:s"), "S");
  assert.equal(parseEffort("Effort: M-L"), "M");
  assert.equal(parseEffort("nessuno sforzo"), null);
  assert.equal(parseEffort("Effort: XL"), null);
  assert.equal(parseEffort("Effort: Medio"), null);
  assert.equal(parseEffort("Effort: sì"), null);
  assert.equal(parseEffort("Effort:"), null);
  assert.equal(parseEffort("Efforts: M"), null);
});

test("deduceEffort dal tier", () => {
  assert.equal(deduceEffort("veloce"), "S");
  assert.equal(deduceEffort(" Standard "), "M");
  assert.equal(deduceEffort("frontier"), "L");
  assert.equal(deduceEffort("boh"), "?");
});

test("cmpIds: ordine naturale con suffissi", () => {
  assert.deepEqual(["T10", "T2", "T144a", "T144", "Tx", "T103b", "T103"].sort(cmpIds), ["T2", "T10", "T103", "T103b", "T144", "T144a", "Tx"]);
});

test("parsePhases: intervalli, trattino semplice, sezione assente o senza voci", () => {
  const d = parsePhases(FASI);
  assert.deepEqual(d.map((x) => [x.id, x.name, x.from, x.to]), [["F0", "Fondamenta", "T001", "T003"], ["F1", "Nucleo", "T004", "T006"]]);
  assert.deepEqual(parsePhases("## Task\n| x |"), []);
  assert.deepEqual(parsePhases("## Fasi\n\nsolo prosa\n\n## Task\n"), []);
  assert.deepEqual(parsePhases("## Fasi\n- **F9 Rovescio** (T009–T001)\n"), []);
  assert.equal(parsePhases("## Fasi\n- **F0 A** (T001–T002)\n- **F0 B** (T003–T004)\n").length, 1);
});

test("fasi: intervalli, varianti con suffisso, fuori intervallo in «Estensioni»", () => {
  const rows = ["T001", "T003", "T003b", "T004", "T006", "T007", "T008a"].map((i) => row(i, "todo", "-", "standard")).join("");
  const m = buildTaskMap(FASI + HEAD + rows);
  const ph = Object.fromEntries(m.tasks.map((t) => [t.id, t.phase]));
  assert.deepEqual(ph, { T001: "F0", T003: "F0", T003b: "F0", T004: "F1", T006: "F1", T007: "X1", T008a: "X1" });
  assert.deepEqual(m.phases.map((p) => p.name), ["Fondamenta", "Nucleo", "Estensioni"]);
  assert.equal(m.phases.reduce((a, p) => a + p.total, 0), m.tasks.length);
  assert.ok(m.phases[2].derived);
});

test("fasi: blocchi di 25 per le estensioni, nessun task perso", () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(`T${100 + i}`, "todo", "-", "standard")).join("");
  const m = buildTaskMap(FASI + HEAD + rows);
  assert.deepEqual(m.phases.slice(2).map((p) => p.total), [25, 25, 10]);
  assert.equal(m.phases.reduce((a, p) => a + p.total, 0), 60);
});

test("fasi: senza sezione «Fasi» tutto in «Piano»", () => {
  const m = buildTaskMap(HEAD + row("T1", "done", "-", "veloce") + row("T2", "todo", "T1", "frontier"));
  assert.equal(m.hasPhasesSection, false);
  assert.deepEqual(m.phases.map((p) => [p.id, p.name, p.total]), [["P", "Piano", 2]]);
  assert.equal(buildTaskMap("").tasks.length, 0);
  assert.ok(renderTaskMapBody(buildTaskMap("")).includes("non contiene task"));
  assert.ok(renderTaskMapBody(null).includes("PLAN.md non trovato"));
});

test("stati derivati, effort dedotto/dichiarato e riepiloghi", () => {
  const m = buildTaskMap(HEAD +
    row("T1", "done", "-", "frontier", "**Effort: S**") + row("T2", "todo", "T1", "standard") +
    row("T3", "todo", "T2", "veloce") + row("T4", "in-progress", "T1", "frontier", "Effort: L") + row("T5", "review", "-", "boh"));
  const k = Object.fromEntries(m.tasks.map((t) => [t.id, t.kind]));
  assert.deepEqual(k, { T1: "done", T2: "ready", T3: "blocked", T4: "in-progress", T5: "review" });
  const t2 = m.tasks.find((t) => t.id === "T2")!;
  assert.equal(t2.effort, "M");
  assert.ok(t2.effortDeduced);
  assert.equal(m.tasks.find((t) => t.id === "T1")!.effortDeduced, false);
  assert.equal(m.effort.S.total, 2); // T1 dichiarato, T3 dedotto
  assert.equal(m.effort.S.remaining, 1);
  assert.equal(m.effort["?"].total, 1);
  assert.equal(m.phases[0].done, 1);
  assert.equal(m.phases[0].status, "in corso");
  assert.equal(m.phases[0].active, 2);
});

test("livelli del grafo e percorso critico (solo non completati)", () => {
  // T1(done) -> T2 -> T4 ; T3 -> T4 ; T2 L pesa più di T3 S
  const m = buildTaskMap(HEAD +
    row("T1", "done", "-", "standard") + row("T2", "todo", "T1", "standard", "Effort: L") +
    row("T3", "todo", "-", "standard", "Effort: S") + row("T4", "todo", "T2, T3", "standard", "Effort: M") + row("T5", "todo", "T4", "veloce"));
  const lv = Object.fromEntries(m.tasks.map((t) => [t.id, t.level]));
  assert.deepEqual(lv, { T1: 0, T2: 1, T3: 0, T4: 2, T5: 3 });
  assert.deepEqual(m.critical, ["T2", "T4", "T5"]);
  assert.equal(m.criticalWeight, 4 + 2 + 1);
  const all = buildTaskMap(HEAD + row("T1", "done", "-", "standard"));
  assert.deepEqual(all.critical, []);
});

test("cicli, auto-dipendenze e dipendenze mancanti non bloccano nulla", () => {
  const m = buildTaskMap(HEAD +
    row("T1", "todo", "T2", "standard") + row("T2", "todo", "T1", "standard") + row("T3", "todo", "T3, T99", "standard") + row("T4", "todo", "T1", "standard") + row("T4", "todo", "-", "veloce"));
  assert.equal(m.tasks.length, 4);
  assert.deepEqual(m.duplicates, ["T4"]);
  assert.ok(m.edges.some((x) => x.cycle));
  assert.deepEqual(m.tasks.find((t) => t.id === "T3")!.missing, ["T99"]);
  assert.equal(m.tasks.find((t) => t.id === "T3")!.kind, "blocked");
  for (const t of m.tasks) assert.ok(Number.isInteger(t.level));
  const html = renderTaskMapBody(m);
  assert.match(html, /Anomalie del piano/);
  assert.match(html, /T99/);
  assert.match(html, /class="e cyc"/);
});

test("levelize: catena lunga senza ricorsione", () => {
  const ids = Array.from({ length: 5000 }, (_, i) => `T${i}`);
  const deps = new Map(ids.map((id, i) => [id, i ? [`T${i - 1}`] : []]));
  assert.equal(levelize(ids, deps).level.get("T4999"), 4999);
});

test("escaping: nessun markup dal piano arriva alla pagina", () => {
  const evil = `<script>alert(1)</script> "x" 'y' </title><img src=x onerror=1>`;
  const plan = FASI.replace("Fondamenta", "Fond<b>x") + HEAD + row("T001", "todo", "-", "standard", evil, `h"><svg onload=1>`) +
    row("T002", "todo", "T001, <i>", `fr"ontier<`, evil);
  const html = renderTaskMapHtml(plan, { nonce: "NONCE", cspSource: "vscode-resource:" });
  const noScript = html.replace(/<script nonce="NONCE">[\s\S]*?<\/script>/, "");
  assert.ok(!/<script>alert/.test(noScript));
  assert.ok(!/<img src=x/.test(html));
  assert.ok(!/<svg onload/.test(html));
  assert.ok(!/<b>x/.test(html));
  assert.ok(!/<i>/.test(html));
  assert.ok(!/ onerror=/.test(html.replace(/&lt;img src=x onerror=1&gt;/g, "")));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src vscode-resource: 'nonce-NONCE'; script-src 'nonce-NONCE';"/);
  assert.ok(!/https?:\/\//.test(html), "nessuna risorsa remota");
  assert.equal((html.match(/<script/g) ?? []).length, 1);
});

test("accessibilità e sicurezza: role=img, aria-label, reduced motion, colori del tema", () => {
  const html = renderTaskMapHtml(FASI + HEAD + row("T001", "todo", "-", "standard"), { nonce: "N", cspSource: "c:" });
  assert.match(html, /<svg class="tmg"[^>]*role="img" aria-label="Grafo dei task/);
  assert.ok(html.includes("--vscode-"));
  assert.ok(!/animation/.test(html) || /prefers-reduced-motion/.test(html));
  assert.ok(!/innerHTML|eval\(|new Function|fetch\(|XMLHttpRequest/.test(html));
});

test("layout: una corsia per fase, livelli a colonne, solo non completati compatta", () => {
  const m = buildTaskMap(FASI + HEAD + row("T001", "done", "-", "standard") + row("T002", "done", "T001", "standard") +
    row("T004", "todo", "T002", "standard") + row("T005", "todo", "-", "veloce"));
  const full = layoutGraph(m, false);
  assert.equal(full.lanes.length, 2);
  assert.ok(full.placed.get("T004")!.x > full.placed.get("T002")!.x);
  assert.ok(full.placed.get("T004")!.y > full.placed.get("T001")!.y);
  const open = layoutGraph(m, true);
  assert.equal(open.placed.has("T001"), false);
  assert.equal(open.placed.get("T004")!.x, open.placed.get("T005")!.x);
  assert.ok(open.width < full.width);
});

test("piano grande (600 task) in tempo ragionevole", () => {
  const n = 600;
  let rows = "";
  for (let i = 1; i <= n; i++) {
    const deps = i > 3 ? `T${String(i - 1).padStart(3, "0")}, T${String(Math.floor(i / 2)).padStart(3, "0")}` : "-";
    rows += row(`T${String(i).padStart(3, "0")}`, i < 200 ? "done" : "todo", deps, ["veloce", "standard", "frontier"][i % 3], i % 4 ? "d" : "Effort: L");
  }
  const t0 = Date.now();
  const html = renderTaskMapHtml(FASI + HEAD + rows, { nonce: "N", cspSource: "c:" });
  const ms = Date.now() - t0;
  assert.ok(ms < 3000, `troppo lento: ${ms} ms`);
  assert.equal((html.match(/<g class="n /g) ?? []).length, n + (n - 199));
});

test("piano reale (se presente)", (t) => {
  const f = path.join(os.homedir(), "progetti", "agent-platform", ".agents", "PLAN.md");
  if (!fs.existsSync(f)) return t.skip("PLAN.md reale assente");
  const m = buildTaskMap(fs.readFileSync(f, "utf8"));
  assert.ok(m.tasks.length > 100);
  assert.equal(m.phases.reduce((a, p) => a + p.total, 0), m.tasks.length);
  assert.ok(m.phases[0].id === "F0");
  const html = renderTaskMapHtml(fs.readFileSync(f, "utf8"), { nonce: "N", cspSource: "c:" });
  assert.ok(html.length > 1000);
  const out = process.env.TASKMAP_HTML_OUT;
  if (out) fs.writeFileSync(out, html);
});
