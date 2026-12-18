// Parser puri per la sezione "Collaboratori remoti" (regola 0: progetti condivisi).

const REMOTE_NAME = /^[A-Za-z0-9._-]{1,64}$/;

export function isValidRemoteName(n: unknown): n is string {
  return typeof n === "string" && REMOTE_NAME.test(n);
}

/** Toglie le credenziali (`user:pass@`, `token@`) dagli URL con schema; lascia host e percorso. */
export function sanitizeUrl(url: string): string {
  return url.trim().replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/@\s]*@/, "$1");
}

export interface Remote {
  name: string;
  url: string;
}

/** `git remote -v`: nome e URL ripulito, una riga per remote. */
export function parseRemotes(text: string): Remote[] {
  const seen = new Map<string, Remote>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)(?:\s+\((?:fetch|push)\))?$/.exec(line.trim());
    if (!m || !isValidRemoteName(m[1]) || seen.has(m[1])) continue;
    seen.set(m[1], { name: m[1], url: sanitizeUrl(m[2]) });
  }
  return [...seen.values()];
}

export interface LogEntry {
  name: string;
  email: string;
  ts: number;
}

/** `git log --format=%an%x09%ae%x09%ct`. */
export function parseGitLog(text: string): LogEntry[] {
  const out: LogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.split("\t");
    if (p.length < 3) continue;
    const ts = Number(p[2]);
    if (!Number.isFinite(ts)) continue;
    out.push({ name: p[0], email: p[1].toLowerCase(), ts });
  }
  return out;
}

export interface OtherAuthor {
  name: string;
  commits: number;
  last: number;
  domain: string; // solo il dominio: l'email è un dato personale
}

export function emailDomain(email: string): string {
  const i = email.lastIndexOf("@");
  return i < 0 ? "" : email.slice(i + 1);
}

/** Autori diversi dall'utente locale (confronto sull'email), con numero di commit e ultimo. */
export function otherAuthors(entries: LogEntry[], localEmail: string): OtherAuthor[] {
  const me = localEmail.trim().toLowerCase();
  const map = new Map<string, OtherAuthor>();
  for (const e of entries) {
    if (e.email === me) continue;
    const a = map.get(e.email);
    if (a) {
      a.commits++;
      a.last = Math.max(a.last, e.ts);
    } else map.set(e.email, { name: e.name, commits: 1, last: e.ts, domain: emailDomain(e.email) });
  }
  return [...map.values()].sort((a, b) => b.last - a.last);
}

export interface RemoteBranch {
  ref: string;
  ts: number;
  author: string;
}

/**
 * `git for-each-ref refs/remotes --format=%(refname:short)%09%(committerdate:unix)%09%(authorname)%09%(authoremail)`
 * Tiene i soli `*​/agent/*` il cui autore (email) non è l'utente locale.
 */
export function parseRemoteBranches(text: string, localEmail: string): RemoteBranch[] {
  const me = localEmail.trim().toLowerCase();
  const out: RemoteBranch[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.split("\t");
    if (p.length < 3) continue;
    const ts = Number(p[1]);
    if (!Number.isFinite(ts) || !/^[^/]+\/agent\//.test(p[0])) continue;
    const email = (p[3] ?? "").replace(/^<|>$/g, "").toLowerCase();
    if (email !== "" && email === me) continue;
    out.push({ ref: p[0], ts, author: p[2] });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

export interface LsRemote {
  claims: string[];
  branches: string[];
}

/** `git ls-remote --refs <remote> refs/claims/* refs/heads/agent/*`. */
export function parseLsRemote(text: string): LsRemote {
  const claims: string[] = [];
  const branches: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^[0-9a-f]{7,64}\s+(refs\/\S+)$/.exec(line.trim());
    if (!m) continue;
    if (m[1].startsWith("refs/claims/")) claims.push(m[1].slice("refs/claims/".length));
    else if (m[1].startsWith("refs/heads/agent/")) branches.push(m[1].slice("refs/heads/".length));
  }
  return { claims, branches };
}

/** Nomi dei maintainer: elenco puntato sotto un titolo che contiene "Maintainer". */
export function parseMaintainers(agentsMd: string): string[] {
  const names: string[] = [];
  let inside = false;
  for (const line of agentsMd.split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) {
      inside = /maintainer/i.test(line);
      continue;
    }
    if (!inside) continue;
    const m = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (!m) continue;
    const name = m[1]
      .replace(/[*_`]/g, "")
      .replace(/\s*[(<\[].*$/, "")
      .replace(/\s+[-–—:].*$/, "")
      .trim();
    if (name) names.push(name);
  }
  return names;
}

export interface Sharing {
  shared: boolean;
  reason: string;
}

export function classifySharing(maintainers: string[], remotes: number, others: number): Sharing {
  if (maintainers.length > 0) return { shared: true, reason: "maintainer elencati in AGENTS.md" };
  if (others > 0) return { shared: true, reason: "autori diversi sul remote" };
  if (remotes === 0) return { shared: false, reason: "nessun remote" };
  return { shared: false, reason: "nessun altro autore sul remote" };
}
