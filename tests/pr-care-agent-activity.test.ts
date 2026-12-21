import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CARE_AGENT_ACTIVITY_INTERVAL_MS,
  createCareAgentActivityTracker,
  stripAnsi,
  summarizeCareAgentOutput
} from "@/modules/pr-care/lib/agent-activity";
import { careAgentArgs } from "@/modules/pr-care/lib/agent";

afterEach(() => {
  vi.useRealTimers();
});

describe("pr-care agent activity", () => {
  it("strips ANSI escape sequences", () => {
    expect(stripAnsi("\u001b[32mRodando\u001b[0m git status")).toBe("Rodando git status");
  });

  it("summarizes known CLI and tool patterns into short pt-BR phrases", () => {
    expect(summarizeCareAgentOutput("$ git rebase origin/main\n")).toBe("Resolvendo conflito / rebase");
    expect(summarizeCareAgentOutput("$ git commit -m 'fix: foo'\n")).toBe("Fazendo commit");
    expect(summarizeCareAgentOutput("$ git push origin feat/x\n")).toBe("Subindo alterações no PR");
    expect(summarizeCareAgentOutput("Running tool: execute_bash\nnpm test -- tests/foo.test.ts")).toBe(
      "Rodando testes"
    );
    expect(summarizeCareAgentOutput("gh pr view 685 --json reviewDecision")).toBe(
      "Consultando PR e CI no GitHub"
    );
    expect(summarizeCareAgentOutput("gh pr comment 685 --body 'ok'")).toBe(
      "Atualizando PR no GitHub"
    );
  });

  it("parses kiro-cli stderr lines and ignores sandbox/status noise", () => {
    expect(
      summarizeCareAgentOutput(
        "[sandbox] Sandbox is off; network policy is not enforced by the local sandbox.\n"
      )
    ).toBeNull();
    expect(
      summarizeCareAgentOutput(
        "[sandbox] Sandbox is off; network policy is not enforced by the local sandbox.\n" +
          "[tool] Edit src/modules/lawsuit/sync.ts\n" +
          "[tool] status: InProgress\n"
      )
    ).toBe("Ajustando sync.ts");
    expect(
      summarizeCareAgentOutput(
        "[tool] Run git commit -m 'fix: adjust sync'\n[tool] status: Completed\n"
      )
    ).toBe("Fazendo commit");
    expect(
      summarizeCareAgentOutput("[tool] Run echo hello-world\n[tool] status: InProgress\n")
    ).toBe("Executando comando");
  });

  it("parses claude stream-json JSONL lines without leaking raw JSON", () => {
    const sysLine = JSON.stringify({ type: "system", subtype: "init" });
    expect(summarizeCareAgentOutput(`${sysLine}\n`)).toBeNull();

    const editEvent = JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            name: "Edit",
            input: { file_path: "modules/pr-care/lib/agent.ts" }
          }
        ]
      }
    });
    expect(summarizeCareAgentOutput(`${sysLine}\n${editEvent}\n`)).toBe("Ajustando agent.ts");

    const bashEvent = JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            name: "Bash",
            input: { command: "git push origin HEAD" }
          }
        ]
      }
    });
    expect(summarizeCareAgentOutput(`${editEvent}\n${bashEvent}\n`)).toBe(
      "Subindo alterações no PR"
    );
  });

  it("uses stream-json for claude headless args so stdout streams live", () => {
    const args = careAgentArgs("claude", "claude-sonnet-4-5", "prompt");
    expect(args).toContain("stream-json");
    expect(args).toContain("--verbose");
  });

  it("falls back to the latest clean line truncated when no pattern matches", () => {
    const longLine = "Analisando o motivo da falha no endpoint de sincronizacao de processos do tribunal";
    const summary = summarizeCareAgentOutput(`\n---\n${longLine}\n`);
    expect(summary).toBeTruthy();
    expect(summary!.length).toBeLessThanOrEqual(72);
    expect(summary!.endsWith("…")).toBe(true);
  });

  it("returns null for empty or noise-only output", () => {
    expect(summarizeCareAgentOutput("   \n---\n{}\n")).toBeNull();
  });

  it("emits the first detected activity immediately and throttles subsequent updates", () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    const tracker = createCareAgentActivityTracker((phrase) => seen.push(phrase));

    expect(CARE_AGENT_ACTIVITY_INTERVAL_MS).toBe(3_000);

    // Noise alone does not emit
    tracker.push("[sandbox] Sandbox is off; network policy is not enforced.\n");
    expect(seen).toEqual([]);

    // First real signal emits immediately (no waiting for the interval)
    tracker.push("[tool] Read src/app.ts\n");
    expect(seen).toEqual(["Lendo app.ts"]);

    // Same activity on next tick does not re-emit
    vi.advanceTimersByTime(CARE_AGENT_ACTIVITY_INTERVAL_MS);
    expect(seen).toEqual(["Lendo app.ts"]);

    // Subsequent activity emits on the next interval tick
    tracker.push("[tool] Run pytest tests/test_bot.py\n");
    expect(seen).toEqual(["Lendo app.ts"]);
    vi.advanceTimersByTime(CARE_AGENT_ACTIVITY_INTERVAL_MS);
    expect(seen).toEqual(["Lendo app.ts", "Rodando testes"]);

    tracker.stop();
  });
});
