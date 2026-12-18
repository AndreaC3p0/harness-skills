// Mappa visiva animata dell'interazione tra harness, modelli (tier e fallback) e fasi di build secondo harness-skills.
import type { Snapshot } from "./collect";
import { escapeHtml as e } from "./util";

interface TierModels {
  tier: "frontier" | "standard" | "veloce";
  models: string[];
  note?: string;
}

interface HarnessSpec {
  id: "claude-code" | "antigravity" | "copilot" | "codex";
  name: string;
  role: string;
  account: string;
  rank: string;
  subagent: string;
  tiers: TierModels[];
  rules: string[];
}

interface PhaseSpec {
  id: "plan" | "code" | "security" | "review" | "merge";
  label: string;
  tier: string;
  summary: string;
  harnesses: string[];
  ruleRef: string;
}

const HARNESSES: HarnessSpec[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    role: "Orchestratore #1 · Esecuzione",
    account: "v2.1.336 · Piano Claude",
    rank: "Orchestratore 1°",
    subagent: "Agent(model=opus|sonnet|haiku)",
    tiers: [
      { tier: "frontier", models: ["claude-opus-5-5"], note: "Pianificazione, ADR, revisione, merge, sicurezza" },
      { tier: "standard", models: ["claude-sonnet-5-5"], note: "Coding e delega esecuzione frontier→standard" },
      { tier: "veloce", models: ["claude-haiku-5-5"], note: "Ricerche nel codice, task meccanici" },
    ],
    rules: [
      "Regola 4: primo orchestratore in graduatoria; cede ad Antigravity se esaurito oltre 1 giorno.",
      "Delega esecuzione: i task frontier non di sicurezza vengono eseguiti su Sonnet, con revisione Opus.",
      "Regola 8: cede con agents-relay yield e riprende al ripristino della quota.",
    ],
  },
  {
    id: "antigravity",
    name: "Antigravity",
    role: "Orchestratore #2 · Esecuzione",
    account: "v1.5.29 · Google AI Pro",
    rank: "Orchestratore 2°",
    subagent: "agy -p --model <id>",
    tiers: [
      { tier: "frontier", models: ["gemini-4-carbon-high", "claude-opus-5-5-medium"], note: "Orchestratore di riserva, revisioni, sicurezza" },
      { tier: "standard", models: ["gemini-4-neon-medium", "claude-sonnet-5-5-medium"], note: "Coding e delega esecuzione frontier→standard" },
      { tier: "veloce", models: ["gemini-4-hydrogen-medium", "claude-sonnet-5-5-low"], note: "Esplorazione e task rapidi" },
    ],
    rules: [
      "Regola 4: subentra come orchestratore quando Claude Code è esaurito oltre 1 giorno.",
      "Delega generale (13/12/2026): sviluppa su standard, revisione finale sempre frontier.",
      "Regola 8: restituisce la palla a Claude Code al ripristino della quota.",
    ],
  },
  {
    id: "copilot",
    name: "Copilot CLI",
    role: "Worker Sandbox · Modelli Open",
    account: "v1.0.123 · OmniRoute Free + Free",
    rank: "Solo esecuzione (escluso orchestratore)",
    subagent: "copilot -p --model <id> (sandbox)",
    tiers: [
      { tier: "frontier", models: ["non disponibile"], note: "Bloccato: modelli gratuiti / piano Free senza frontier" },
      {
        tier: "standard",
        models: [
          "nvidia/moonshotai/kimi-k3.1-pro",
          "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
          "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
          "nvidia/poolside/laguna-xs-2.1",
          "auto (fallback GitHub Free)",
        ],
        note: "Task S/M non sensibili, solo in sandbox senza segreti",
      },
      {
        tier: "veloce",
        models: [
          "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
          "nvidia/poolside/laguna-xs-2.1",
          "auto (fallback GitHub Free)",
        ],
        note: "Task meccanici e S in sandbox",
      },
    ],
    rules: [
      "Regola 3: sandbox OS senza .env, credenziali, socket Docker o dati personali.",
      "Regola 4: fallback automatico su OmniRoute su errori 429/5xx/timeout (cooldown 30m).",
      "Regola 5 & 8: ogni branch Copilot richiede revisione frontier obbligatoria prima del merge.",
    ],
  },
  {
    id: "codex",
    name: "Codex",
    role: "Harness secondario",
    account: "Righe modelli da compilare",
    rank: "Non assegnato",
    subagent: "da compilare in rules/models.md",
    tiers: [
      { tier: "frontier", models: ["da compilare"], note: "Inizializzato al primo doctor dell'harness" },
      { tier: "standard", models: ["da compilare"], note: "Inizializzato al primo doctor dell'harness" },
      { tier: "veloce", models: ["da compilare"], note: "Inizializzato al primo doctor dell'harness" },
    ],
    rules: [
      "Regola 4: compila le proprie righe da selettore ufficiale o doc alla prima attivazione.",
      "Regola 8: coordinato tramite agents-coord register / next / claim.",
    ],
  },
];

