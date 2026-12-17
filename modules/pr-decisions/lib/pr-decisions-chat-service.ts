import { getCareConfig } from "@/modules/pr-care/lib/repository";
import {
  runDecisionChatAgent,
  type DecisionChatAgentDeps,
  type DecisionChatAgentOutcome
} from "@/modules/pr-decisions/lib/pr-decisions-chat-agent";
import {
  loadDecisionChatContext,
  type DecisionChatContextDeps
} from "@/modules/pr-decisions/lib/pr-decisions-chat-context";
import { buildDecisionChatPrompt } from "@/modules/pr-decisions/lib/pr-decisions-chat-prompt";
import type {
  PrDecisionsChatAgentResult,
  PrDecisionsChatBody
} from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";
import { GhCommandError, GhUnauthenticatedError } from "@/modules/prs/lib/gh-client";

export type PrDecisionsChatErrorCode =
  | "agent_unsupported"
  | "agent_missing"
  | "agent_failed"
  | "gh_failed"
  | "unauthenticated";

export class PrDecisionsChatError extends Error {
  constructor(
    message: string,
    readonly code: PrDecisionsChatErrorCode
  ) {
    super(message);
    this.name = "PrDecisionsChatError";
  }
}

export type PrDecisionsChatServiceDeps = {
  getConfig?: typeof getCareConfig;
  loadContext?: typeof loadDecisionChatContext;
  runAgent?: (
    input: { agentId: string; model: string; prompt: string; resultKey: string },
    deps?: DecisionChatAgentDeps
  ) => Promise<DecisionChatAgentOutcome>;
  contextDeps?: DecisionChatContextDeps;
  agentDeps?: DecisionChatAgentDeps;
};

/** One chat turn: care agent/model + PR context → reply and optional suggestion. */
export async function runPrDecisionsChat(
  body: PrDecisionsChatBody,
  deps: PrDecisionsChatServiceDeps = {}
): Promise<PrDecisionsChatAgentResult> {
  const config = await (deps.getConfig ?? getCareConfig)();
  const agentId = config.agentId;
  const model = config.model;

  let context;
  try {
    context = await (deps.loadContext ?? loadDecisionChatContext)(
      { repo: body.repo, pr: body.pr, link: body.item.link },
      deps.contextDeps
    );
  } catch (error) {
    if (error instanceof GhUnauthenticatedError) {
      throw new PrDecisionsChatError(error.message, "unauthenticated");
    }
    const detail = error instanceof GhCommandError ? error.message : error instanceof Error ? error.message : String(error);
    throw new PrDecisionsChatError(detail.slice(0, 300) || "Falha ao montar o contexto do PR", "gh_failed");
  }

  const prompt = buildDecisionChatPrompt({
    repo: body.repo,
    pr: body.pr,
    item: body.item,
    messages: body.messages,
    context
  });

  const outcome = await (deps.runAgent ?? runDecisionChatAgent)(
    {
      agentId,
      model,
      prompt,
      resultKey: `${body.repo}-${body.pr}-${body.decisionId}`
    },
    deps.agentDeps
  );

  if (!outcome.ok) {
    throw new PrDecisionsChatError(outcome.error, outcome.code);
  }
  return outcome.result;
}
