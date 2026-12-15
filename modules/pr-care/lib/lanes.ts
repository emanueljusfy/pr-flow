import type {
  CareJiraCard,
  CareLanePlan,
  CareLanePrLink,
  CarePr
} from "@/modules/pr-care/lib/domain";

const ORDER = ["Backlog", "TO-DO", "Executando", "Revisar", "Review/Deploy", "Aguardando Deploy", "Deploy", "Finalizado"];
const UNTOUCHABLE = ["BLOCK", "Finalizado"];
const IN_PROGRESS = ["Executando", "Revisar"];

/**
 * Where each card should be given its open PRs: all draft → Executando, any ready → Revisar.
 * A card only moves forward; blocked, finished or unknown lanes become warnings.
 */
export function planCareLanes(prs: readonly Pick<CarePr, "key" | "url" | "draft" | "ft">[], cards: readonly CareJiraCard[]): CareLanePlan {
  const byKey = new Map(cards.map((card) => [card.key, card]));
  const byFt = new Map<string, Array<Pick<CarePr, "key" | "url" | "draft" | "ft">>>();
  for (const pr of prs) {
    if (pr.ft) {
      byFt.set(pr.ft, [...(byFt.get(pr.ft) ?? []), pr]);
    }
  }

  const plan: CareLanePlan = { moves: [], warnings: [] };
  for (const [ft, ftPrs] of [...byFt.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const links: CareLanePrLink[] = ftPrs.map((pr) => ({ pr: pr.key, url: pr.url, draft: pr.draft }));
    const card = byKey.get(ft);
    if (!card) {
      plan.warnings.push({ ft, prs: links, reason: "card não encontrado no Jira" });
      continue;
    }
    const target = ftPrs.every((pr) => pr.draft) ? "Executando" : "Revisar";
    if (UNTOUCHABLE.includes(card.status)) {
      plan.warnings.push({ ft, status: card.status, prs: links, reason: `card em ${card.status} com PR aberto; não mexo` });
    } else if (!ORDER.includes(card.status)) {
      plan.warnings.push({
        ft,
        status: card.status,
        prs: links,
        reason: `raia ${card.status} fora do fluxo conhecido; não mexo`
      });
    } else if (ORDER.indexOf(card.status) < ORDER.indexOf(target)) {
      plan.moves.push({ ft, from: card.status, to: target, summary: card.summary, prs: links });
    }
  }

  for (const card of [...cards].sort((a, b) => a.key.localeCompare(b.key))) {
    if (byFt.has(card.key) || !card.mine || !IN_PROGRESS.includes(card.status)) {
      continue;
    }
    plan.warnings.push({
      ft: card.key,
      status: card.status,
      summary: card.summary,
      prs: [],
      reason:
        card.status === "Executando"
          ? "em Executando sem PR aberto"
          : "em Revisar sem PR aberto (PR já mergeado ou fechado?)"
    });
  }
  return plan;
}