const PHASES: PhaseSpec[] = [
  {
    id: "plan",
    label: "1. Pianificazione",
    tier: "frontier",
    summary: "Definizione di .agents/PLAN.md, ADR, file disgiunti, tier dei task e sezione sicurezza.",
    harnesses: ["Claude Code (claude-opus-5-5)", "Antigravity (gemini-4-carbon-high)"],
    ruleRef: "Regola 3 · Regola 4 · Regola 9",
  },
  {
    id: "code",
    label: "2. Coding & Worktree",
    tier: "standard / veloce",
    summary: "Sviluppo isolato su branch agent/<harness>/<task-id> con delega frontier→standard per task non sensibili.",
    harnesses: ["Claude (Sonnet/Haiku)", "Antigravity (Neon/Hydrogen)", "Copilot (Kimi K3.1 Pro / Nemotron)"],
    ruleRef: "Regola 4 · Regola 7 · Regola 8",
  },
  {
    id: "security",
    label: "3. Sicurezza & Segreti",
    tier: "frontier obbligatorio",
    summary: "Auth, crittografia, segreti, RLS, policy e dati personali: bloccati per modelli gratuiti/sandbox.",
    harnesses: ["Claude Code (claude-opus-5-5)", "Antigravity (gemini-4-carbon-high)"],
    ruleRef: "Regola 3 · Regola 4 (nessuna delega)",
  },
  {
    id: "review",
    label: "4. Revisione & Escalation",
    tier: "frontier obbligatorio",
    summary: "Verifica suite e sicurezza prima del merge. 1ª bocciatura: stesso tier; ≥2ª bocciatura: tier superiore.",
    harnesses: ["Orchestratore attivo (Opus 5.5 / Carbon High)"],
    ruleRef: "Regola 4 · Regola 5 · Regola 8",
  },
  {
    id: "merge",
    label: "5. Merge & Handoff",
    tier: "frontier",
    summary: "Integrazione su main dentro agents-coord merge-lock, gitleaks, pulizia worktree e update HANDOFF.md.",
    harnesses: ["Orchestratore attivo (Opus 5.5 / Carbon High)"],
    ruleRef: "Regola 2 · Regola 7 · Regola 8 · Regola 9",
  },
];

interface LiveInfo {
  holder: string;
  activeHarnesses: Set<string>;
  claudeExhausted: boolean;
  agLow: boolean;
  reviewCount: number;
  inProgressCount: number;
  copilotAlive: boolean;
  activeScenario: "normal" | "relay" | "security" | "reject";
  statusLine: string;
}

function deriveLiveInfo(s: Snapshot): LiveInfo {
  const relay = s.relay.ok && s.relay.value.kind === "ok" ? s.relay.value.status : null;
  const holder = relay?.holder ?? "nessuno";
  const activeHarnesses = new Set<string>();
  if (s.sessions.ok) {
    for (const sess of s.sessions.value) {
      if (sess.active) activeHarnesses.add(sess.harness);
    }
  }
  const cu = s.claudeUsage.ok ? s.claudeUsage.value : null;
  const c5 = relay?.claudeUsed5h ?? cu?.used5 ?? null;
  const c7 = relay?.claudeUsed7d ?? cu?.used7 ?? null;
  const claudeExhausted = (c5 !== null && c5 >= 95) || (c7 !== null && c7 >= 95) ||
    (s.quotaSigns.ok && s.quotaSigns.value.some((q) => q.harness === "claude-code" && q.until > s.now));

  const ag = relay?.antigravity;
  const agLow = (ag?.remaining5h != null && ag.remaining5h <= 0.15) ||
    (ag?.remainingWeekly != null && ag.remainingWeekly <= 0.15) ||
    (s.quotaSigns.ok && s.quotaSigns.value.some((q) => q.harness === "antigravity" && q.until > s.now));

  const reviewCount = (s.plan.ok ? s.plan.value.review.length : 0) +
    (relay?.strategy?.filter((x) => x.stato === "review").length ?? 0);
  const inProgressCount = s.plan.ok ? s.plan.value.inProgress.length : 0;
  const copilotAlive = (s.copilot.ok && s.copilot.value.length > 0) || activeHarnesses.has("copilot");

  let activeScenario: LiveInfo["activeScenario"] = "normal";
  if (claudeExhausted || agLow) activeScenario = "relay";
  else if (reviewCount > 0) activeScenario = "reject";

  const parts: string[] = [`Detentore: ${holder}`];
  if (inProgressCount > 0) parts.push(`${inProgressCount} in corso`);
  if (reviewCount > 0) parts.push(`${reviewCount} da rivedere`);
  if (claudeExhausted) parts.push("Claude in pausa quota");
  if (agLow) parts.push("Antigravity quota bassa");

  return {
    holder,
    activeHarnesses,
    claudeExhausted,
    agLow,
    reviewCount,
    inProgressCount,
    copilotAlive,
    activeScenario,
    statusLine: parts.join(" · "),
  };
}

