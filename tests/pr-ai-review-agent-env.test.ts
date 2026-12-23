import { describe, expect, it } from "vitest";
import { agentProcessEnv } from "@/modules/pr-ai-review/lib/agent-env";

describe("agentProcessEnv", () => {
  it("overrides HOME and prepends the agent bin dir", () => {
    const env = agentProcessEnv({
      HOME: "/home/node",
      PATH: "/usr/bin",
      PR_FLOW_AGENT_HOME: "/home/rigon",
      PR_FLOW_AGENT_BIN: "/opt/pr-flow-agents/bin"
    });

    expect(env.HOME).toBe("/home/rigon");
    expect(env.PATH).toBe("/opt/pr-flow-agents/bin:/usr/bin");
  });

  it("keeps the process env when agent overrides are empty", () => {
    const env = agentProcessEnv({
      HOME: "/home/node",
      PATH: "/usr/bin"
    });

    expect(env.HOME).toBe("/home/node");
    expect(env.PATH).toBe("/usr/bin");
  });
});
