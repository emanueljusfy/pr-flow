import type { PrDecisionsChatBody } from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

export type DecisionChatPrContext = {
  title: string;
  body: string;
  comments: string;
  diff: string;
};

/** Builds the system+history prompt for one decision-chat turn (pt-BR for the product agent). */
export function buildDecisionChatPrompt(input: {
  repo: string;
  pr: number;
  item: PrDecisionsChatBody["item"];
  messages: PrDecisionsChatBody["messages"];
  context: DecisionChatPrContext;
}): string {
  const { item, context } = input;
  const kind = item.manual ? "manual (Já fiz / Recusar)" : "decisão (Aceitar / Recusar / Outra)";
  const history = input.messages
    .map((message) => `${message.role === "user" ? "Usuário" : "Assistente"}: ${message.content}`)
    .join("\n\n");

  return `Você ajuda o dono do PR a decidir um item aberto do cuidar-prs.
Fale em português do Brasil, direto. Não poste no GitHub. Não rode comandos de escrita no repositório.
Se fizer sentido recomendar Aceitar, Recusar ou Já fiz, inclua suggestion.action no JSON do resultado.
Só sugira "done" em item manual; só sugira "accept" em item de decisão (não manual).

PR: jusfy/${input.repo}#${input.pr}
Título: ${context.title || "(sem título)"}
Body:
${context.body || "(vazio)"}

Item ${item.id} (${kind})
o_que: ${item.what ?? "(sem texto)"}
proposta: ${item.proposal ?? "(sem proposta)"}
fazer: ${item.task ?? "(sem tarefa)"}
link: ${item.link ?? "(sem link)"}

Thread / comentários:
${context.comments || "(nenhum)"}

Diff (truncado):
${context.diff || "(vazio)"}

Histórico da conversa:
${history}
`;
}
