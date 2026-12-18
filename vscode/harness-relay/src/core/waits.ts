import type { RemoteCheck, Snapshot } from "./collect";
import { formatRelative, formatTime } from "./util";

export interface Wait {
  text: string;
  blocking: boolean;
}

const EVENT_WAIT = /attend|insufficiente|non puo'/i;

export function computeWaits(s: Snapshot, check: RemoteCheck | null = null): Wait[] {
  const w: Wait[] = [];
  const now = s.now;
  if (s.relay.ok && s.relay.value.kind === "ok") {
    const r = s.relay.value.status;
    if (r.claudeExhaustedUntil !== null && r.claudeExhaustedUntil > now) {
      w.push({ blocking: true, text: `Claude esaurito fino alle ${formatTime(r.claudeExhaustedUntil)} (${formatRelative(r.claudeExhaustedUntil, now)})` });
    }
    if (r.yieldRequestedAt !== null) {
      w.push({ blocking: true, text: `Richiesta di cessione del lavoro ${formatRelative(r.yieldRequestedAt, now)}` });
    }
    if (EVENT_WAIT.test(r.lastEvent)) w.push({ blocking: true, text: `Ultimo evento del relay: ${r.lastEvent}` });
  }
  if (s.copilotBlocked.ok && s.copilotBlocked.value && now - s.copilotBlocked.value.at < 6 * 3600) {
    w.push({ blocking: false, text: `Copilot fermo: modello gratuito limitato (429), ultima esecuzione ${formatRelative(s.copilotBlocked.value.at, now)}` });
  }
  if (s.quotaSigns.ok) {
    for (const q of s.quotaSigns.value) {
      w.push({ blocking: false, text: `${q.harness} / ${q.model} esaurito fino alle ${formatTime(q.until)} (${formatRelative(q.until, now)})` });
    }
  }
  if (s.plan.ok) {
    const claimed = new Set(check && check.result.ok ? check.result.value.claims : []);
    for (const b of s.plan.value.blocked) {
      w.push({ blocking: false, text: `${b.task.id} attende ${b.waiting.join(", ")}` });
    }
    for (const t of [...s.plan.value.ready, ...s.plan.value.blocked.map((b) => b.task)]) {
      if (claimed.has(t.id)) w.push({ blocking: false, text: `${t.id} preso sul remote` });
    }
  }
  return w;
}
