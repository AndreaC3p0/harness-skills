// Test suites running in the repository's worktrees (Linux: /proc). Only the runner's name leaves this
// module, never the command line.
import * as fs from "node:fs";
import * as path from "node:path";

export interface TestRun {
  runner: string;
  worktree: string; // folder name
  task: string; // from the worktree name or branch, "" if none
  since: number | null;
}

export interface Worktree { path: string; branch: string }

export function parseWorktrees(porcelain: string): Worktree[] {
  const out: Worktree[] = [];
  for (const line of porcelain.split("\n")) {
    if (line.startsWith("worktree ")) out.push({ path: line.slice(9), branch: "" });
    else if (line.startsWith("branch ") && out.length) out[out.length - 1].branch = line.slice(7).replace("refs/heads/", "");
  }
  return out;
}

export function testRunner(argv: string[]): string {
  const base = argv.map((a) => path.basename(a));
  if (base.slice(0, 2).includes("pytest") || argv.some((a, i) => a === "-m" && argv[i + 1] === "pytest")) return "pytest";
  if (/^(npm|pnpm|yarn)/.test(base[0] ?? "") && argv[1] === "test") return `${base[0]} test`;
  if (base[0] === "node" && argv.includes("--test")) return "node --test";
  if ((base[0] === "cargo" || base[0] === "go") && argv[1] === "test") return `${base[0]} test`;
  if (base.slice(0, 2).includes("bats")) return "bats";
  return "";
}

export function findTestRuns(worktrees: Worktree[], proc = "/proc"): TestRun[] {
  const found = new Map<string, TestRun>();
  // longest path first: a worktree may sit inside the main checkout
  const trees = [...worktrees].sort((a, b) => b.path.length - a.path.length);
  let pids: string[] = [];
  try {
    pids = fs.readdirSync(proc).filter((p) => /^\d+$/.test(p));
  } catch {
    return [];
  }
  for (const pid of pids) {
    try {
      const cwd = fs.readlinkSync(path.join(proc, pid, "cwd"));
      const tree = trees.find((t) => cwd === t.path || cwd.startsWith(t.path + path.sep));
      if (!tree) continue;
      const runner = testRunner(fs.readFileSync(path.join(proc, pid, "cmdline"), "utf8").split("\0"));
      if (!runner) continue;
      const since = fs.statSync(path.join(proc, pid)).ctimeMs / 1000;
      const worktree = path.basename(tree.path);
      const key = `${tree.path}\0${runner}`;
      const old = found.get(key);
      if (old) old.since = Math.min(old.since ?? since, since);
      else found.set(key, { runner, worktree, task: /T\d{2,6}[a-z]?(?![0-9])/.exec(`${tree.branch} ${worktree}`)?.[0] ?? "", since });
    } catch {
      /* process gone or not ours */
    }
  }
  return [...found.values()].sort((a, b) => a.worktree.localeCompare(b.worktree));
}
