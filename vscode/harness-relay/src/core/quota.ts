export interface QuotaSign {
  harness: string;
  model: string;
  until: number;
}

/** File `<harness>__<modello>` with end epoch; returns only the marks still in the future. */
export function parseQuotaSign(name: string, content: string, nowSec: number): QuotaSign | null {
  const i = name.indexOf("__");
  if (i <= 0) return null;
  const until = Number(content.trim());
  if (!Number.isFinite(until) || until <= nowSec) return null;
  return { harness: name.slice(0, i), model: name.slice(i + 2), until };
}
