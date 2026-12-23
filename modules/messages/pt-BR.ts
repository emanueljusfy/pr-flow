/** User-facing copy in pt-BR. Code identifiers stay English; import from here at UI/API edges. */

export const ptBR = {
  helpHint: {
    ariaLabel: "Mais informações"
  },
  loadingStates: {
    page: "Carregando página…",
    dashboard: "Carregando dashboard…",
    prMonitor: "Carregando monitor de PRs…",
    reviewQueue: "Carregando fila de revisão…",
    prCare: "Carregando rotina de cuidar dos PRs…",
    prDecisions: "Carregando itens do PR…",
    jira: "Carregando tickets do Jira…",
    journal: "Carregando journal…",
    settings: "Carregando configurações…"
  },
  markdown: {
    loading: "Carregando conteúdo…"
  },
  calendar: {
    loading: "Carregando calendário…"
  },
  prDecisions: {
    title: "Itens do PR",
    description:
      "Escolha o que fazer em cada item. Em decisão e ação o comentário sai no PR; em espera só dá pra acompanhar o que falta.",
    prLink: (label: string) => `Abrir ${label} no GitHub`,
    stateMissing: "Arquivo de estado do cuidar-prs não encontrado; mostrando só os IDs.",
    stateInvalid: "Arquivo de estado do cuidar-prs em formato inesperado; mostrando só os IDs.",
    itemMissing: "Sem texto deste item no estado do cuidar-prs.",
    decidedLabel: {
      accept: "Você já aceitou",
      reject: "Você já recusou",
      other: "Você já respondeu",
      done: "Você já marcou como feito"
    },
    decidedHint: "A rotina aplica na próxima rodada.",
    closed: "Item já fechado pela rotina; não tem mais o que responder.",
    nothingOpen: "Nenhum item deste link está em aberto.",
    commentsUnchecked:
      "Não deu para ler os comentários do PR; pode ter item já comentado que não aparece aqui.",
    proposal: "Proposta",
    commentSummary: "Resumo do comentário",
    concept: "Conceito",
    projectApplication: "Como se aplica ao projeto",
    thread: "Ver thread",
    actionsAriaLabel: (id: string) => `Item ${id}`,
    accept: "Aceitar",
    reject: "Recusar",
    other: "Outra",
    done: "Já fiz",
    none: "Sem resposta",
    manualHint: "Só você consegue fazer isso; a rotina não tem permissão.",
    manual: {
      runbookTitle: "Passo a passo",
      goal: "Objetivo",
      env: "Onde roda",
      steps: "Passos",
      expected: "Saída esperada",
      sendBack: "Devolver",
      noRunbook: "Sem passo a passo salvo: use o contexto acima e cole no retorno cada comando que rodar.",
      copyPrompt: "Copiar prompt",
      copiedPrompt: "Prompt copiado. Cole no agente que vai rodar isso.",
      copyPromptAriaLabel: (id: string) => `Copiar prompt do item ${id}`,
      feedbackLabel: "Retorno",
      feedbackPlaceholder: "Cole a saída, o print em texto ou a observação.",
      feedbackAria: (id: string) => `Retorno do item ${id}`,
      feedbackSend: "Enviar retorno",
      feedbackSentAt: (at: string) => `Último retorno em ${at}`,
      feedbackSent: "Retorno enviado; a rotina está analisando.",
      analyzing: "Analisando retorno…",
      draftLabel: "Resposta para o revisor",
      draftMissing: "Falta para fechar",
      draftAria: (id: string) => `Resposta do item ${id}`,
      postReply: "Postar no PR",
      postReplyAriaLabel: (id: string) => `Postar a resposta do item ${id} no PR`,
      replyPosted: "Resposta postada",
      replyLink: "Ver comentário",
      replyRequested: (logins: string) => `Review pedido de novo a ${logins}.`,
      replyRereviewFailed: "Não consegui pedir review de novo; faça à mão.",
      errors: {
        feedback: "Não consegui enviar o retorno.",
        reply: "Não consegui postar a resposta."
      }
    },
    waitHint: "Nada pra você fazer agora; a rotina tira isso quando a dependência cair.",
    acceptAll: "Aceitar tudo",
    markAllDone: "Marcar tudo como “Já fiz”",
    markAllMixed: "Aceitar e marcar tudo como feito",
    breadcrumb: "Cuidar dos PRs",
    openOnGithub: "Abrir no GitHub",
    pendingCount: (count: number) =>
      count === 0 ? "nada aguardando você" : count === 1 ? "1 item aguardando você" : `${count} itens aguardando você`,
    review: {
      approved: (by: string) => (by ? `Aprovado por ${by}` : "Aprovado"),
      changesRequested: (by: string) => (by ? `Mudanças pedidas por ${by}` : "Mudanças pedidas"),
      pendingReview: (by: string) => (by ? `Aguardando review de ${by}` : "Aguardando review"),
      noReviewers: "Sem revisor"
    },
    shaAriaLabel: (sha: string) => `Último commit visto pela rotina: ${sha}`,
    kind: {
      decision: "Decisão",
      manual: "Só você consegue fazer",
      wait: "Em espera"
    },
    blocking: "Bloqueante",
    notBlocking: "Não bloqueia",
    requestedBy: (login: string) => `Pedido por ${login}`,
    historyLabel: "Histórico",
    suggestedReply: "Resposta sugerida",
    copyReply: "Copiar",
    copiedReply: "Copiado",
    copyReplyAriaLabel: (id: string) => `Copiar a resposta sugerida de ${id}`,
    copyFailed: "Não deu para copiar; selecione o texto e copie à mão.",
    handoff: {
      title: "Precisa de acesso que a rotina não tem",
      hint: "Passe o prompt para uma IA autorizada e cole o resultado em “Outra”.",
      copy: "Copiar prompt para IA",
      copied: "Prompt copiado",
      copyAriaLabel: (id: string) => `Copiar o prompt de ${id} para outra IA`,
      prompt: {
        intro:
          "Você vai resolver uma pendência de um PR que a rotina do PR Flow não consegue resolver sozinha. Use só os acessos que você já tem autorização para usar.",
        pr: "PR",
        item: "Item",
        requestedBy: "Pedido por",
        comment: "Comentário",
        access: "O que falta conferir ou fazer com acesso",
        request: "O que o revisor pediu",
        context: "Contexto",
        application: "Como se aplica ao projeto",
        proposal: "Proposta da rotina",
        steps: "Passos",
        draft: "Rascunho de resposta ao revisor (confira antes de confiar)",
        rules: "Regras",
        ruleLines: [
          "Em produção, só leitura: não altere dado, fila, configuração, env ou flag, e não faça deploy.",
          "Se o passo exige escrever em produção, pare e diga o que precisaria ser feito e quem pode autorizar.",
          "Não comente no PR, não faça push, não mergeie e não mexa no Jira.",
          "Não exponha segredo nem dado de cliente no resultado.",
          "Se faltar acesso ou algo não der para confirmar, diga isso; não suponha."
        ],
        sendBack: "O que devolver",
        sendBackText: (max: number) =>
          `1. O que você conferiu, onde (ambiente e horário) e a evidência.\n2. Um texto de uma linha só, com até ${max} caracteres, dizendo o que responder ao revisor. Ele vai ser colado em “Outra” no PR Flow e sai publicado no PR.`
      }
    },
    choiceStatus: {
      pending: "Aguardando sua decisão",
      pendingManual: "Aguardando você",
      accept: "Vai no comentário como aceito",
      reject: "Vai no comentário como recusado",
      other: "Vai no comentário com a sua resposta",
      done: "Vai no comentário como feito",
      none: "Fica de fora do comentário"
    },
    progressTitle: "Progresso",
    progressCount: (decided: number, total: number) => `${decided} de ${total} decididos`,
    noneHint: "Itens marcados “Sem resposta” não entram no comentário.",
    otherPlaceholder: "Resposta em uma linha",
    otherAriaLabel: (id: string) => `Texto do item ${id}`,
    previewTitle: "Comentário que vai sair",
    previewEmpty: "Escolha uma resposta em pelo menos um item para montar o comentário.",
    otherTextMissing: (ids: string) => `Escreva o texto de ${ids}.`,
    submit: "Comentar no PR",
    submitting: "Comentando…",
    posted: "Comentário postado no PR.",
    commentLink: "Ver comentário",
    postedNoLink: "Comentário postado (o gh não devolveu o link).",
    invalidQuery: (message: string) => `Link inválido: ${message}`,
    validation: {
      repoInvalid: "Repositório inválido: use só letras, números, ponto, hífen e sublinhado.",
      prInvalid: "Número do PR inválido.",
      idInvalid: "ID inválido: use o formato D1, D2…",
      idsMissing: "Informe ao menos um ID (ids=D1,D2).",
      noDecisions: "Escolha ao menos um item.",
      duplicateId: (id: string) => `O item ${id} aparece mais de uma vez.`,
      textRequired: "O texto é obrigatório em \"Outra\".",
      textMultiline: "O texto precisa ficar numa linha só.",
      textTooLong: (max: number) => `O texto passa de ${max} caracteres.`
    },
    errors: {
      invalidBody: "Corpo da requisição inválido.",
      forbiddenOrigin: "Requisição recusada: só a página do PR Flow pode postar decisões.",
      noLogin: "O PR Flow ainda não sabe seu login do GitHub; abra /prs para sincronizar antes.",
      notOpen: (label: string, state: string) => `O PR ${label} não está aberto (estado ${state}).`,
      notAuthor: (label: string, author: string, login: string) =>
        `O PR ${label} é de ${author}, não de ${login}; só dá para decidir em PR seu.`,
      alreadyDecided: (ids: string) =>
        `${ids}: já decidido ou fechado pela rotina. Recarregue a página.`,
      ghFailed: (label: string, detail: string) =>
        detail ? `Falha no gh para ${label}: ${detail}` : `Falha no gh para ${label}.`,
      unexpected: "Não foi possível comentar no PR.",
      network: "Não foi possível falar com o PR Flow."
    },
    chat: {
      conversar: "Conversar",
      conversarAriaLabel: (id: string) => `Conversar sobre o item ${id}`,
      panelTitle: (id: string) => `Chat · ${id}`,
      panelAriaLabel: "Chat do item",
      closeAriaLabel: "Fechar chat",
      inputPlaceholder: "Pergunte sobre o item…",
      inputAriaLabel: "Mensagem do chat",
      send: "Enviar",
      sending: "Pensando…",
      emptyHint: "Pergunte o que quiser sobre esse item; a IA usa o contexto do PR e do Cuidar.",
      applyAccept: "Aplicar Aceitar",
      applyReject: "Aplicar Recusar",
      applyDone: "Aplicar Já fiz",
      validation: {
        messageEmpty: "Escreva uma mensagem.",
        messageTooLong: (max: number) => `A mensagem passa de ${max} caracteres.`,
        messagesMissing: "Envie ao menos uma mensagem.",
        messagesTooMany: (max: number) => `O histórico passa de ${max} mensagens.`,
        itemIdMismatch: "O id do item não bate com decisionId.",
        lastMustBeUser: "A última mensagem precisa ser do usuário."
      },
      errors: {
        unexpected: "Não foi possível falar com a IA do chat.",
        network: "Não foi possível falar com o PR Flow."
      }
    }
  },
  briefing: {
    widgetTitle: "Briefing do dia",
    widgetHelp:
      "Mapa de batalha do dia: fechamento de ontem, desbloqueios urgentes e foco de ataque. Atualizado automaticamente a cada hora.",
    refresh: "Atualizar",
    refreshAriaLabel: "Atualizar briefing",
    dayMeta: (day: string, previousBusinessDay: string | null) =>
      previousBusinessDay
        ? `Hoje: ${day} · Último dia útil: ${previousBusinessDay}`
        : `Hoje: ${day}`,
    waiting:
      "O briefing ainda não foi gerado nesta hora. A rotina automática roda a cada hora; você também pode forçar em Devtools → Crons (Dash — briefing).",
    loading: "Carregando briefing…",
    missingApiKeyHint:
      "Adicione GEMINI_API_KEY no .env e reinicie o app.",
    rateLimitLink: "Gerenciar limite no Google AI Studio",
    updatedAt: (when: string) =>
      `Atualizado em ${when} · próxima rotina em até 1 hora`,
    missingApiKey: "Configure GEMINI_API_KEY no .env para gerar o briefing do dash.",
    invalidDate: "Data inválida. Use o formato YYYY-MM-DD.",
    generationFailed: "Falha ao gerar briefing do dash."
  },
  dashboard: {
    greetingMorning: "Bom dia",
    greetingAfternoon: "Boa tarde",
    greetingEvening: "Boa noite",
    mainColumnAriaLabel: "Trabalho do dia",
    sideRailAriaLabel: "Seu dia"
  },
  quickNote: {
    title: "Nota rápida",
    description:
      "Salva no caderno de hoje. Ctrl+Enter para salvar.",
    placeholder: "Digite sua nota rápida...",
    textAriaLabel: "Texto da nota rápida",
    savedJournal: "Salvo no caderno de hoje.",
    saveError: "Não foi possível salvar a nota rápida."
  },
  gemini: {
    rateLimit:
      "O limite de uso da API Gemini foi atingido (cota mensal ou muitas requisições). O briefing automático volta quando a cota for liberada. Para ajustar o limite, acesse o Google AI Studio.",
    unavailable:
      "Os modelos de IA estão temporariamente indisponíveis (alta demanda no Google). O app já tentou modelos alternativos automaticamente — aguarde alguns minutos e tente novamente."
  },
  jiraBranch: {
    missingApiKeyHint: "IA indisponível — informe o slug manualmente.",
    createSuccess: "Branch criada no GitHub.",
    createPartial: (count: number) => `Branch criada em ${count} repositório(s).`,
    createNone: "Nenhuma branch nova foi criada."
  },
  cron: {
    manualConfirmation: "Confirmo execução manual deste cron no PR Flow."
  },
  vacation: {
    setupTitle: "Quando começam as férias?",
    setupDescription:
      "Informe a data de início para acompanhar a contagem no dashboard e na barra lateral.",
    editTitle: "Alterar data das férias",
    editDescription: "A contagem usa o dia de início das férias no fuso local.",
    dateLabel: "Data de início",
    datePlaceholder: "Selecionar data",
    save: "Salvar",
    skip: "Configurar depois",
    cancel: "Cancelar",
    configure: "Configurar",
    edit: "Alterar",
    widgetTitle: "Férias",
    widgetEmpty: "Defina a data de início para ver a contagem regressiva.",
    sidebarEyebrow: "Férias",
    sidebarUnit: "dias",
    sidebarToday: "Hoje",
    sidebarOngoing: "Já!",
    today: "As férias começam hoje!",
    ongoing: "Você já está de férias.",
    daysRemaining: (days: number) =>
      days === 1 ? "Falta 1 dia para as férias." : `Faltam ${days} dias para as férias.`
  },
  dayCalendar: {
    widgetTitle: "Eventos do dia",
    widgetHelp: "Compromissos de hoje do Google Calendar (feed iCal secreto).",
    noEvents: "Agenda livre por agora.",
    loading: "Carregando agenda…",
    listAriaLabel: "Eventos de hoje",
    nowBadge: "Agora",
    nextBadge: "A seguir",
    allDayShort: "Dia todo",
    retry: "Tentar novamente",
    missingConfig:
      "Configure GOOGLE_CALENDAR_ICAL_URL no .env com o endereço secreto do iCal do Google Calendar.",
    invalidDate: "Data inválida. Use o formato YYYY-MM-DD.",
    loadFailed: "Não foi possível carregar os eventos do calendário."
  },
  shortcutDeck: {
    widgetTitle: "Deck de atalhos",
    widgetEmpty: "Adicione links rápidos para ferramentas do dia a dia.",
    widgetHelp: "Acesso rápido às ferramentas que você mais usa.",
    configure: "Configurar",
    manage: "Gerenciar",
    manageAriaLabel: "Gerenciar deck de atalhos",
    deckAriaLabel: "Atalhos configurados",
    listAriaLabel: "Lista de atalhos",
    manageTitle: "Deck de atalhos",
    manageDescription:
      "Configure links com ícone, cor e ordem. URLs externas abrem em nova aba.",
    emptyManage: "Nenhum atalho ainda. Adicione o primeiro.",
    addShortcut: "Adicionar atalho",
    addFormTitle: "Novo atalho",
    editFormTitle: "Editar atalho",
    labelField: "Nome",
    labelPlaceholder: "Ex.: Slack, Argo CD",
    urlField: "URL",
    urlPlaceholder: "https://… ou /rota-interna",
    iconField: "Ícone",
    colorField: "Cor",
    labelRequired: "Informe um nome.",
    urlInvalid: "Informe uma URL http(s) ou um caminho interno começando com /.",
    maxReached: (max: number) => `Limite de ${max} atalhos atingido.`,
    add: "Adicionar",
    save: "Salvar",
    cancel: "Cancelar",
    done: "Concluir",
    edit: "Editar atalho",
    remove: "Remover atalho",
    moveUp: "Mover para cima",
    moveDown: "Mover para baixo"
  },
  localReview: {
    summary: (count: number) =>
      count === 1 ? "Revisão local · 1 achado" : `Revisão local · ${count} achados`,
    running: "Revisão local em andamento",
    runningDetail: (started: string, elapsed: string) => `Começou às ${started} · há ${elapsed}`,
    queueRunning: (repository: string, prNumber: number) => `Revisando ${repository} #${prNumber}`,
    finished: (repository: string, prNumber: number, count: number) =>
      count === 1
        ? `Revisão de ${repository} #${prNumber} concluída · 1 achado`
        : `Revisão de ${repository} #${prNumber} concluída · ${count} achados`,
    finishedFailed: (repository: string, prNumber: number) =>
      `Revisão de ${repository} #${prNumber} terminou com falha`,
    cronRunning: "Pode levar vários minutos. O andamento e o término aparecem em Para revisar.",
    failed: "A última revisão local falhou",
    interrupted: "A revisão foi interrompida antes de terminar.",
    human: "A IA sugere. Você decide. Nada é aprovado nem rejeitado no GitHub.",
    queueHint: "Revise uma PR da fila agora, ou espere a próxima da cron. O andamento fica neste card.",
    modelTitle: "Modelo da revisão",
    modelDescription: "Vale para o orquestrador e para os subagentes.",
    modelHaiku: "Haiku",
    modelHaikuHint: "Mais barato. É o padrão da cron.",
    modelSonnet: "Sonnet",
    modelSonnetHint: "Mais capaz e gasta mais da cota.",
    modelOpus: "Opus",
    modelOpusHint: "O mais capaz. Use pouco.",
    modelStart: "Começar revisão",
    modelCancel: "Cancelar",
    usageHeading: "Uso",
    usageScope: "Orquestrador e subagentes",
    usageChosen: (model: string) => `Modelo escolhido: ${model}`,
    usageOrchestrator: "Orquestrador",
    usageSubagents: "Subagentes",
    usagePeakOrchestrator: (peak: string, window: string, percent: number) =>
      `Pico da janela do orquestrador ${peak} de ${window} (${percent}%)`,
    usagePeakSubagents: (peak: string, window: string, percent: number) =>
      `Pico da janela dos subagentes ${peak} de ${window} (${percent}%)`,
    usageInput: "Entrada",
    usageOutput: "Saída",
    usageCacheRead: "Cache lido",
    usageCacheCreate: "Cache criado",
    usageThinking: "Thinking",
    usagePeak: (peak: string, window: string, percent: number) =>
      `Pico da janela ${peak} de ${window} (${percent}%)`,
    usageWindow: (window: string) => `Janela de ${window}`,
    usageWindowUnknown: "O tamanho da janela não veio no resultado.",
    usageCost: (amount: string) => `Estimativa de lista ${amount}.`,
    usageCostNote: "A assinatura não cobra este valor por chamada.",
    trigger: "Revisar agora",
    retry: "Tentar de novo",
    again: "Revisar de novo",
    started: (repository: string, prNumber: number) => `Revisão de ${repository} #${prNumber} começou.`,
    busyOther: (repository: string, prNumber: number) =>
      `Já existe uma revisão em andamento em ${repository} #${prNumber}.`,
    already: "Esta revisão já está em andamento.",
    missing: "Essa PR não está entre as suas PRs abertas nem na fila para revisar.",
    closed: "Essa PR não está mais aberta.",
    triggerFailed: "Não foi possível começar a revisão.",
    clean: "Nenhum achado acima do limiar de confiança.",
    read: "Ler revisão",
    openOnGitHub: "Abrir no GitHub",
    missingPage: "Não há revisão local desta PR.",
    summaryHeading: "Resumo",
    findingsHeading: "Achados",
    notCommentedHeading: "O que não foi comentado",
    traceabilityHeading: "Entrega",
    metaHeading: "Meta-revisão",
    docsHeading: "Documentos lidos",
    droppedNone: "Nenhum achado descartado.",
    droppedHeading: "Descartados",
    confidence: (percent: number) => `${percent}% de confiança`,
    agentsHeading: "Subagentes",
    agentEmpty: "Nada acima do limiar.",
    noteLabel: "Parecer",
    agents: {
      correctness: "Correção",
      security: "Segurança",
      contracts: "Contratos",
      tests: "Testes",
      delivery: "Requisitos",
      conventions: "Convenções",
      "second-pass": "Segunda leitura",
      "meta-review": "Meta-revisão"
    },
    agentDescriptions: {
      correctness: "Lógica e bugs no diff.",
      security: "Segurança, dados e permissões.",
      contracts: "Contratos, tipos e assinaturas.",
      tests: "Testes e o que ficou sem cobertura.",
      delivery: "Jira, spec e o que a PR prometeu entregar.",
      conventions: "Regras escritas do repositório.",
      "second-pass": "Relê o diff e justifica o que ficou sem comentário.",
      "meta-review": "Confere o código e derruba achado que não existe."
    },
    traceStatus: {
      met: "Atendido",
      unmet: "Não atendido",
      unclear: "Incerto"
    }
  },
  journalDayDraft: {
    action: "Gerar anotações",
    actionAriaLabel: "Gerar anotações do dia",
    pending: "Gerando…",
    pendingAriaLabel: "Gerando anotações do dia",
    failed: "Não foi possível gerar as anotações do dia.",
    missingApiKey: "Configure GEMINI_API_KEY no .env para gerar as anotações do dia.",
    invalidDate: "Data inválida. Use o formato YYYY-MM-DD.",
    invalidJson: "JSON inválido.",
    noInput:
      "Não há anotação, ticket Jira movimentado nem atividade de PR neste dia para montar as anotações."
  },
  journalStreak: {
    widgetTitle: "Streak do journal",
    widgetEmpty: "Nenhum streak ainda — escreva no journal hoje.",
    streakLabel: (days: number) =>
      days === 1 ? "1 dia útil seguido" : `${days} dias úteis seguidos`,
    stripAriaLabel: "Dias úteis recentes com nota no journal",
    dayFilled: (day: string) => `${day}: com nota`,
    dayPending: (day: string) => `${day}: pendente`,
    dayEmpty: (day: string) => `${day}: sem nota`,
    openToday: "Abrir hoje",
    openTodayAriaLabel: "Abrir journal de hoje",
    openJournal: "Abrir",
    openJournalAriaLabel: "Abrir journal",
    loading: "Carregando streak…",
    loadFailed: "Não foi possível carregar o streak do journal.",
    retry: "Tentar novamente",
    calendarHasNote: "Dia com nota"
  },
  prReviewers: {
    sectionTitle: "Revisores",
    empty: "Ninguém revisou ainda",
    status: {
      approved: "Aprovou",
      changes_requested: "Pediu alterações",
      commented: "Comentou",
      pending: "Pendente",
      dismissed: "Dismissed"
    },
    statusAriaLabel: {
      approved: (login: string) => `${login}: aprovou`,
      changes_requested: (login: string) => `${login}: pediu alterações`,
      commented: (login: string) => `${login}: comentou`,
      pending: (login: string) => `${login}: revisão pendente`,
      dismissed: (login: string) => `${login}: aprovação invalidada`
    }
  },
  prViewMode: {
    groupAriaLabel: "Modo de exibição das PRs",
    cards: "Cards",
    compact: "Compacta",
    cardsAriaLabel: "Exibir PRs em cards",
    compactAriaLabel: "Exibir PRs em lista compacta",
    reviewersAriaLabel: "Revisores da PR",
    noReviewers: "Sem revisores"
  },
  prStacks: {
    title: "Stack",
    count: (n: number) => (n === 1 ? "1 PR" : `${n} PRs`),
    mergesInto: "merge em",
    stackBottom: "Base da stack",
    stackedOn: (parentNumber: number) => `empilha em #${parentNumber}`,
    groupAriaLabel: (count: number, baseRefName: string) =>
      baseRefName
        ? `Stack de ${count} PRs (merge em ${baseRefName})`
        : `Stack de ${count} PRs`
  },
  prHistory: {
    panelTitle: "Histórico da PR",
    emptySelection: "Selecione uma PR para ver o histórico.",
    loading: "Carregando histórico…",
    loadFailed: "Não foi possível carregar o histórico da PR.",
    retry: "Tentar novamente",
    closeAriaLabel: "Fechar histórico da PR",
    openOnGithub: "Abrir no GitHub",
    eventLinkAriaLabel: "Abrir evento no GitHub",
    timelineAriaLabel: "Linha do tempo da PR",
    refreshAriaLabel: "Atualizar histórico da PR",
    refreshingAriaLabel: "Atualizando histórico da PR",
    expandDetail: "Ver mais",
    collapseDetail: "Ver menos",
    opened: (actor: string) => `${actor} abriu a PR`,
    commented: (actor: string) => `${actor} comentou`,
    reviewApproved: (actor: string) => `${actor} aprovou`,
    reviewChanges: (actor: string) => `${actor} pediu alterações`,
    reviewCommented: (actor: string) => `${actor} comentou na revisão`,
    reviewSubmitted: (actor: string) => `${actor} enviou uma revisão`,
    commit: (actor: string) => `${actor} enviou um commit`,
    merged: (actor: string) => `${actor} fez merge`,
    closed: (actor: string) => `${actor} fechou a PR`,
    reopened: (actor: string) => `${actor} reabriu a PR`
  },
  reviewReminder: {
    ariaLabel: "Lembrar revisão na thread do Slack",
    tooltip: "Lembrar revisores pendentes no Slack",
    tooltipScheduled: (intervalLabel: string) =>
      `Lembrete agendado (${intervalLabel}). Clique para publicar de novo ou alterar.`,
    confirmTitle: "Publicar lembrete de revisão?",
    confirmDescription: (prNumber: number) =>
      `A mensagem marca quem ainda não revisou. Edite se quiser e publique na thread do Slack da PR #${prNumber}.`,
    messageLabel: "Mensagem do lembrete",
    frequencyLabel: "Repetir lembrete",
    frequencyNone: "Não repetir",
    frequencyOption: (hours: number) => (hours === 1 ? "A cada 1 hora" : `A cada ${hours} horas`),
    confirm: "Publicar lembrete",
    cancel: "Cancelar",
    cancelSchedule: "Cancelar agendamento",
    cancellingSchedule: "Cancelando…",
    sending: "Publicando…",
    success: "Lembrete publicado na thread do Slack.",
    successScheduled: (intervalLabel: string) =>
      `Lembrete publicado e agendado (${intervalLabel}).`,
    scheduleCancelled: "Agendamento de lembrete cancelado.",
    error: "Não foi possível publicar o lembrete de revisão.",
    cancelScheduleError: "Não foi possível cancelar o agendamento.",
    emptyMessage: "Escreva uma mensagem antes de publicar.",
    notShared: "Envie a PR ao Slack antes de publicar o lembrete na thread.",
    noPending: "Ninguém está pendente de revisão nesta PR."
  },
  settings: {
    navLabel: "Configurações",
    navTooltip: "Alertas, crons, repositórios e ambiente local",
    pageTitle: "Configurações",
    pageDescription:
      "Preferências de alertas e ferramentas internas: crons, repositórios monitorados e stack Docker local.",
    tabsAriaLabel: "Seções de configuração",
    tabAlerts: "Alertas",
    tabCrons: "Crons",
    tabRepositories: "Repositórios",
    tabLocalDocker: "Ambiente local",
    repositories: {
      help:
        "Lista na hora os repositórios já marcados (Cuidar, Monitoria ou Autores). A busca é que consulta o GitHub pra achar e marcar outros.",
      searchPlaceholder: "Buscar repositório (ex.: lilsuit ou jusfy/lilsuit)",
      searchAriaLabel: "Buscar repositórios acessíveis",
      loading: "Carregando repositórios…",
      searching: "Buscando no GitHub…",
      empty: "Nenhum repositório configurado. Busque pelo nome pra marcar o primeiro.",
      searchEmpty: "Nenhum repositório encontrado para esta busca.",
      loadError: "Não foi possível carregar os repositórios.",
      columnRepo: "Repositório",
      columnCare: "Cuidar PRs",
      columnMonitor: "Monitoria",
      columnAuthors: "Autores",
      careAriaLabel: (repository: string) => `Cuidar PRs em ${repository}`,
      monitorAriaLabel: (repository: string) => `Monitorar ${repository}`,
      authorsAriaLabel: (repository: string) => `Autores do Revisor IA em ${repository}`,
      authorsPlaceholder: "login1, login2 · * = qualquer autor · vazio = fora do Revisor IA",
      authorsHint:
        "Autores do Revisor IA neste repo. Busque por login ou nome no GitHub, ou digite o login; Qualquer autor libera todos; Fora do Revisor IA tira o repo da fila.",
      authorsAnyLabel: "Qualquer autor",
      authorsOutLabel: "Fora do Revisor IA",
      authorsSearchPlaceholder: "Buscar por login ou nome…",
      authorsSearching: "Buscando no GitHub…",
      authorsSearchError: "Não deu pra buscar no GitHub. Digite o login e Enter pra adicionar.",
      authorsSearchAriaLabel: (repository: string) => `Buscar autores em ${repository}`,
      authorsSearchEmpty: "Ninguém encontrado. Digite o login e Enter pra adicionar.",
      authorsAddLogin: (login: string) => `Adicionar ${login}`,
      authorsRemoveAria: (login: string) => `Remover ${login}`,
      cwdLabel: "Diretório de trabalho",
      cwdPlaceholder: "/caminho/absoluto (vazio = diretório do app)",
      cwdAriaLabel: "Diretório de trabalho do Revisor IA",
      cwdSaved: "Diretório de trabalho salvo.",
      savedToast: (repository: string) => `${repository} atualizado.`,
      toggleError: "Não foi possível atualizar o repositório.",
      branchLabel: (branch: string) => `Branch principal: ${branch}`
    }
  },
  notifications: {
    prefsSaved: "Preferências de alertas salvas.",
    prefsPermissionGranted: "Notificações do navegador ativas.",
    prefsPermissionDenied: "Permissão negada — alertas aparecem como toast.",
    prefsPermissionDefault: "Permita notificações para alertas com o app em segundo plano.",
    allowBrowserNotifications: "Permitir notificações",
    savePreferences: "Salvar preferências",
    alertsSection: "Tipos de alerta",
    monitoringSection: "Monitoramento",
    pollEnabled: "Sync rápido no expediente",
    pollIntervalSeconds: "Intervalo (segundos)",
    workdayStartHour: "Início do expediente",
    workdayEndHour: "Fim do expediente",
    soundEnabled: "Alerta sonoro",
    staleDaysLabel: "Dias sem movimento",
    alertPrStatusChanged: "Status da minha PR mudou",
    alertReviewerQueueNew: "Nova PR na fila de revisão",
    alertPrApproved: "PR aprovada",
    alertPrChangesRequested: "Alterações solicitadas",
    alertPrStale: "PR parada há muitos dias",
    bellAriaLabel: (count: number) =>
      count === 0 ? "Alertas, nenhum não lido" : count === 1 ? "1 alerta não lido" : `${count} alertas não lidos`,
    inboxTitle: "Alertas recentes",
    inboxDescription: "Lista dos alertas recentes de PRs.",
    inboxEmpty: "Nenhum alerta recente.",
    markAllRead: "Marcar todas como lidas",
    clearAll: "Limpar tudo",
    markRead: "Marcar como lida",
    markUnread: "Marcar como não lida",
    removeItem: "Apagar alerta"
  },
  prCare: {
    title: "Cuidar dos PRs",
    description:
      "Rotina que cuida dos seus PRs abertos até ficarem prontos para merge: resolve conflito, conserta CI, trata comentário de review, confere a raia no Jira, avisa merges no canal e manda a DM. Nunca mergeia.",
    enabledLabel: "Ligada",
    intervalLabel: "Entre rodadas",
    intervalOption: (minutes: number) => (minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`),
    concurrencyLabel: "Subagentes",
    concurrencyOption: (count: number) => (count === 1 ? "1 subagente" : `${count} subagentes`),
    agentLabel: "Agente por PR",
    agentNotInstalled: "não instalado",
    modelLabel: "Modelo",
    runNow: "Rodar agora",
    running: "Rodando…",
    started: "Rodada iniciada.",
    busy: "Já tem rodada em andamento.",
    saveFailed: "Não foi possível salvar a configuração.",
    runFailed: "Não foi possível iniciar a rodada.",
    nextRun: (when: string) => `Próxima rodada: ${when}`,
    off: "Desligada: só roda pelo botão.",
    legacyPending:
      "O estado da skill antiga (estado.json) entra aqui na primeira rodada. Pare o laço do Herdr antes de ligar, para as duas não cuidarem do mesmo PR.",
    roundsTitle: "Rodadas",
    roundsSheetDescription: "Histórico das rodadas da rotina, mais recente primeiro.",
    roundsEmpty: "Nenhuma rodada ainda.",
    roundsPage: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
    roundsPrev: "Anteriores",
    roundsNext: "Próximas",
    trigger: { cron: "agendada", manual: "manual", decision: "decisão", feedback: "retorno" },
    manual: {
      feedback: {
        invalid: "Corpo inválido: mande repo, pr, id (D<n>) e text (até 20000 caracteres).",
        unknownItem: "Não achei esse item manual aberto neste PR.",
        closed: "Esse item já foi fechado; o retorno não entra mais.",
        unavailable: "A rotina ainda não assumiu este estado; o retorno não tem onde entrar."
      },
      reply: {
        invalid: "Corpo inválido: mande repo, pr, id (D<n>) e text.",
        unknown_item: "Não achei esse item manual aberto neste PR.",
        no_draft: "Ainda não tem resposta pronta para esse item; mande o retorno e espere a análise.",
        closed: "Esse item já foi respondido.",
        busy: "A rotina ainda está analisando este PR; tenta de novo daqui a pouco.",
        not_open: "O PR não está aberto; a resposta não foi postada.",
        not_author: "Você não é o autor deste PR; a resposta não foi postada.",
        no_login: "Sem login do GitHub configurado; a resposta não foi postada.",
        unauthenticated: "GitHub CLI sem autenticação; a resposta não foi postada.",
        gh_failed: "O GitHub recusou a resposta; o item continua aberto com o rascunho."
      },
      forbiddenOrigin: "Requisição recusada: a origem não é o PR Flow.",
      handoff: {
        intro: "Você vai executar uma ação manual de um PR do Emanuel e devolver o resultado para o PR Flow. Siga o passo a passo; se um passo não rodar, pare e relate o erro exato.",
        pr: "PR",
        item: "Item",
        requestedBy: "Pedido por",
        comment: "Comentário do revisor",
        context: "Contexto",
        goal: "Objetivo",
        env: "Onde roda",
        steps: "Passos",
        expected: "Saída esperada",
        sendBack: "O que devolver",
        noRunbook: "Não tem passo a passo salvo: decida os comandos a partir do contexto e registre cada um no retorno.",
        rules: "Regras",
        ruleLines: [
          "- Não comente no PR, não resolva thread, não faça merge, não faça commit nem push.",
          "- Não invente passo: se um comando não existir ou falhar, pare e relate."
        ],
        prdRule:
          "- Ambiente prd: só leitura (SELECT, EXPLAIN, GET). Nada de escrita, alteração de env ou deploy; se a ação exige escrever, pare e relate o que a leitura mostrou.",
        callbackTitle: "Quando terminar, devolva o resultado ao PR Flow:",
        mcpTool: "ferramenta MCP `submit_pr_care_feedback`",
        callbackLimit: (max: number) => `O texto vai até ${max} caracteres; se passar, resuma e diga o que ficou de fora.`,
        envLabel: {
          local: "local",
          dev: "dev",
          stg: "stg",
          prd: "prd",
          github: "GitHub",
          jira: "Jira",
          other: "outro"
        }
      }
    },
    status: { running: "rodando", succeeded: "ok", failed: "falhou" },
    showLog: "Ver log",
    validation: {
      invalidBody: "Corpo da requisição inválido.",
      roundsQuery: "Parâmetros de paginação inválidos.",
      interval: (presets: string) => `O intervalo deve ser um de: ${presets} minutos.`,
      concurrency: (presets: string) => `O nº de subagentes deve ser um de: ${presets}.`,
      agent: "Agente não suportado pela rotina (use claude ou kiro).",
      model: "Modelo inválido."
    },
    cards: {
      invalidBody: "Corpo inválido: mande repo, pr, ft, decisionId (D1), summary e description.",
      unknownDecision: (id: string, pr: string) => `${id} não é uma decisão conhecida de ${pr}.`,
      jiraOff: "Jira não configurado no PR Flow.",
      failed: (detail: string) => `Não consegui abrir o card no Jira (${detail}).`,
      origin: (id: string, prUrl: string) => `Aberto pela rotina de PRs do Emanuel a partir da decisão ${id} do PR ${prUrl}.`,
      dm: (card: string, summary: string, id: string, pr: string) => `🎫 Abri o card ${card} — ${summary}. Saiu da decisão ${id} que você aceitou em ${pr}.`
    },
    jiraComment: {
      invalidBody: "Corpo inválido: mande repo, pr, ft (FT-123), decisionId (D1) e body.",
      unknownDecision: (id: string, pr: string) => `${id} não é uma decisão conhecida de ${pr}.`,
      wrongCard: (ft: string, prFt: string, pr: string) => `${ft} não é o card de ${pr} (o card dele é ${prFt}).`,
      jiraOff: "Jira não configurado no PR Flow.",
      failed: (detail: string) => `Não consegui comentar no card do Jira (${detail}).`,
      origin: (id: string, prUrl: string) => `Registrado pela rotina de PRs do Emanuel a partir da decisão ${id} do PR ${prUrl}.`
    },
    flow: {
      title: "Agentes da rodada",
      empty: "Nenhuma rodada com grafo ainda. Rode a rotina pra ver o orquestrador e os agentes.",
      live: "Ao vivo",
      frozen: "Última rodada",
      loadError: "Não deu pra carregar o grafo.",
      loading: "Carregando o grafo…",
      fullscreenEnter: "Tela cheia",
      fullscreenExit: "Sair da tela cheia",
      phase: (phase: string) =>
        (
          {
            collect: "Coletando PRs",
            classify: "Classificando no Jira",
            lanes: "Conferindo raias",
            agents: "Agentes por PR",
            hygiene: "Higiene (assignee/revisor)",
            channel: "Canal de merges",
            dm: "Montando a DM",
            done: "Concluída",
            failed: "Falhou"
          } as Record<string, string>
        )[phase] ?? phase,
      agentStatus: (status: string) =>
        (
          {
            queued: "na fila",
            running: "rodando",
            succeeded: "ok",
            failed: "falhou",
            ready: "pronta",
            watching: "aberta",
            merged: "mergeada"
          } as Record<string, string>
        )[status] ?? status,
      readyBadge: "pronta p/ merge",
      awaitingApprovalBadge: "corrigida · falta aprove",
      pendingDecisionBadge: "decisão pendente",
      activityStarting: "Iniciando agente...",
      pendingActionBadge: "ação sua",
      pendingWaitBadge: "em espera",
      pending: (kind: string) =>
        (
          {
            classify: "classificar",
            no_ft: "sem FT",
            conflict: "conflito",
            ci: "CI",
            comments: "comentários",
            decision: "decisão",
            lane: "raia",
            remind_decision: "lembrar",
            recheck_wait: "reavaliar espera",
            changes_requested: "mudanças",
            hygiene: "higiene",
            notify_ready: "avisar"
          } as Record<string, string>
        )[kind] ?? kind,
      ticketNoFt: "Sem FT",
      ticketMeta: (agents: number, prs: number, ready = 0) => {
        const agentLabel = agents === 1 ? "1 agente" : agents > 1 ? `${agents} agentes` : null;
        const readyLabel = ready === 1 ? "1 pronta" : ready > 1 ? `${ready} prontas` : null;
        const prLabel = prs === 1 ? "1 PR" : `${prs} PRs`;
        if (agentLabel && readyLabel) {
          return `${agentLabel} · ${readyLabel} · ${prLabel}`;
        }
        if (agentLabel) {
          return `${agentLabel} · ${prLabel}`;
        }
        if (readyLabel) {
          return readyLabel;
        }
        return prLabel;
      },
      openTicketAria: (ft: string) => `Abrir ${ft} no Jira`,
      openPrAria: (prKey: string) => `Abrir ${prKey} no GitHub`,
      decide: "Decidir",
      decideAria: (prKey: string) => `Decidir pendências de ${prKey}`,
      action: "Fazer",
      actionAria: (prKey: string) => `Marcar ações de ${prKey}`
    },
    legend: {
      title: "Legenda do fluxo",
      openLabel: "Legenda",
      sheetDescription: "O que cada nó, status e ícone do quadro significa.",
      sections: {
        phases: "Fases da rodada",
        orchestrator: "Orquestrador",
        tickets: "Grupos de ticket",
        agentStatus: "Status do card",
        badges: "Situação do PR",
        pending: "Pendências"
      },
      phase: {
        collect: "Lista os PRs abertos seus nos repos monitorados e monta o que está pendente em cada um.",
        classify: "Olha os cards FT no Jira e marca se estão no épico do GDC ou fora.",
        lanes: "Confere a raia do board e move o card quando o estado do PR pede.",
        hygiene: "Garante assignee (você) e o revisor certo no GitHub.",
        channel: "No canal de merges, marca as threads dos PRs que já mergearam.",
        dm: "Monta e manda a DM com decisão, ação sua ou espera."
      },
      orchestratorLabel: "Orquestrador",
      orchestrator:
        "Nó central da rodada: liga as fases de cima aos grupos de ticket embaixo. Nunca mergeia.",
      orchestratorStates: {
        busy: "Anel laranja pulsando: rodada em andamento.",
        done: "Check verde: rodada concluída.",
        failed: "X vermelho: rodada falhou."
      },
      ticketLabel: "Grupo de ticket (FT)",
      ticket:
        "Caixa que agrupa os PRs do mesmo card Jira (FT-…). O link do FT abre o Jira; o meta conta agentes, prontas e PRs.",
      agentStatus: {
        queued: "Vai rodar o agente nesta rodada.",
        running: "Agente trabalhando neste PR agora.",
        succeeded: "Agente terminou neste PR nesta rodada.",
        failed: "Agente falhou; tenta de novo na próxima rodada.",
        ready: "PR pronta pra merge (sem conflito, CI ok, review aprovada, sem item aberto).",
        watching: "PR aberta sem trabalho do agente nesta rodada.",
        merged: "Mergeou recentemente; some do quadro em cerca de 5 minutos."
      },
      badges: {
        ready: "PR está pronta pra merge.",
        pendingDecision: "Tem decisão aberta esperando você (botão Decidir).",
        pendingAction: "Tem ação que só você consegue fazer (botão Fazer).",
        pendingWait: "Esperando outro PR ou outra pessoa; sem botão pra você.",
        awaitingApproval: "Rotina já corrigiu; falta só o aprove do revisor."
      },
      pending: {
        conflict: "Conflito com a base.",
        ci: "CI falhou ou ainda está rodando.",
        changes_requested: "Review pediu mudanças.",
        comments: "Tem comentário ou thread aberta.",
        decision: "Item pendente na rotina (decisão, ação ou espera).",
        remind_decision: "Lembrete de item que ainda não fechou.",
        recheck_wait: "Reavalia se a espera (outro PR ou pessoa) já resolveu.",
        classify: "Ainda precisa classificar o FT no Jira.",
        no_ft: "PR sem ticket FT no título/corpo.",
        lane: "Raia do card no board pode estar errada.",
        hygiene: "Falta assignee ou revisor no GitHub.",
        notify_ready: "PR pronta e ainda não avisou no canal/DM."
      }
    }
  },
  aiReview: {
    panelTitle: "Revisor IA",
    panelDescription:
      "Em cada execução, revisa todas as PRs elegíveis da fila (em sequência) com um agente local e reage no anúncio de cada uma no canal. O intervalo é entre execuções, não entre PRs.",
    enabledLabel: "Ligado",
    intervalLabel: "Entre execuções",
    intervalOption: (minutes: number) =>
      minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`,
    agentLabel: "Agente",
    agentNotInstalled: "não instalado",
    authorsLabel: "Autores",
    authorsPlaceholder: "login1, login2 (vazio = qualquer autor)",
    repoPatternLabel: "Repositórios",
    repoPatternPlaceholder: "justracker-* (vazio = qualquer repo)",
    cwdLabel: "Diretório de trabalho",
    cwdPlaceholder: "/caminho/absoluto (vazio = diretório do app)",
    editPrompt: "Editar prompt",
    promptDialogTitle: "Prompt do Revisor IA",
    promptDialogDescription:
      "Usado em cada PR. Placeholders: {{pr_url}} (obrigatório), {{repository}}, {{number}}, {{title}}, {{author}}, {{head_sha}}.",
    promptResetDefault: "Restaurar padrão",
    save: "Salvar",
    cancel: "Cancelar",
    runNow: "Rodar agora",
    lastRun: (when: string, count: number) =>
      `Última execução: ${when} · ${count === 1 ? "1 PR revisada" : `${count} PRs revisadas`}`,
    noRunsYet: "Nenhuma execução ainda",
    nextRun: (when: string) => `Próxima: ${when}`,
    countdownIn: (remaining: string) => `Próxima em ${remaining}`,
    countdownNow: "Próxima agora",
    cycleProgress: (completed: number, total: number) => `${completed}/${total}`,
    cycleRemaining: (count: number) =>
      count === 0 ? "nenhuma restante" : count === 1 ? "1 restante" : `${count} restantes`,
    cycleCurrentLabel: "Revisando agora",
    cycleIdleLabel: "Ciclo em andamento",
    configSaved: "Revisor IA atualizado",
    configFailed: "Não foi possível salvar o Revisor IA.",
    loadFailed: "Não foi possível carregar o Revisor IA.",
    cycleStarted: (count: number) =>
      count === 1 ? "IA revisando 1 PR" : `IA revisando ${count} PRs`,
    nothingToReview: "Nenhuma PR para a IA revisar agora.",
    docsOnlyApproveBody:
      "PR só de documentação (markdown, docs ou .context), sem código de app. Aprovado.",
    runFailed: "Não foi possível iniciar a revisão da IA.",
    conflict: "Já existe uma revisão da IA em andamento.",
    prNotInQueue: "A PR não está na sua fila de revisão.",
    reviewWithAi: "Revisar com IA",
    reviewWithAiAria: (label: string) => `Revisar ${label} com IA`,
    logsAria: (label: string) => `Ver revisões da IA de ${label}`,
    badgeLogsAria: (badge: string, label: string) => `${badge} — ver revisões da IA de ${label}`,
    openOnGitHub: "Abrir no GitHub",
    badgeRunning: "IA revisando…",
    badgeFailed: "IA: Falhou",
    badgeSkipped: "IA: sem review",
    badgeStale: "IA: desatualizada",
    badgeVerdict: {
      APPROVE: "IA: Aprovado",
      COMMENT: "IA: Comentou",
      REQUEST_CHANGES: "IA: Pediu mudanças"
    },
    verdictLabel: {
      APPROVE: "Aprovado",
      COMMENT: "Comentou",
      REQUEST_CHANGES: "Pediu mudanças"
    },
    noVerdict: "sem review postada",
    statusRunning: "Em execução",
    statusSucceeded: "Concluída",
    statusFailed: "Falhou",
    logsSheetTitle: (label: string) => `Revisões da IA — ${label}`,
    logsSheetDescription: "Execuções do agente nesta PR, mais recente primeiro.",
    logsEmpty: "Nenhuma revisão da IA para esta PR.",
    logsLoadFailed: "Não foi possível carregar as revisões.",
    logsStdoutLabel: "Saída padrão",
    logsStderrLabel: "Saída de erro",
    logsStdoutEmpty: "Sem saída padrão.",
    logsStderrEmpty: "Sem saída de erro.",
    logsCostUnknown: "Custo não informado",
    logsOpenReview: "Abrir review no GitHub",
    logsRunsHeading: (count: number) => (count === 1 ? "1 execução" : `${count} execuções`),
    logsDetailsHeading: "Detalhes da execução",
    logsStartedAt: "Início",
    logsDuration: "Duração",
    logsCost: "Custo",
    logsCommit: "Commit",
    logsTrigger: "Origem",
    logsSlack: "Canal",
    logsReason: "Motivo",
    logsDurationRunning: "em andamento",
    logsTriggerLabel: { cron: "Automática", manual: "Manual" },
    logsStderrHasContent: "tem saída",
    slackReaction: {
      reacted: "Reação adicionada no canal",
      already_reacted: "Reação já estava no canal",
      not_found: "Anúncio da PR não encontrado no canal",
      error: "Falha ao reagir no canal",
      skipped: "Slack não configurado"
    },
    alertStarted: (label: string) => `IA revisando ${label}`,
    alertStartedBody: "Revisão em andamento.",
    alertFinished: (label: string, outcome: string) => `IA terminou ${label}: ${outcome}`,
    alertFailed: (label: string) => `IA falhou em ${label}`
  },
  whiteboard: {
    navTitle: "Quadro",
    pageTitle: "Quadro",
    pageHelp:
      "Quadro branco livre (tldraw) para rascunhar fluxos e ideias. O desenho fica salvo no PR Flow e agentes podem editá-lo pelo MCP.",
    canvasAriaLabel: "Quadro de desenho",
    loading: "Carregando quadro…",
    loadError: "Não foi possível carregar o quadro.",
    retry: "Tentar de novo",
    notSaved: "Alterações não salvas. Tentando de novo na próxima edição.",
    defaultPageName: "Página 1",
    duplicatePageName: (name: string) => `${name} (cópia)`,
    errors: {
      pageNotFound: (id: string) => `Página não encontrada: ${id}.`,
      onlyPage: "Não dá para excluir a única página do quadro.",
      shapeNotFound: (id: string) => `Shape não encontrado: ${id}.`,
      shapeAt: (position: number, reason: string) => `Shape na posição ${position}: ${reason}`,
      unknownShapeType: (type: string) => `tipo "${type}" não suportado.`,
      parentNotFound: (id: string) => `pai não encontrado: ${id}.`,
      parentNotContainer: (id: string) => `${id} não pode conter shapes (use uma página, frame ou grupo).`,
      parentIsDescendant: (id: string) => `${id} está dentro do próprio shape.`,
      boundShapeNotFound: (id: string) => `shape ligado à seta não encontrado: ${id}.`,
      bindingOnlyForArrows: "start/end só valem para setas.",
      pointsOnlyForLines: "points só vale para line e draw.",
      notEnoughPoints: "line e draw precisam de pelo menos 2 pontos.",
      textNotSupported: (type: string) => `o tipo "${type}" não aceita text.`,
      duplicateId: (id: string) => `id já existe: ${id}.`,
      invalid: (message: string) => `inválido: ${message}`,
      groupNeedsTwo: "Agrupar precisa de pelo menos 2 shapes.",
      groupMixedParents: "Os shapes de um grupo precisam ter o mesmo pai.",
      notAGroup: (id: string) => `${id} não é um grupo.`,
      invalidRecord: (id: string, message: string) => `Registro inválido ${id}: ${message}`,
      notDocumentRecord: (typeName: string) => `Registro do tipo "${typeName}" não pertence ao documento.`,
      boardNotEmpty: "O quadro do servidor já tem conteúdo; a importação foi ignorada."
    }
  },
  artifacts: {
    navTitle: "Artefatos",
    pageTitle: "Artefatos",
    pageHelp:
      "Documentos com abas, tabelas e listas que você e os agentes escrevem juntos. Tudo fica salvo no PR Flow e agentes editam pelo MCP.",
    defaultArtifactTitle: "Sem título",
    defaultTabTitle: (position: number) => `Aba ${position}`,
    editor: {
      loading: "Carregando editor…",
      deleteBlock: "Excluir bloco"
    },
    whiteboardLink: {
      ariaLabel: (name: string) => `Quadro: ${name}`,
      missingAriaLabel: "Página do quadro não encontrada",
      missingTitle: "Página do quadro não encontrada",
      missingBody: "Essa página não existe mais no quadro.",
      shapeCount: (count: number) => (count === 1 ? "1 shape" : `${count} shapes`),
      open: "Abrir no quadro",
      loading: "Carregando página do quadro…"
    },
    list: {
      ariaLabel: "Lista de artefatos",
      searchLabel: "Buscar artefatos",
      searchPlaceholder: "Buscar por título",
      newArtifact: "Novo artefato",
      empty: "Nenhum artefato ainda",
      noMatch: "Nenhum artefato encontrado",
      loadError: "Não foi possível carregar os artefatos.",
      createError: "Não foi possível criar o artefato."
    },
    emptyMain: {
      title: "Nenhum artefato aberto",
      body: "Crie um artefato ou peça a um agente para escrever um aqui."
    },
    document: {
      loading: "Carregando artefato…",
      notFound: "Artefato não encontrado",
      backToList: "Voltar para Artefatos",
      loadError: "Não foi possível carregar o artefato.",
      retry: "Tentar novamente",
      titleLabel: "Título do artefato",
      tabsLabel: "Abas do artefato",
      addTab: "+ Aba",
      tabNameLabel: "Nome da aba",
      tabOptions: (title: string) => `Opções da aba ${title}`,
      renameTab: "Renomear",
      deleteTab: "Excluir aba",
      deleteTabTitle: "Excluir aba?",
      deleteTabBody: (title: string) =>
        `A aba "${title}" será excluída. Dá para trazê-la de volta restaurando uma versão anterior.`,
      editorLabel: (title: string) => `Conteúdo da aba ${title}`,
      copyMarkdown: "Copiar Markdown",
      copied: "Markdown copiado",
      copyError: "Não foi possível copiar o Markdown.",
      versions: "Versões",
      deleteArtifact: "Excluir",
      deleteArtifactTitle: "Excluir artefato?",
      deleteArtifactBody: (title: string) =>
        `"${title}" será excluído com todas as abas e versões. Não dá para desfazer.`,
      confirmDelete: "Excluir",
      cancel: "Cancelar",
      saving: "Salvando…",
      saved: "Salvo",
      notSaved: "Não salvo",
      retrySave: "Tentar novamente",
      actionError: "Não foi possível concluir a ação."
    },
    banner: {
      message: "O agente atualizou esta aba.",
      reload: "Recarregar",
      keepMine: "Manter o meu"
    },
    toasts: {
      tabDeleted: "Esta aba foi excluída",
      artifactDeleted: "Este artefato foi excluído",
      unsavedSwitch: "Esta aba tem alterações não salvas. Resolva antes de trocar de aba."
    },
    versions: {
      title: "Versões",
      description: "Cada alteração do agente e cada sessão de edição vira uma versão do documento inteiro.",
      loadError: "Não foi possível carregar as versões.",
      agent: "Agente",
      user: "Você",
      restoredFrom: (number: number) => `Restaurada da v${number}`,
      label: (number: number) => `v${number}`,
      tabCount: (count: number) => (count === 1 ? "1 aba" : `${count} abas`),
      readOnly: "Somente leitura",
      restore: "Restaurar esta versão",
      restored: "Versão restaurada",
      restoreError: "Não foi possível restaurar a versão.",
      previewTabs: "Abas da versão",
      pick: "Escolha uma versão para ver o conteúdo."
    },
    errors: {
      artifactNotFound: (id: string) => `Artefato não encontrado: ${id}.`,
      tabNotFound: (id: string) => `Aba não encontrada neste artefato: ${id}.`,
      versionNotFound: (number: number) => `Versão não encontrada: ${number}.`,
      tabIdRequired: (tabs: string) => `Este artefato tem mais de uma aba; informe tabId. Abas: ${tabs}.`,
      titleInvalid: (max: number) => `O título precisa ter de 1 a ${max} caracteres.`,
      contentTooLong: (max: number) => `O conteúdo da aba passa de ${max} caracteres.`,
      tooManyTabs: (max: number) => `Um artefato aceita no máximo ${max} abas.`,
      lastTab: "Não dá para excluir a única aba do artefato.",
      revisionConflict: "A aba foi alterada por outra pessoa ou agente.",
      oldStrEmpty: "old_str não pode ser vazio.",
      oldStrNotFound: "old_str não foi encontrado na aba.",
      oldStrAmbiguous: (count: number) =>
        `old_str aparece em ${count} ocorrências; inclua mais contexto para que seja único.`,
      reorderMismatch: "tabIds precisa conter exatamente as abas do artefato, sem repetir nem faltar.",
      invalidBody: (message: string) => `Requisição inválida: ${message}`
    }
  },
  processMap: {
    navTitle: "Processos",
    pageTitle: "Processos",
    pageHelp:
      "Diagrama de sequência simplificado de cada rotina do app: quem dispara, quem fala com quem e em que ordem.",
    listLabel: "Processos do app",
    triggersLabel: "Gatilhos",
    openScreen: "Abrir tela",
    diagramLabel: (title: string) => `Diagrama de sequência: ${title}`,
    stepsCount: (count: number) => `${count} passos`
  },
  kanban: {
    navTitle: "Kanban",
    pageTitle: "Kanban",
    pageHelp:
      "Board de colunas e cards pra organizar trabalho. Fica salvo no PR Flow e agentes mexem pelo MCP.",
    loading: "Carregando kanban…",
    loadError: "Não foi possível carregar o kanban.",
    retry: "Tentar novamente",
    addColumn: "Nova coluna",
    addCard: "Novo card",
    columnNameLabel: "Nome da coluna",
    cardTitleLabel: "Título do card",
    cardDescriptionLabel: "Descrição",
    renameColumn: "Renomear coluna",
    deleteColumn: "Excluir coluna",
    deleteColumnTitle: "Excluir coluna?",
    deleteColumnBody: (name: string) =>
      `A coluna "${name}" será excluída. Só dá pra excluir se estiver vazia.`,
    editCard: "Editar card",
    deleteCard: "Excluir card",
    deleteCardTitle: "Excluir card?",
    deleteCardBody: (title: string) => `O card "${title}" será excluído.`,
    confirmDelete: "Excluir",
    cancel: "Cancelar",
    save: "Salvar",
    emptyColumn: "Nenhum card nesta coluna",
    openCardAriaLabel: (title: string) => `Abrir card ${title}`,
    boardAriaLabel: "Board kanban",
    columnAriaLabel: (name: string) => `Coluna ${name}`,
    columnHeaderAriaLabel: (name: string) => `Mover coluna ${name}`,
    toasts: {
      moveCardFailed: "Não foi possível mover o card. Ele voltou para onde estava.",
      reorderColumnsFailed: "Não foi possível reordenar as colunas. A ordem anterior foi mantida.",
      addColumnFailed: "Não foi possível criar a coluna.",
      renameColumnFailed: "Não foi possível renomear a coluna.",
      deleteColumnFailed: "Não foi possível excluir a coluna.",
      addCardFailed: "Não foi possível criar o card.",
      saveCardFailed: "Não foi possível salvar o card.",
      deleteCardFailed: "Não foi possível excluir o card.",
      reasonNotFound: "Esse item não existe mais no board."
    },
    errors: {
      columnNotFound: (id: string) => `Coluna não encontrada: ${id}.`,
      cardNotFound: (id: string) => `Card não encontrado: ${id}.`,
      columnNameInvalid: (max: number) => `O nome da coluna precisa ter de 1 a ${max} caracteres.`,
      cardTitleInvalid: (max: number) => `O título do card precisa ter de 1 a ${max} caracteres.`,
      descriptionInvalid: (max: number) => `A descrição passa de ${max} caracteres.`,
      columnNotEmpty: "Não dá para excluir uma coluna que ainda tem cards.",
      lastColumn: "Não dá para excluir a única coluna do board.",
      columnOrderInvalid: "columnIds precisa conter exatamente as colunas do board, sem repetir nem faltar.",
      invalidBody: (message: string) => `Requisição inválida: ${message}`
    }
  }
} as const;

export const GEMINI_RATE_LIMIT_USER_MESSAGE = ptBR.gemini.rateLimit;
export const GEMINI_UNAVAILABLE_USER_MESSAGE = ptBR.gemini.unavailable;
export const CRON_MANUAL_CONFIRMATION_PHRASE = ptBR.cron.manualConfirmation;
