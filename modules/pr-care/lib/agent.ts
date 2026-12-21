import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { getAgentAdapter, resolveAdapterBinary, type BinaryProbe } from "@/modules/pr-ai-review/lib/agent-registry";
import { defaultCommandRunner, type CommandRunner } from "@/modules/pr-ai-review/lib/command-runner";
import {
  CARE_AGENT_ACTIVITY_INTERVAL_MS,
  createCareAgentActivityTracker
} from "@/modules/pr-care/lib/agent-activity";
import { buildCareAgentPrompt, type CareAgentPaths } from "@/modules/pr-care/lib/agent-prompt";
import {
  CARE_AGENT_TIMEOUT_MS,
  CARE_DECISION_HISTORY_MAX,
  CARE_DECISION_STEPS_MAX,
  careBaseUrl,
  type CareDecisionHistoryEntry,
  type CareRunbook,
  type CareRunbookEnv,
  type CarePr,
  type CareRelatedWork,
  type CareResult
} from "@/modules/pr-care/lib/domain";

const CLAUDE_TOOLS = [
  "mcp__claude_ai_Atlassian_MCP__getJiraIssue",
  "mcp__claude_ai_Atlassian_MCP__executeRead",
  "mcp__claude_ai_Atlassian_MCP__searchJiraIssuesUsingJql"
];

/** Headless arguments per agent CLI, the same ones the old loop used. */
export function careAgentArgs(agentId: string, model: string, prompt: string): string[] | null {
  if (agentId === "claude") {
    return [
      "-p",
      prompt,
      "--model",
      model,
      "--permission-mode",
      "auto",
      "--allowedTools",
      ...CLAUDE_TOOLS,
      "--output-format",
      "stream-json",
      "--verbose"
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

const HISTORY_TONE = { neutro: "neutral", problema: "problem", ok: "ok" } as const;

function isHttp(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Optional item history: invalid entries are dropped one by one, never the whole item. */
const historySchema = z
  .array(z.unknown())
  .nullish()
  .catch(undefined)
  .transform((entries): CareDecisionHistoryEntry[] | undefined => {
    const list = (entries ?? []).flatMap((entry) => {
      const parsed = z
        .object({
          rotulo: z.string().trim().min(1),
          url: z.string().trim(),
          tom: z.enum(["neutro", "problema", "ok"]).optional().catch(undefined)
        })
        .safeParse(entry);
      return parsed.success && isHttp(parsed.data.url)
        ? [{ label: parsed.data.rotulo, url: parsed.data.url, tone: HISTORY_TONE[parsed.data.tom ?? "neutro"] }]
        : [];
    });
    return list.length > 0 ? list.slice(0, CARE_DECISION_HISTORY_MAX) : undefined;
  });

const stepsSchema = z
  .array(z.unknown())
  .nullish()
  .catch(undefined)
  .transform((steps) => {
    const list = (steps ?? [])
      .flatMap((step) => (typeof step === "string" && step.trim() ? [step.trim()] : []))
      .slice(0, CARE_DECISION_STEPS_MAX);
    return list.length > 0 ? list : undefined;
  });

const RUNBOOK_ENV: Record<string, CareRunbookEnv> = {
  local: "local",
  dev: "dev",
  stg: "stg",
  prd: "prd",
  github: "github",
  jira: "jira",
  outro: "other"
};

/** Runbook of a manual item: a bad or empty field is dropped; no goal means no runbook. */
const runbookSchema = z
  .object({
    objetivo: optionalText,
    ambiente: z.string().nullish().catch(undefined),
    passos: stepsSchema,
    saida_esperada: optionalText,
    retorno: optionalText
  })
  .nullish()
  .catch(undefined)
  .transform((raw): CareRunbook | undefined => {
    if (!raw?.objetivo) {
      return undefined;
    }
    return {
      goal: raw.objetivo,
      env: RUNBOOK_ENV[(raw.ambiente ?? "").trim().toLowerCase()] ?? "other",
      steps: raw.passos ?? [],
      expected: raw.saida_esperada ?? "",
      feedbackAsk: raw.retorno ?? ""
    };
  });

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
          tipo: z.enum(["decisao", "manual", "espera"]).optional().catch(undefined),
          titulo: optionalText.catch(undefined),
          bloqueante: z.boolean().nullish().catch(undefined),
          pedido_por: optionalText.catch(undefined),
          historico: historySchema,
          passos: stepsSchema,
          resposta: optionalText.catch(undefined),
          roteiro: runbookSchema,
          rascunho: z
            .object({
              texto: z.string().trim().min(1),
              situacao: z.enum(["pronto", "falta"]).catch("falta")
            })
            .nullish()
            .catch(undefined)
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
      wait: item.tipo === "espera" || undefined,
      title: item.titulo,
      blocking: item.bloqueante ?? undefined,
      requestedBy: item.pedido_por,
      history: item.historico,
      steps: item.passos,
      reply: item.resposta,
      runbook: item.tipo === "manual" ? item.roteiro : undefined,
      draft: item.rascunho
        ? {
            text: item.rascunho.texto,
            status: (item.rascunho.situacao === "pronto" ? "ready" : "missing") as "ready" | "missing"
          }
        : undefined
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

export type CareAgentDeps = {
  run?: CommandRunner;
  probe?: BinaryProbe;
  timeoutMs?: number;
  activityIntervalMs?: number;
};

/** Runs one headless agent on one PR and reads the result file it must leave. Never throws. */
export async function runCareAgent(
  input: {
    pr: CarePr;
    agentId: string;
    model: string;
    card: string | null;
    related?: CareRelatedWork;
    onActivity?: (phrase: string) => void;
  },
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

  const tracker = input.onActivity
    ? createCareAgentActivityTracker(input.onActivity, deps.activityIntervalMs ?? CARE_AGENT_ACTIVITY_INTERVAL_MS)
    : null;

  try {
    await fs.mkdir(path.dirname(paths.resultFile), { recursive: true });
    await fs.rm(paths.resultFile, { force: true });
    const output = await (deps.run ?? defaultCommandRunner)(binary, args, {
      cwd: paths.reposRoot,
      timeoutMs: deps.timeoutMs ?? CARE_AGENT_TIMEOUT_MS,
      ...(tracker ? { onChunk: (chunk) => tracker.push(chunk) } : {})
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
  } finally {
    tracker?.stop();
  }
}
