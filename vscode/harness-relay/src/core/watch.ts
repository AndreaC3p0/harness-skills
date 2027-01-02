import * as os from "node:os";
import * as path from "node:path";
import { projectDir } from "./subagents";

/** [folder, glob] pairs whose changes alter what the views show. */
export function watchTargets(common: string): [string, string][] {
  const agents = path.join(common, "agents");
  const home = os.homedir();
  const state = process.env.XDG_STATE_HOME || path.join(home, ".local", "state");
  const repo = path.basename(common) === ".git" ? path.dirname(common) : common;
  return [
    [agents, "*"], [path.join(agents, "sessions"), "*"], [path.join(agents, "locks"), "*"], [path.join(agents, "relay"), "state.json"],
    [path.join(agents, "relay"), "log"], [path.join(home, ".local", "state", "agents-relay"), "usage-*.json"],
    [path.join(state, "harness-skills", "quota"), "*"], [projectDir(repo), "**/subagents/*"],
  ];
}