function tierBadge(t: TierModels): string {
  const modelsText = t.models.map((m) => `<code>${e(m)}</code>`).join(" <span class=\"dim\">→</span> ");
  return `<div class="fl-tier-row"><span class="fl-tier fl-tier-${e(t.tier)}">${e(t.tier)}</span><span class="fl-models">${modelsText}</span></div>`;
}

export function renderFlowView(s: Snapshot): string {
  const live = deriveLiveInfo(s);
  const scenarioLabels: Array<{ id: string; label: string; desc: string }> = [
    { id: "live", label: "Live", desc: `Stato reale del repository (${live.statusLine})` },
    { id: "normal", label: "Ciclo Standard", desc: "Flusso ordinario: Pianificazione (frontier) → Coding (standard/veloce) → Revisione (frontier) → Merge." },
    { id: "relay", label: "Relay & Quota", desc: "Esaurimento quota: agents-relay cede da Claude Code → Antigravity → Copilot (OmniRoute) e ripristina al reset." },
    { id: "security", label: "Sicurezza & Sandbox", desc: "Regola 3: auth, segreti, crittografia e dati personali bloccati per modelli gratuiti e vincolati a frontier." },
    { id: "reject", label: "Bocciatura & Escalation", desc: "Regola 4: 1ª bocciatura in revisione = stesso tier con note; ≥2ª bocciatura = escalation al tier superiore." },
  ];

  // SVG a 3 fasce orizzontali:
  // Top: Fasi di Build del Piano (5 nodi)
  // Center: Bus delle Regole & Relay (scambio di palla, scudo sicurezza, loop escalation)
  // Bottom: Harness & Modelli (4 schede)
  const svgW = 980;
  const svgH = 470;

  const phaseX: Record<PhaseSpec["id"], number> = {
    plan: 105,
    code: 300,
    security: 490,
    review: 685,
    merge: 875,
  };
  const phaseY = 64;

  const harnessX: Record<HarnessSpec["id"], number> = {
    "claude-code": 135,
    antigravity: 375,
    copilot: 615,
    codex: 855,
  };
  const harnessY = 365;

  const phaseSvg = PHASES.map((p) => {
    const cx = phaseX[p.id];
    const isSec = p.id === "security";
    const isRev = p.id === "review";
    const cls = `fl-node fl-phase fl-phase-${p.id}${isSec ? " fl-sec-node" : ""}${isRev ? " fl-rev-node" : ""}`;
    return `<g class="${cls}" data-inspect="phase:${e(p.id)}" tabindex="0" role="button" aria-label="${e(p.label)}">` +
      `<rect x="${cx - 84}" y="${phaseY - 34}" width="168" height="68" rx="12"/>` +
      `<text class="fl-n-title" x="${cx}" y="${phaseY - 10}" text-anchor="middle">${e(p.label)}</text>` +
      `<text class="fl-n-tier" x="${cx}" y="${phaseY + 8}" text-anchor="middle">${e(p.tier)}</text>` +
      `<text class="fl-n-sub" x="${cx}" y="${phaseY + 23}" text-anchor="middle">${e(p.ruleRef)}</text>` +
      `</g>`;
  }).join("");

  const harnessSvg = HARNESSES.map((h) => {
    const cx = harnessX[h.id];
    const isHolder = live.holder === h.id || (h.id === "claude-code" && live.holder === "claude");
    const isActive = live.activeHarnesses.has(h.id);
    const isWarn = (h.id === "claude-code" && live.claudeExhausted) || (h.id === "antigravity" && live.agLow);
    const cls = `fl-node fl-harness fl-h-${h.id}${isHolder ? " fl-is-holder" : ""}${isActive ? " fl-is-active" : ""}${isWarn ? " fl-is-warn" : ""}`;
    const topModel = h.tiers[0].models[0] !== "non disponibile" ? h.tiers[0].models[0] : h.tiers[1].models[0];
    const badge = isHolder ? "DETENTORE" : isWarn ? "QUOTA BASSA" : h.rank;
    return `<g class="${cls}" data-inspect="harness:${e(h.id)}" tabindex="0" role="button" aria-label="${e(h.name)}">` +
      `<rect x="${cx - 105}" y="${harnessY - 46}" width="210" height="92" rx="14"/>` +
      `<circle class="fl-pulse-dot" cx="${cx - 87}" cy="${harnessY - 26}" r="5"/>` +
      `<text class="fl-n-title" x="${cx - 74}" y="${harnessY - 22}">${e(h.name)}</text>` +
      `<text class="fl-n-badge" x="${cx + 92}" y="${harnessY - 22}" text-anchor="end">${e(badge)}</text>` +
      `<text class="fl-n-sub" x="${cx}" y="${harnessY - 2}" text-anchor="middle">${e(h.role)}</text>` +
      `<text class="fl-n-model" x="${cx}" y="${harnessY + 16}" text-anchor="middle">${e(topModel)}</text>` +
      `<text class="fl-n-tier" x="${cx}" y="${harnessY + 34}" text-anchor="middle">${e(h.account)}</text>` +
      `</g>`;
  }).join("");

  // Connessioni animate tra Fasi, Bus centrale e Harness
  const edgesSvg = [
    // Flusso orizzontale fasi
    { id: "p-plan-code", d: `M ${phaseX.plan + 84} ${phaseY} L ${phaseX.code - 84} ${phaseY}`, cls: "fl-edge fl-e-normal fl-e-flow" },
    { id: "p-code-rev", d: `M ${phaseX.code + 84} ${phaseY - 12} Q 490 12 ${phaseX.review - 84} ${phaseY - 12}`, cls: "fl-edge fl-e-normal fl-e-flow" },
    { id: "p-sec-rev", d: `M ${phaseX.security + 84} ${phaseY} L ${phaseX.review - 84} ${phaseY}`, cls: "fl-edge fl-e-security fl-e-flow" },
    { id: "p-rev-merge", d: `M ${phaseX.review + 84} ${phaseY} L ${phaseX.merge - 84} ${phaseY}`, cls: "fl-edge fl-e-normal fl-e-flow" },
    // Loop bocciatura (Revisione -> Coding)
    { id: "p-rev-reject", d: `M ${phaseX.review - 30} ${phaseY + 34} Q 490 165 ${phaseX.code + 30} ${phaseY + 34}`, cls: "fl-edge fl-e-reject fl-e-flow" },
    // Archi verticali Fase <-> Harness
    { id: "h-claude-plan", d: `M ${harnessX["claude-code"]} ${harnessY - 46} C ${harnessX["claude-code"]} 210, ${phaseX.plan} 190, ${phaseX.plan} ${phaseY + 34}`, cls: "fl-edge fl-e-frontier fl-e-normal fl-e-security fl-e-flow" },
    { id: "h-claude-rev", d: `M ${harnessX["claude-code"] + 30} ${harnessY - 46} C ${harnessX["claude-code"] + 80} 230, ${phaseX.review - 40} 200, ${phaseX.review - 20} ${phaseY + 34}`, cls: "fl-edge fl-e-frontier fl-e-normal fl-e-reject fl-e-flow" },
    { id: "h-ag-code", d: `M ${harnessX.antigravity - 20} ${harnessY - 46} C ${harnessX.antigravity - 40} 220, ${phaseX.code} 210, ${phaseX.code} ${phaseY + 34}`, cls: "fl-edge fl-e-standard fl-e-normal fl-e-relay fl-e-flow" },
    { id: "h-ag-sec", d: `M ${harnessX.antigravity + 20} ${harnessY - 46} C ${harnessX.antigravity + 40} 220, ${phaseX.security - 20} 210, ${phaseX.security - 15} ${phaseY + 34}`, cls: "fl-edge fl-e-frontier fl-e-security fl-e-flow" },
    { id: "h-ag-merge", d: `M ${harnessX.antigravity + 45} ${harnessY - 46} C ${harnessX.antigravity + 140} 250, ${phaseX.merge - 30} 220, ${phaseX.merge} ${phaseY + 34}`, cls: "fl-edge fl-e-frontier fl-e-relay fl-e-flow" },
    { id: "h-cop-code", d: `M ${harnessX.copilot - 25} ${harnessY - 46} C ${harnessX.copilot - 60} 235, ${phaseX.code + 40} 220, ${phaseX.code + 30} ${phaseY + 34}`, cls: "fl-edge fl-e-standard fl-e-normal fl-e-relay fl-e-flow" },
    // Arco bloccato Copilot -> Sicurezza
    { id: "h-cop-sec-block", d: `M ${harnessX.copilot} ${harnessY - 46} C ${harnessX.copilot - 20} 240, ${phaseX.security + 30} 210, ${phaseX.security + 20} ${phaseY + 34}`, cls: "fl-edge fl-e-blocked fl-e-security" },
    // Relay orizzontale tra Harness
    { id: "r-claude-ag", d: `M ${harnessX["claude-code"] + 105} ${harnessY - 10} Q 255 ${harnessY - 52} ${harnessX.antigravity - 105} ${harnessY - 10}`, cls: "fl-edge fl-e-relay fl-e-flow" },
    { id: "r-ag-claude", d: `M ${harnessX.antigravity - 105} ${harnessY + 14} Q 255 ${harnessY + 52} ${harnessX["claude-code"] + 105} ${harnessY + 14}`, cls: "fl-edge fl-e-relay fl-e-restore fl-e-flow" },
    { id: "r-ag-cop", d: `M ${harnessX.antigravity + 105} ${harnessY} Q 495 ${harnessY - 38} ${harnessX.copilot - 105} ${harnessY}`, cls: "fl-edge fl-e-relay fl-e-flow" },
  ].map((x) => `<path id="${e(x.id)}" class="${e(x.cls)}" d="${e(x.d)}" marker-end="url(#fl-arr)"/>`).join("");

  // Scudo sicurezza centrale + Pillole di regole sul bus centrale
  const busSvg = `<g class="fl-bus">` +
    `<rect class="fl-bus-bg" x="45" y="188" width="890" height="72" rx="14"/>` +
    `<text class="fl-bus-title" x="65" y="210">MOTORE DELLE REGOLE (harness-skills + agents-relay)</text>` +
    `<text class="fl-bus-sub fl-bus-pill-normal" x="65" y="232">Delega: frontier → standard (coding) · Revisione: sempre frontier</text>` +
    `<text class="fl-bus-sub fl-bus-pill-relay" x="65" y="248">Relay: Claude ⇄ Antigravity (ripristino ≤ 1g attende) · Copilot su S/M todo</text>` +
    `<g class="fl-shield" transform="translate(555,224)">` +
    `<rect x="-95" y="-22" width="190" height="44" rx="10"/>` +
    `<text x="0" y="-3" text-anchor="middle" class="fl-shield-t">SCUDO REGOLA 3</text>` +
    `<text x="0" y="13" text-anchor="middle" class="fl-shield-s">No segreti / auth su free</text>` +
    `</g>` +
    `<g class="fl-escalate" transform="translate(795,224)">` +
    `<rect x="-118" y="-22" width="236" height="44" rx="10"/>` +
    `<text x="0" y="-3" text-anchor="middle" class="fl-esc-t">LOOP REVISIONE (Regola 4)</text>` +
    `<text x="0" y="13" text-anchor="middle" class="fl-esc-s">1ª bocciatura = stesso tier · ≥2ª = +1 tier</text>` +
    `</g>` +
    `</g>`;

  const scenarioBtns = scenarioLabels.map((sc) =>
    `<button class="fl-sc-btn${sc.id === "live" ? " is-active" : ""}" data-scenario="${e(sc.id)}" data-desc="${e(sc.desc)}">${e(sc.label)}</button>`
  ).join("");

  const cardsHtml = HARNESSES.map((h) => {
    const isHolder = live.holder === h.id || (h.id === "claude-code" && live.holder === "claude");
    return `<article class="fl-card fl-card-${e(h.id)}${isHolder ? " is-holder" : ""}" data-card="harness:${e(h.id)}">` +
      `<header><h3>${e(h.name)}</h3><span class="tag">${e(isHolder ? "Detentore" : h.rank)}</span></header>` +
      `<p class="dim">${e(h.account)} · <code>${e(h.subagent)}</code></p>` +
      `<div class="fl-tiers">${h.tiers.map(tierBadge).join("")}</div>` +
      `<ul class="fl-rules">${h.rules.map((r) => `<li>${e(r)}</li>`).join("")}</ul>` +
      `</article>`;
  }).join("");

  const phasesHtml = PHASES.map((p) =>
    `<article class="fl-card fl-card-phase" data-card="phase:${e(p.id)}">` +
    `<header><h3>${e(p.label)}</h3><span class="tag">${e(p.tier)}</span></header>` +
    `<p>${e(p.summary)}</p>` +
    `<p class="dim"><b>Harness:</b> ${e(p.harnesses.join(" · "))}</p>` +
    `<p class="dim"><b>Regole:</b> ${e(p.ruleRef)}</p>` +
    `</article>`
  ).join("");

  return `<div class="flow-root" data-scenario="${e(live.activeScenario)}" data-live-scenario="${e(live.activeScenario)}">` +
    `<div class="fl-toolbar">` +
      `<div class="fl-sc-group" role="group" aria-label="Scenari di interazione">${scenarioBtns}</div>` +
      `<div class="fl-live-pill" title="${e(live.statusLine)}"><span class="fl-live-dot"></span><span>${e(live.statusLine)}</span></div>` +
    `</div>` +
    `<p class="fl-sc-desc" id="fl-sc-desc">${e(scenarioLabels[0].desc)}</p>` +
    `<svg class="fl-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Mappa interattiva tra harness, modelli e fasi del piano">` +
      `<defs>` +
        `<marker id="fl-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">` +
          `<path d="M 0 1 L 9 5 L 0 9 z" class="fl-arr-head"/>` +
        `</marker>` +
      `</defs>` +
      `<title>Interazione tra harness, modelli e fasi del piano secondo harness-skills</title>` +
      edgesSvg + busSvg + phaseSvg + harnessSvg +
    `</svg>` +
    `<div class="fl-legend">` +
      `<span><i class="fl-dot fl-dot-frontier"></i> Frontier (pianificazione, sicurezza, revisione, merge)</span>` +
      `<span><i class="fl-dot fl-dot-standard"></i> Standard / Veloce (coding e delega)</span>` +
      `<span><i class="fl-dot fl-dot-relay"></i> Relay / Cambio quota</span>` +
      `<span><i class="fl-dot fl-dot-reject"></i> Bocciatura &amp; Escalation</span>` +
      `<span><i class="fl-dot fl-dot-block"></i> Blocco sicurezza sandbox</span>` +
    `</div>` +
    `<h2>Fasi di build del piano</h2><div class="fl-grid fl-grid-phases">${phasesHtml}</div>` +
    `<h2>Harness, tier e catena di fallback modelli</h2><div class="fl-grid fl-grid-harnesses">${cardsHtml}</div>` +
  `</div>`;
}

