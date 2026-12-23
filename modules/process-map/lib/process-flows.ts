export type ProcessActorKind =
  | "person"
  | "trigger"
  | "app"
  | "store"
  | "github"
  | "agent"
  | "slack"
  | "jira"
  | "llm";

export type ProcessActor = {
  id: string;
  label: string;
  kind: ProcessActorKind;
};

export type ProcessStep =
  | { kind: "message"; from: string; to: string; label: string; reply?: boolean }
  | { kind: "note"; label: string };

export type ProcessFlow = {
  id: string;
  title: string;
  summary: string;
  triggers: readonly string[];
  href?: string;
  actors: readonly ProcessActor[];
  steps: readonly ProcessStep[];
};

const you: ProcessActor = { id: "you", label: "Você", kind: "person" };
const cron: ProcessActor = { id: "cron", label: "Cron", kind: "trigger" };
const app: ProcessActor = { id: "app", label: "PR Flow", kind: "app" };
const sqlite: ProcessActor = { id: "sqlite", label: "SQLite", kind: "store" };
const github: ProcessActor = { id: "github", label: "GitHub", kind: "github" };
const agent: ProcessActor = { id: "agent", label: "Agente", kind: "agent" };
const slack: ProcessActor = { id: "slack", label: "Slack", kind: "slack" };
const jira: ProcessActor = { id: "jira", label: "Jira", kind: "jira" };
const gemini: ProcessActor = { id: "gemini", label: "Gemini", kind: "llm" };

function msg(from: ProcessActor, to: ProcessActor, label: string, reply = false): ProcessStep {
  return { kind: "message", from: from.id, to: to.id, label, ...(reply ? { reply } : {}) };
}

function note(label: string): ProcessStep {
  return { kind: "note", label };
}

