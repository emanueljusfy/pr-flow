import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getAgentAdapter, resolveAdapterBinary, type BinaryProbe } from "@/modules/pr-ai-review/lib/agent-registry";
import { defaultCommandRunner, type CommandRunner } from "@/modules/pr-ai-review/lib/command-runner";
import {
  prDecisionsChatAgentResultSchema,
  type PrDecisionsChatAgentResult
} from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

/** Interactive chat should not wait as long as a full care round. */
export const PR_DECISIONS_CHAT_TIMEOUT_MS = 3 * 60_000;

/**
 * Headless CLI args for a one-shot decision chat turn.
 * Same binaries/models as care (`claude`, `kiro`); no PR worktree write tools.
 */
export function decisionChatAgentArgs(agentId: string, model: string, prompt: string): string[] | null {
  if (agentId === "claude") {
    return ["-p", prompt, "--model", model, "--permission-mode", "dontAsk", "--output-format", "json"];
  }
  if (agentId === "kiro") {
    return [
      "chat",
      "--model",
      model.replace(/(\d)-(\d)$/, "$1.$2"),
      "--no-interactive",
      prompt
    ];
  }
  return null;
}

export type DecisionChatAgentOutcome =
  | { ok: true; result: PrDecisionsChatAgentResult }
  | { ok: false; error: string; code: "agent_unsupported" | "agent_missing" | "agent_failed" };

export type DecisionChatAgentDeps = {
  run?: CommandRunner;
  probe?: BinaryProbe;
  timeoutMs?: number;
  resultDir?: string;
};

/** Runs one headless chat turn; never throws. */
export async function runDecisionChatAgent(
  input: { agentId: string; model: string; prompt: string; resultKey: string },
  deps: DecisionChatAgentDeps = {}
): Promise<DecisionChatAgentOutcome> {
  const args = decisionChatAgentArgs(input.agentId, input.model, input.prompt);
  if (!args) {
    return { ok: false, error: `agente ${input.agentId} não é suportado pelo chat`, code: "agent_unsupported" };
  }

  const adapter = getAgentAdapter(input.agentId);
  const binary = adapter ? await resolveAdapterBinary(adapter, deps.probe) : null;
  if (!adapter || !binary) {
    return { ok: false, error: `agente ${input.agentId} não encontrado no PATH`, code: "agent_missing" };
  }

  const resultDir = deps.resultDir ?? path.join(os.tmpdir(), "pr-decisions-chat");
  const resultFile = path.join(resultDir, `${input.resultKey}.json`);

  try {
    await fs.mkdir(resultDir, { recursive: true });
    await fs.rm(resultFile, { force: true });

    const promptWithResult = `${input.prompt}

---
Grave o resultado neste arquivo (JSON UTF-8, sem markdown em volta):
${resultFile}

Formato obrigatório:
{"reply":"texto da resposta ao usuário","suggestion":{"action":"accept"|"reject"|"done"}}
Omita "suggestion" se não houver recomendação clara de Aceitar, Recusar ou Já fiz.
`;

    const finalArgs = decisionChatAgentArgs(input.agentId, input.model, promptWithResult);
    if (!finalArgs) {
      return { ok: false, error: `agente ${input.agentId} não é suportado pelo chat`, code: "agent_unsupported" };
    }

    const output = await (deps.run ?? defaultCommandRunner)(binary, finalArgs, {
      timeoutMs: deps.timeoutMs ?? PR_DECISIONS_CHAT_TIMEOUT_MS
    });

    let raw: string;
    try {
      raw = await fs.readFile(resultFile, { encoding: "utf8" });
    } catch {
      const why =
        output.code === 124 ? "passou do tempo" : output.code === 0 ? "terminou" : `saiu com código ${output.code}`;
      return { ok: false, error: `agente ${why} sem gravar o resultado`, code: "agent_failed" };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return { ok: false, error: "resultado do chat em JSON inválido", code: "agent_failed" };
    }

    const parsed = prDecisionsChatAgentResultSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return { ok: false, error: "resultado do chat em formato inesperado", code: "agent_failed" };
    }
    return { ok: true, result: parsed.data };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : String(error);
    if (message.startsWith("command_not_found:")) {
      return { ok: false, error: `agente ${input.agentId} não encontrado no PATH`, code: "agent_missing" };
    }
    return { ok: false, error: message, code: "agent_failed" };
  }
}