export const FLOW_CSS = `
.tabbar{display:flex;gap:6px;margin:6px 0 12px;border-bottom:1px solid var(--vscode-widget-border,#444);padding-bottom:8px;flex-wrap:wrap}
.tabbar .tab-btn{background:var(--vscode-editorWidget-background,#252526);color:var(--vscode-foreground);border:1px solid var(--vscode-widget-border,#444);border-radius:6px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:all .15s ease}
.tabbar .tab-btn:hover{border-color:var(--vscode-focusBorder,#007fd4)}
.tabbar .tab-btn.is-active{background:var(--vscode-button-background,#0e639c);color:var(--vscode-button-foreground,#fff);border-color:transparent}
.tab-panel.is-hidden{display:none}
.flow-root{display:flex;flex-direction:column;gap:10px}
.fl-toolbar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.fl-sc-group{display:flex;gap:6px;flex-wrap:wrap}
.fl-sc-btn{background:var(--vscode-editorWidget-background,#252526);color:var(--vscode-foreground);border:1px solid var(--vscode-widget-border,#444);border-radius:999px;padding:4px 11px;font-size:11px;cursor:pointer;transition:all .15s ease}
.fl-sc-btn:hover{border-color:var(--vscode-charts-blue,#38f)}
.fl-sc-btn.is-active{background:var(--vscode-charts-blue,#38f);color:#fff;border-color:transparent;font-weight:600}
.fl-live-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:11px;background:var(--vscode-editorWidget-background,#252526);border:1px solid var(--vscode-widget-border,#444)}
.fl-live-dot{width:8px;height:8px;border-radius:50%;background:var(--vscode-charts-green,#3a3);box-shadow:0 0 0 0 rgba(51,170,51,.7);animation:fl-pulse 2s infinite}
.fl-sc-desc{font-size:12px;color:var(--vscode-descriptionForeground);margin:0}
.fl-svg{width:100%;height:auto;display:block;border-radius:12px;background:radial-gradient(circle at 50% 45%, rgba(56,139,253,.09), transparent 70%), var(--vscode-editorWidget-background,#1e1e1e);border:1px solid var(--vscode-widget-border,#3a3a3a)}
.fl-node{cursor:pointer}
.fl-node rect{fill:var(--vscode-editor-background,#1b1b1c);stroke:var(--vscode-widget-border,#4a4a4a);stroke-width:1.4;transition:stroke .2s,filter .2s}
.fl-node:hover rect,.fl-node.is-selected rect{stroke:var(--vscode-charts-blue,#38f);stroke-width:2.4;filter:drop-shadow(0 0 6px rgba(56,139,253,.35))}
.fl-phase-plan rect,.fl-phase-review rect,.fl-phase-merge rect{stroke:var(--vscode-charts-purple,#a6d)}
.fl-phase-code rect{stroke:var(--vscode-charts-blue,#38f)}
.fl-sec-node rect{stroke:var(--vscode-charts-red,#d44)}
.fl-h-claude-code rect{stroke:#38bdf8}.fl-h-antigravity rect{stroke:#34d399}.fl-h-copilot rect{stroke:#fbbf24}.fl-h-codex rect{stroke:#94a3b8;stroke-dasharray:4 3}
.fl-is-holder rect{stroke-width:2.8;filter:drop-shadow(0 0 8px rgba(56,189,248,.38))}
.fl-is-warn rect{stroke:var(--vscode-charts-orange,#e90)}
.fl-pulse-dot{fill:#64748b}
.fl-is-active .fl-pulse-dot,.fl-is-holder .fl-pulse-dot{fill:var(--vscode-charts-green,#3a3);animation:fl-dot-blink 1.6s infinite}
.fl-is-warn .fl-pulse-dot{fill:var(--vscode-charts-orange,#e90)}
.fl-n-title{fill:var(--vscode-foreground);font-size:12px;font-weight:700;font-family:var(--vscode-font-family)}
.fl-n-tier{fill:var(--vscode-charts-purple,#c084fc);font-size:10px;font-weight:600;font-family:var(--vscode-font-family)}
.fl-n-model{fill:var(--vscode-foreground);font-size:10px;font-family:var(--vscode-editor-font-family,monospace)}
.fl-n-sub{fill:var(--vscode-descriptionForeground);font-size:9.5px;font-family:var(--vscode-font-family)}
.fl-n-badge{fill:var(--vscode-charts-green,#4ade80);font-size:9px;font-weight:700;font-family:var(--vscode-font-family)}
.fl-is-warn .fl-n-badge{fill:var(--vscode-charts-orange,#fbbf24)}
.fl-bus-bg{fill:rgba(125,125,125,.08);stroke:var(--vscode-widget-border,#444);stroke-dasharray:3 3}
.fl-bus-title{fill:var(--vscode-foreground);font-size:10.5px;font-weight:700;letter-spacing:.05em}
.fl-bus-sub{fill:var(--vscode-descriptionForeground);font-size:10px}
.fl-shield rect{fill:rgba(220,53,69,.12);stroke:var(--vscode-charts-red,#e55);stroke-width:1.4}
.fl-shield-t{fill:var(--vscode-charts-red,#f66);font-size:10px;font-weight:700}
.fl-shield-s{fill:var(--vscode-descriptionForeground);font-size:9.5px}
.fl-escalate rect{fill:rgba(245,158,11,.1);stroke:var(--vscode-charts-orange,#e90);stroke-width:1.4}
.fl-esc-t{fill:var(--vscode-charts-orange,#fbbf24);font-size:10px;font-weight:700}
.fl-esc-s{fill:var(--vscode-descriptionForeground);font-size:9.5px}
.fl-arr-head{fill:var(--vscode-descriptionForeground)}
.fl-edge{fill:none;stroke:var(--vscode-descriptionForeground);stroke-width:1.6;opacity:.22;transition:opacity .25s,stroke .25s}
.fl-e-frontier{stroke:#c084fc}.fl-e-standard{stroke:#38bdf8}.fl-e-relay{stroke:#34d399}.fl-e-reject{stroke:#f59e0b}.fl-e-blocked{stroke:#ef4444;stroke-dasharray:4 4}
.flow-root[data-scenario="normal"] .fl-e-normal,
.flow-root[data-scenario="relay"] .fl-e-relay,
.flow-root[data-scenario="security"] .fl-e-security,
.flow-root[data-scenario="reject"] .fl-e-reject{opacity:.95;stroke-width:2.3}
.flow-root[data-scenario="normal"] .fl-e-normal.fl-e-flow,
.flow-root[data-scenario="relay"] .fl-e-relay.fl-e-flow,
.flow-root[data-scenario="security"] .fl-e-security.fl-e-flow,
.flow-root[data-scenario="reject"] .fl-e-reject.fl-e-flow{stroke-dasharray:8 6;animation:fl-dash 1.2s linear infinite}
.flow-root[data-scenario="security"] .fl-shield rect{stroke-width:2.5;filter:drop-shadow(0 0 8px rgba(239,68,68,.5))}
.flow-root[data-scenario="reject"] .fl-escalate rect{stroke-width:2.5;filter:drop-shadow(0 0 8px rgba(245,158,11,.5))}
.fl-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:var(--vscode-descriptionForeground)}
.fl-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:middle}
.fl-dot-frontier{background:#c084fc}.fl-dot-standard{background:#38bdf8}.fl-dot-relay{background:#34d399}.fl-dot-reject{background:#f59e0b}.fl-dot-block{background:#ef4444}
.fl-grid{display:grid;gap:10px}
.fl-grid-phases{grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.fl-grid-harnesses{grid-template-columns:repeat(auto-fit,minmax(290px,1fr))}
.fl-card{background:var(--vscode-editorWidget-background,#252526);border:1px solid var(--vscode-widget-border,#444);border-radius:10px;padding:10px 12px;transition:border-color .15s,box-shadow .15s}
.fl-card header{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px}
.fl-card h3{margin:0;font-size:13px}
.fl-card.is-holder{border-color:#38bdf8}
.fl-card.is-selected{border-color:var(--vscode-charts-blue,#38f);box-shadow:0 0 0 2px rgba(56,139,253,.28)}
.fl-tiers{display:flex;flex-direction:column;gap:5px;margin:8px 0}
.fl-tier-row{display:flex;align-items:flex-start;gap:6px;font-size:11px;line-height:1.4}
.fl-tier{min-width:58px;text-align:center;border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700;text-transform:uppercase}
.fl-tier-frontier{background:rgba(192,132,252,.18);color:#d8b4fe;border:1px solid rgba(192,132,252,.4)}
.fl-tier-standard{background:rgba(56,189,248,.18);color:#7dd3fc;border:1px solid rgba(56,189,248,.4)}
.fl-tier-veloce{background:rgba(52,211,153,.18);color:#6ee7b7;border:1px solid rgba(52,211,153,.4)}
.fl-models{word-break:break-word}
.fl-rules{margin:6px 0 0;padding-left:16px;font-size:11px;color:var(--vscode-descriptionForeground)}
@keyframes fl-dash{from{stroke-dashoffset:28}to{stroke-dashoffset:0}}
@keyframes fl-pulse{0%{box-shadow:0 0 0 0 rgba(51,170,51,.65)}70%{box-shadow:0 0 0 7px rgba(51,170,51,0)}100%{box-shadow:0 0 0 0 rgba(51,170,51,0)}}
@keyframes fl-dot-blink{0%,100%{opacity:1}50%{opacity:.35}}
`;

