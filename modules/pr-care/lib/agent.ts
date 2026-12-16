import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { getAgentAdapter, resolveAdapterBinary, type BinaryProbe } from "@/modules/pr-ai-review/lib/agent-registry";
import { defaultCommandRunner, type CommandRunner } from "@/modules/pr-ai-review/lib/command-runner";
import { buildCareAgentPrompt, type CareAgentPaths } from "@/modules/pr-care/lib/agent-prompt";
import { CARE_AGENT_TIMEOUT_MS, careBaseUrl, type CarePr, type CareRelatedWork, type CareResult } from "@/modules/pr-care/lib/domain";

const CLAUDE_TOOLS = [
  "mcp__claude_ai_Atlassian_MCP__getJiraIssue",
  "mcp__claude_ai_Atlassian_MCP__executeRead",
  "mcp__claude_ai_Atlassian_MCP__searchJiraIssuesUsingJql"
];

/** Headless arguments per agent CLI, the same ones the old loop used. */
export function careAgentArgs(agentId: string, model: string, prompt: string): string[] | null {
  if (agentId === "claude") {
    return [
      "-p", prompt, "--model", model, "--permission-mode", "auto", "--allowedTools", ...CLAUDE_TOOLS, "--output-format", "json"
    ];
  }
  if (agentId === "kiro") {
    return ["chat", "--model", model.replace(/(\d)-(\d)$/, "$1.$2"), "--no-interactive", "--trust-all-tools", prompt];
  }
  return null;
}

const CONFLICT = { nao_havia: "none", resolvido: "resolved", abortado: "aborted" } as const;
const CI = { ok: "ok", corrigido: "fixed", rerun: "rerun", base: "base", precisa_de_voce: "needs_you" } as const;

const optionalText = z
  .string()
  .nullish()
  .transform((value) => value?.trim() || undefined);

/** The result file the agent writes, in the field names the prompt asks for. */
export const careAgentResultSchema = z
  .object({
    conflito: z.enum(["nao_havia", "resolvido", "abortado"]).optional().catch(undefined),
    ci: z.enum(["ok", "corrigido", "rerun", "base", "precisa_de_voce"]).optional().catch(undefined),
    threads: z.record(z.string(), z.string()).nullish(),
    commits: z
      .array(z.object({ url: z.string(), descricao: z.string().default("") }))
      .nullish()
      .catch([]),
    empurrou: z.boolean().nullish(),
    precisa_de_voce: z
      .array(
        z.object({
          id: z
            .string()
            .trim()
            .toUpperCase()
            .regex(/^D\d+$/)
            .optional()
            .catch(undefined),
          o_que: z.string().min(1),
          link: optionalText,
          proposta: optionalText,
          fazer: optionalText,
          tipo: z.enum(["decisao", "manual", "espera"]).optional().catch(undefined)
        })
      )
      .optional(),
    esperando: z.string().nullish(),
    resumo: z.string().nullish()
  })
  .transform((raw) => ({
    conflict: raw.conflito ? CONFLICT[raw.conflito] : undefined,
    ci: raw.ci ? CI[raw.ci] : undefined,
    threads: raw.threads ?? {},
    commits: (raw.commits ?? []).filter((commit) => commit.url).map((commit) => ({ url: commit.url, description: commit.descricao })),
    pushed: raw.empurrou === true,
    needsYou: raw.precisa_de_voce?.map((item) => ({
      id: item.id,
      what: item.o_que,
      link: item.link,
      proposal: item.proposta,
      task: item.fazer,
      manual: item.tipo === "manual" || undefined,
      wait: item.tipo === "espera" || undefined
    })),
    waiting: raw.esperando?.trim() ?? "",
    summary: raw.resumo?.trim() ?? ""
  }));

export function careWorkDir(): string {
  return process.env.PR_CARE_WORK_DIR?.trim() || path.join(os.tmpdir(), "cuidar-prs");
}

export function careReposRoot(): string {
  return process.env.PR_CARE_REPOS_ROOT?.trim() || process.env.JUSFY_ROOT?.trim() || path.join(os.homedir(), "jusfy");
}

export type CareAgentOutcome = { ok: true; result: CareResult } | { ok: false; error: string };

export type CareAgentDeps = { run?: CommandRunner; probe?: BinaryProbe; timeoutMs?: number };

/** Runs one headless agent on one PR and reads the result file it must leave. Never throws. */
export async function runCareAgent(
  input: { pr: CarePr; agentId: string; model: string; card: string | null; related?: CareRelatedWork },
  deps: CareAgentDeps = {}
): Promise<CareAgentOutcome> {
  const { pr } = input;
  const adapter = getAgentAdapter(input.agentId);
  const binary = adapter ? await resolveAdapterBinary(adapter, deps.probe) : null;
  if (!adapter || !binary) {
    return { ok: false, error: `agente ${input.agentId} não encontrado no PATH` };
  }

  const workDir = careWorkDir();
  const paths: CareAgentPaths = {
    reposRoot: careReposRoot(),
    workDir,
    baseUrl: careBaseUrl(),
    resultFile: path.join(workDir, "resultados", `${pr.repo}-${pr.number}.json`)
  };
  const args = careAgentArgs(input.agentId, input.model, buildCareAgentPrompt({ pr, paths, card: input.card, related: input.related }));
  if (!args) {
    return { ok: false, error: `agente ${input.agentId} não é suportado pela rotina` };
  }

  try {
    await fs.mkdir(path.dirname(paths.resultFile), { recursive: true });
    await fs.rm(paths.resultFile, { force: true });
    const output = await (deps.run ?? defaultCommandRunner)(binary, args, {
      cwd: paths.reposRoot,
      timeoutMs: deps.timeoutMs ?? CARE_AGENT_TIMEOUT_MS
    });

    let raw: string;
    try {
      raw = await fs.readFile(paths.resultFile, "utf8");
    } catch {
      const why = output.code === 124 ? "passou do tempo" : output.code === 0 ? "terminou" : `saiu com código ${output.code}`;
      return { ok: false, error: `agente ${why} sem gravar o resultado` };
    }
    const parsed = careAgentResultSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return { ok: false, error: `resultado em formato inesperado (${parsed.error.issues[0]?.path.join(".")})` };
    }
    return { ok: true, result: { key: pr.key, ...parsed.data } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message.slice(0, 300) : String(error) };
  }
}
