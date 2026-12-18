import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  aggregate, dayOf, fmtTokens, lastDays, parseAgyGroups, parseAmount, parseClaudeLine, parseCopilotTokens, shares, total, UsageEntry,
} from "../src/core/usage";
import { collectClaude } from "../src/core/usagecollect";
import { impactSvg, renderUsageBody, stackSvg, usageTable } from "../src/core/usagesvg";

const line = (o: object): string => JSON.stringify(o);
const msg = (id: string | null, req: string | null, model: string, ts: string, usage: object, extra: object = {}): string =>
  line({ timestamp: ts, ...(req ? { requestId: req } : {}), message: { ...(id ? { id } : {}), model, usage, content: [{ type: "text", text: "SEGRETO" }], ...extra } });

const T = (day: string): string => `${day}T12:00:00Z`;

test("parseClaudeLine: only the numeric fields, model and date; the content does not enter the result", () => {
  const e = parseClaudeLine(msg("m1", "r1", "claude-opus-5-5", T("2026-12-10"),
    { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 30, cache_read_input_tokens: 40 }))!;
  assert.equal(e.model, "claude-opus-5-5");
  assert.equal(e.day, dayOf(T("2026-12-10")));
  assert.deepEqual([e.input, e.output, e.cacheCreate, e.cacheRead], [10, 20, 30, 40]);
  assert.equal(e.key, "m1|r1");
  assert.doesNotMatch(JSON.stringify(e), /SEGRETO/);
});

test("parseClaudeLine: malformed or incomplete lines ignored", () => {
  assert.equal(parseClaudeLine("{non json \"usage\""), null);
  assert.equal(parseClaudeLine("[1,2] \"usage\""), null);
  assert.equal(parseClaudeLine(line({ message: { model: "m" } })), null);
  assert.equal(parseClaudeLine(msg("a", "b", "m", "ieri", { input_tokens: 1 })), null); // invalid date
  assert.equal(parseClaudeLine(msg("a", "b", "", T("2026-12-10"), { input_tokens: 1 })), null); // without a model
  assert.equal(parseClaudeLine(msg("a", "b", "<synthetic>", T("2026-12-10"), { input_tokens: 1 })), null);
  assert.equal(parseClaudeLine(msg("a", "b", "m", T("2026-12-10"), { input_tokens: "x", output_tokens: -5 })), null); // nothing numeric
  assert.equal(parseClaudeLine(msg(null, null, "m", T("2026-12-10"), { input_tokens: 3 }))!.key, null);
});

const ent = (model: string, day: string, n: number, key: string | null = null): UsageEntry =>
  ({ model, day, key, input: n, output: n, cacheRead: n, cacheCreate: n });

test("aggregate: per model and day, with deduplication by message.id + requestId", () => {
  const d1 = "2026-12-10", d2 = "2026-12-13";
  const r = aggregate([
    ent("opus", d1, 10, "a|1"), ent("opus", d1, 10, "a|1"), // same message on two lines
    ent("opus", d1, 15, "a|1"), // more complete: it wins
    ent("opus", d2, 5, "b|2"), ent("opus", d2, 5, "b|3"), // same id, different request: distinct
    ent("sonnet", d2, 1), ent("sonnet", d2, 1), // without a key: all are counted
  ], d2, 14);
  const opus = r.models.find((m) => m.model === "opus")!;
  assert.equal(total(opus.days[d1]), 60);
  assert.equal(total(opus.days[d2]), 40);
  assert.equal(total(opus.total), 100);
  assert.equal(total(opus.today), 40);
  assert.equal(total(r.models.find((m) => m.model === "sonnet")!.total), 8);
  assert.equal(r.models[0].model, "opus"); // from highest usage
  assert.equal(total(r.grand), 108);
  assert.equal(total(r.grandToday), 48);
  assert.equal(r.days.length, 14);
  assert.equal(r.days[13], d2);
});

test("lastDays: 14 consecutive days, also across month and year boundaries", () => {
  const d = lastDays("2027-01-03", 14);
  assert.equal(d[0], "2026-12-21");
  assert.equal(d[13], "2027-01-03");
  assert.equal(new Set(d).size, 14);
});

test("shares: percentage of each model in the total, for the period and for today", () => {
  const r = aggregate([ent("opus", "2026-12-10", 62), ent("sonnet", "2026-12-10", 38), ent("opus", "2026-12-13", 1)], "2026-12-13");
  const range = shares(r, "range");
  assert.equal(range[0].model, "opus");
  assert.equal(range[0].pct, 62.4); // 252 su 404
  assert.equal(range[1].pct, 37.6);
  assert.deepEqual(shares(r, "today").map((x) => [x.model, x.pct]), [["opus", 100]]);
  assert.deepEqual(shares(aggregate([], "2026-12-13"), "range"), []);
});

test("k and m units of the Copilot logs", () => {
  assert.equal(parseAmount("5.8", "m"), 5_800_000);
  assert.equal(parseAmount("66.6", "k"), 66_600);
  assert.equal(parseAmount("123", ""), 123);
  assert.equal(parseAmount("1,234", ""), 1234);
  assert.ok(Number.isNaN(parseAmount("x", "")));
  const t = parseCopilotTokens("rumore\nTokens     ↑ 5.8m (5.5m cached) • ↓ 66.6k (36.6k reasoning)\nfine");
  assert.deepEqual(t, { input: 300_000, output: 66_600, cacheRead: 5_500_000, cacheCreate: 0 });
  // without cache or reasoning, simple values
  assert.deepEqual(parseCopilotTokens("Tokens ↑ 900 • ↓ 12"), { input: 900, output: 12, cacheRead: 0, cacheCreate: 0 });
  // the last summary wins
  assert.equal(parseCopilotTokens("Tokens ↑ 1k • ↓ 1k\nTokens ↑ 2k • ↓ 1k")!.input, 2000);
  assert.equal(parseCopilotTokens("nessun riepilogo"), null);
});

