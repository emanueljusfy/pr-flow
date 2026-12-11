import os from "node:os";
import { describe, expect, it } from "vitest";
import { PUT as putConfig } from "@/app/api/prs/ai-review/config/route";
import {
  getAgentAdapter,
  listAiReviewAgents,
  resolveAdapterBinary
} from "@/modules/pr-ai-review/lib/agent-registry";
import { runReviewAgent } from "@/modules/pr-ai-review/lib/agent-runner";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

const cwd = os.tmpdir();

function put(body: unknown) {
  return putConfig(
    new Request("http://localhost/api/prs/ai-review/config", {
      method: "PUT",
      body: JSON.stringify(body)
    })
  );
}

describe("ai review kiro agent", () => {
  it("accepts agentId kiro", async () => {
    await withAiReviewTestDb(async () => {
      const response = await put({ agentId: "kiro" });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ agentId: "kiro" });
    });
  });

  it("rejects unknown agentId", async () => {
    await withAiReviewTestDb(async () => {
      const response = await put({ agentId: "not-a-real-agent" });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Agente desconhecido." });
    });
  });

  it("invokes kiro-cli with headless args", async () => {
    const adapter = getAgentAdapter("kiro");
    expect(adapter?.binary).toBe("kiro-cli");
    expect(adapter?.buildArgs("revise https://example/pull/1")).toEqual([
      "chat",
      "--v3",
      "--no-interactive",
      "--trust-all-tools",
      "--trust-workspace",
      "revise https://example/pull/1"
    ]);

    let seenBinary: string | null = null;
    let seenArgs: string[] | null = null;
    const result = await runReviewAgent({
      agentId: "kiro",
      prompt: "revise https://example/pull/1",
      cwd,
      probe: async () => true,
      run: async (binary, args) => {
        seenBinary = binary;
        seenArgs = args;
        return { stdout: "ok", stderr: "", code: 0 };
      }
    });
    expect(result).toMatchObject({ status: "succeeded", costUsd: null });
    expect(seenBinary).toBe("kiro-cli");
    expect(seenArgs).toEqual([
      "chat",
      "--v3",
      "--no-interactive",
      "--trust-all-tools",
      "--trust-workspace",
      "revise https://example/pull/1"
    ]);
  });

  it("marks kiro not installed when binary missing", async () => {
    const agents = await listAiReviewAgents(async (binary) => binary !== "kiro-cli");
    const kiro = agents.find((agent) => agent.id === "kiro");
    expect(kiro).toEqual({
      id: "kiro",
      label: "Kiro",
      binary: "kiro-cli",
      installed: false
    });
    expect(await resolveAdapterBinary(getAgentAdapter("kiro")!, async () => false)).toBeNull();
  });

  it("fails run with agent_not_found when kiro-cli missing", async () => {
    const result = await runReviewAgent({
      agentId: "kiro",
      prompt: "p",
      cwd,
      probe: async () => false
    });
    expect(result).toMatchObject({ status: "failed", reason: "agent_not_found" });
  });
});
