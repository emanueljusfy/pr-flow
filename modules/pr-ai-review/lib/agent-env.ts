type EnvMap = Record<string, string | undefined>;

/** Env for local agent CLIs. Docker mounts host credentials under `PR_FLOW_AGENT_HOME`. */
export function agentProcessEnv(base: EnvMap = process.env): NodeJS.ProcessEnv {
  const env = { ...base } as NodeJS.ProcessEnv;
  const home = base.PR_FLOW_AGENT_HOME?.trim();
  const bin = base.PR_FLOW_AGENT_BIN?.trim();

  if (home) {
    env.HOME = home;
  }
  if (bin) {
    env.PATH = `${bin}:${base.PATH ?? ""}`;
  }

  return env;
}