test("parseAgyGroups: remaining quota only, defensive", () => {
  const g = parseAgyGroups(JSON.stringify({ data: { groups: [{ name: "Gemini", buckets: [{ window: "5h", remaining_fraction: 0.25, reset_time: "2026-12-13T22:00:00Z" }, 3] }, "x", { name: 1 }] } }));
  assert.equal(g.length, 1);
  assert.equal(g[0].windows[0].remaining, 25);
  assert.deepEqual(parseAgyGroups("non json"), []);
});

test("fmtTokens", () => {
  assert.equal(fmtTokens(950), "950");
  assert.equal(fmtTokens(1500), "1.5k");
  assert.equal(fmtTokens(2_500_000), "2.50m");
});

test("SVG and table: every model name goes through escapeHtml; role=img and equivalent table", () => {
  const evil = `<img src=x onerror=alert(1)>"&'`;
  const r = aggregate([ent(evil, "2026-12-13", 7), ent("ok", "2026-12-13", 3)], "2026-12-13");
  for (const html of [stackSvg(r), impactSvg(r, "range"), impactSvg(r, "today", true), usageTable(r)]) {
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;&quot;&amp;&#39;/);
  }
  assert.match(stackSvg(r), /role="img"/);
  assert.match(impactSvg(r, "range"), /role="img"/);
  assert.match(impactSvg(r, "range"), /ok 30%/);
  assert.match(impactSvg(r, "today"), />ok 30%</);
  assert.match(usageTable(r), /<table/);
  assert.match(renderUsageBody(null, "<x>"), /&lt;x&gt;/);
});

test("collectClaude: recursive streaming (subagents), deduplication, broken lines, incremental cache", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "c3usage-"));
  fs.mkdirSync(path.join(root, "p", "subagents"), { recursive: true });
  const a = path.join(root, "p", "s.jsonl");
  const u = { input_tokens: 1, output_tokens: 2 };
  fs.writeFileSync(a, [msg("m1", "r1", "opus", T("2026-12-10"), u), "{rotta \"usage\"", msg("m1", "r1", "opus", T("2026-12-10"), u)].join("\n") + "\n");
  fs.writeFileSync(path.join(root, "p", "subagents", "x.jsonl"), msg("m2", "r2", "sonnet", T("2026-12-10"), u) + "\n" + msg("m3", "r3", "sonnet", T("2026-12-10"), u)); // last line without \n
  let r = await collectClaude(root);
  assert.equal(r.files, 2);
  assert.equal(aggregate(r.entries, "2026-12-13").models.length, 2);
  assert.equal(total(aggregate(r.entries, "2026-12-13").grand), 6); // m1 once, m2; m3 is a still-incomplete line (no trailing newline)
  // append: the new line is read from the offset, without rereading the old ones
  fs.appendFileSync(path.join(root, "p", "subagents", "x.jsonl"), "\n");
  fs.appendFileSync(a, msg("m4", "r4", "opus", T("2026-12-11"), u) + "\n");
  r = await collectClaude(root);
  assert.equal(total(aggregate(r.entries, "2026-12-13").grand), 12); // now also m3 (completed) and m4
  fs.rmSync(root, { recursive: true });
});

test("today's detail: local hours per model, messages and shares; Copilot without an hour stays in the table", async () => {
  const { dayHoursSvg, dayDetailTable } = await import("../src/core/usagesvg");
  const today = "2026-12-16";
  const at = (h: number): string => { const d = new Date(2026, 11, 16, h, 30); return d.toISOString(); };
  const rows = [
    parseClaudeLine(msg("a", "r", "claude-opus-5-5", at(9), { input_tokens: 100, output_tokens: 50 }))!,
    parseClaudeLine(msg("b", "r", "claude-opus-5-5", at(9), { input_tokens: 10, output_tokens: 0 }))!,
    parseClaudeLine(msg("c", "r", "claude-sonnet-5-5", at(17), { input_tokens: 300, output_tokens: 0 }))!,
    { ...ent("copilot-model", today, 1000), hour: undefined },
  ];
  const r = aggregate(rows, today, 14);
  const opus = r.models.find((m) => m.model === "claude-opus-5-5")!;
  assert.equal(opus.todayN, 2);
  assert.equal(opus.todayHours[9], 160);
  assert.equal(opus.todayHours[17], 0);
  assert.equal(r.models.find((m) => m.model === "claude-sonnet-5-5")!.todayHours[17], 300);
  const cop = r.models.find((m) => m.model === "copilot-model")!;
  assert.equal(cop.todayHours.reduce((a, v) => a + v, 0), 0);
  assert.equal(cop.todayN, 1);
  const svg = dayHoursSvg(r);
  assert.equal((svg.match(/<rect /g) ?? []).length, 2); // opus at 9 and sonnet at 17; Copilot without an hour does not appear
  assert.match(dayDetailTable(r), /claude-opus-5-5[\s\S]*<td class="n">2<\/td>/);
});