export const PROCESS_FLOWS: readonly ProcessFlow[] = [
  {
    id: "ai-review",
    title: "Revisor IA",
    summary: "Revisa a fila filtrada de PRs com um agente local e reage no anúncio do canal.",
    triggers: ["cron:pr-ai-review a cada 1 min (ciclo no intervalo)", "Rodar agora", "Revisar com IA no card"],
    href: "/prs/reviews",
    actors: [cron, app, sqlite, github, agent, slack],
    steps: [
      msg(cron, app, "Tick a cada minuto"),
      msg(app, sqlite, "Lê config (ligado? próximo ciclo venceu?) e confere que nenhum run tá rodando"),
      note("Desligado, fora do horário ou já rodando: para aqui"),
      msg(app, sqlite, "Lê a fila de revisão do cache e os heads já tentados"),
      msg(app, app, "Filtra candidatos: autores por repo e SHA ainda não revisado"),
      note("Para cada PR, em sequência"),
      msg(app, sqlite, "Grava o run como running"),
      msg(app, github, "Estado de merge; se BEHIND, faz Update branch"),
      msg(app, github, "Lista os arquivos alterados"),
      note("Só docs: o app aprova direto, sem agente"),
      msg(app, agent, "Roda o agente (kiro, claude ou cursor) com o prompt da PR"),
      msg(agent, github, "Posta a review: APPROVE, COMMENT ou REQUEST_CHANGES"),
      msg(app, github, "Lê as reviews e pega o veredito do seu login"),
      msg(github, app, "Veredito + link da review", true),
      msg(app, slack, "Reage ✅ ou 💬 no anúncio da PR no canal"),
      msg(app, sqlite, "Nota no journal do dia e fecha o run (veredito, custo)"),
      msg(app, sqlite, "Agenda o próximo ciclo: fim + intervalo")
    ]
  },
  {
    id: "pr-care",
    title: "Cuidar dos PRs (rodada)",
    summary:
      "Cuida das suas PRs abertas até ficarem prontas pra merge: conflito, CI, comentários, raias do Jira, higiene e DM.",
    triggers: ["cron:pr-care a cada 1 min (rodada no intervalo, contado do fim da anterior)", "Rodar agora"],
    href: "/prs/cuidar",
    actors: [cron, app, github, jira, agent, slack],
    steps: [
      msg(cron, app, "Tick; venceu o intervalo, abre a rodada"),
      msg(app, github, "Coleta suas PRs abertas nos repos com Cuidar ligado"),
      msg(github, app, "Conflito, CI, threads, reviews e comandos de decisão", true),
      msg(app, app, "Calcula pendências por PR e as que saíram do conjunto (mergeadas ou fechadas)"),
      msg(app, jira, "Classifica FT novo: épico da virada GDC ou outro"),
      msg(app, jira, "Confere raias: avança o card (Executando → Revisar; órfão mergeado → Finalizado)"),
      note("PRs com pendência: até 5 agentes em paralelo, PRs empilhadas em cadeia"),
      msg(app, agent, "Roda o agente na PR com o card do Jira e o trabalho relacionado"),
      msg(agent, github, "Resolve conflito, conserta CI, aplica o mecânico e responde o factual"),
      msg(agent, app, "JSON de resultado: resumo e o que precisa de você (decisão, ação, espera)", true),
      msg(app, github, "Higiene: assignee e revisor"),
      msg(app, slack, "Canal de merges: responde Mergeada em DD-MM-AAAA e reage 🚀"),
      msg(app, slack, "DM pro dono com a tabela e os botões Decidir / Fazer (só se mudou algo)"),
      msg(app, app, "Salva o estado e publica o fluxo ao vivo em /prs/cuidar")
    ]
  },
  {
    id: "pr-decisions",
    title: "Decidir no PR",
    summary: "Você decide os itens que a rotina levou pra você e o agente aplica só aquela PR na hora.",
    triggers: ["Botão Decidir na DM ou no card do fluxo"],
    href: "/prs/cuidar",
    actors: [you, app, github, agent],
    steps: [
      msg(you, app, "Abre /prs/decisoes pelo botão Decidir"),
      msg(app, app, "Carrega as decisões abertas do estado do Cuidar e trava o que já foi comentado ou fechado"),
      msg(you, app, "Marca aceito, recuso ou texto (pode conversar com o chat IA do item)"),
      msg(app, github, "Posta o comentário de decisões no PR (aceito D1, recuso D2…)"),
      note("Item já decidido ou PR fechada: responde 409 e não posta"),
      msg(app, app, "Reivindica os D<n> aceitos e trava a PR (mutex por PR)"),
      msg(app, github, "Coleta só essa PR"),
      msg(app, agent, "Roda o agente só com as decisões do comentário"),
      msg(agent, github, "Aplica a correção (commit e push) e responde a thread"),
      msg(agent, app, "Resultado: as decisões saem de “precisa de você”", true),
      msg(app, app, "Atualiza o card ao vivo e registra a rodada “decisão”")
    ]
  },
  {
    id: "pr-care-cards",
    title: "Card do Jira por decisão",
    summary: "Quando uma decisão aceita pede trabalho fora da PR, o agente abre um card no Jira (um por decisão).",
    triggers: ["Agente do Cuidar, durante a rodada ou o apply"],
    href: "/prs/cuidar",
    actors: [agent, app, jira, slack],
    steps: [
      msg(agent, app, "POST /api/prs/care/cards com PR, decisão e resumo"),
      note("Já tem card pra essa decisão: devolve o mesmo"),
      msg(app, jira, "Cria o card"),
      msg(jira, app, "Chave do card", true),
      msg(app, app, "Grava em pr_care_cards"),
      msg(app, slack, "DM avisando o dono do card novo"),
      msg(app, app, "A próxima rodada cita o card na DM")
    ]
  },
  {
    id: "prs-sync",
    title: "Sincronizar PRs",
    summary: "Mantém o cache local das PRs; as telas de PR e o Revisor IA leem só desse cache.",
    triggers: ["cron:prs-sync a cada 10 min", "Ao subir o app", "Forçar em Configurações → Crons"],
    href: "/prs",
    actors: [cron, app, sqlite, github],
    steps: [
      msg(cron, app, "Dispara a sincronização"),
      msg(app, sqlite, "Lê os repositórios monitorados"),
      msg(app, github, "GraphQL das PRs abertas (suas e para revisar)"),
      msg(github, app, "PRs, reviews, checks e revisores", true),
      msg(app, app, "Monta a timeline comparando com o cache anterior"),
      msg(app, sqlite, "Salva o cache de PRs, a timeline e a meta da sync"),
      note("Se os dados mudaram, avisa as telas de PR abertas por SSE e elas buscam de novo")
    ]
  },
  {
    id: "review-reminders",
    title: "Lembretes de revisão",
    summary: "Cobra os revisores pendentes de uma PR já anunciada, repetindo no intervalo escolhido.",
    triggers: ["cron:pr-review-reminders a cada 5 min", "Agendado ao mandar um lembrete com repetição"],
    href: "/prs",
    actors: [you, cron, app, sqlite, slack],
    steps: [
      msg(you, app, "Manda um lembrete de revisão com repetição"),
      msg(app, sqlite, "Grava o agendamento"),
      msg(cron, app, "Tick a cada 5 min"),
      msg(app, sqlite, "Lê os lembretes vencidos e o cache de PRs"),
      note("PR sumiu ou sem revisor pendente: desativa o lembrete"),
      msg(app, slack, "Posta o lembrete na thread marcando os revisores pendentes"),
      msg(app, sqlite, "Marca como enviado e calcula o próximo")
    ]
  },
  {
    id: "jira-sync",
    title: "Sincronizar Jira",
    summary: "Mantém o cache dos seus tickets e dos cards citados nas PRs.",
    triggers: ["cron:jira-sync a cada 10 min", "Ao subir o app"],
    href: "/jira",
    actors: [cron, app, jira, sqlite],
    steps: [
      msg(cron, app, "Dispara a sincronização"),
      msg(app, jira, "Busca as sprints"),
      msg(app, jira, "Tickets atribuídos a você por filtro de sprint"),
      msg(app, sqlite, "Salva o cache e poda filtros antigos"),
      msg(app, jira, "Detalhe dos cards citados nas PRs do cache"),
      msg(app, sqlite, "Salva os detalhes")
    ]
  },
  {
    id: "dashboard-briefing",
    title: "Briefing do dashboard",
    summary: "Resumo do dia gerado por IA a partir do notebook day de hoje e do último dia útil.",
    triggers: ["cron:dashboard-briefing de hora em hora", "Ao subir o app"],
    href: "/dashboard",
    actors: [cron, app, sqlite, gemini],
    steps: [
      msg(cron, app, "Dispara na virada da hora"),
      msg(app, sqlite, "Monta o notebook day de hoje e do último dia útil"),
      note("Sem insumo no dia: pula"),
      msg(app, gemini, "Gera o briefing com o prompt do dia"),
      msg(gemini, app, "Texto do briefing", true),
      msg(app, sqlite, "Salva o briefing do dia")
    ]
  }
];

export type MessageSpan = {
  /** Left edge as a fraction of the diagram width. */
  left: number;
  /** Width as a fraction of the diagram width; 0 for a self message. */
  width: number;
  direction: "right" | "left" | "self";
};

export function messageSpan(fromIndex: number, toIndex: number, actorCount: number): MessageSpan {
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);
  return {
    left: (lo + 0.5) / actorCount,
    width: (hi - lo) / actorCount,
    direction: fromIndex === toIndex ? "self" : toIndex > fromIndex ? "right" : "left"
  };
}