export const FLOW_SCRIPT = `
(function(){
  function setTab(name){
    document.querySelectorAll('.tab-btn').forEach(function(b){
      var active=b.getAttribute('data-tab')===name;
      b.classList.toggle('is-active',active);
      b.setAttribute('aria-selected',active?'true':'false');
    });
    document.querySelectorAll('.tab-panel').forEach(function(p){
      p.classList.toggle('is-hidden',p.getAttribute('data-panel')!==name);
    });
  }
  document.addEventListener('click',function(ev){
    var t=ev.target; if(!(t instanceof Element)) return;
    var tab=t.closest('.tab-btn[data-tab]');
    if(tab){ setTab(tab.getAttribute('data-tab')); return; }
    var sc=t.closest('.fl-sc-btn[data-scenario]');
    if(sc){
      var root=document.querySelector('.flow-root'); if(!root) return;
      var s=sc.getAttribute('data-scenario');
      document.querySelectorAll('.fl-sc-btn').forEach(function(b){ b.classList.toggle('is-active',b===sc); });
      var effective=s==='live'?(root.getAttribute('data-live-scenario')||'normal'):s;
      root.setAttribute('data-scenario',effective);
      var d=document.getElementById('fl-sc-desc');
      if(d) d.textContent=sc.getAttribute('data-desc')||'';
      return;
    }
    var insp=t.closest('[data-inspect]');
    if(insp){
      var key=insp.getAttribute('data-inspect');
      document.querySelectorAll('[data-inspect].is-selected').forEach(function(el){ el.classList.remove('is-selected'); });
      document.querySelectorAll('.fl-card.is-selected').forEach(function(el){ el.classList.remove('is-selected'); });
      insp.classList.add('is-selected');
      var card=document.querySelector('.fl-card[data-card="'+key+'"]');
      if(card){ card.classList.add('is-selected'); card.scrollIntoView({behavior:'smooth',block:'nearest'}); }
    }
  });
})();
`;
