import type {
  CareJiraCard,
  CareLaneOrphanEvidence,
  CareLanePlan,
  CareLanePrLink,
  CarePr
} from "@/modules/pr-care/lib/domain";

const ORDER = ["Backlog", "TO-DO", "Executando", "Revisar", "Review/Deploy", "Aguardando Deploy", "Deploy", "Finalizado"];
const UNTOUCHABLE = ["BLOCK", "Finalizado"];
const IN_PROGRESS = ["Executando", "Revisar"];

/** Mine cards in Executando/Revisar that have no open PR in this round. */
export function careOrphanMineFts(
  prs: readonly Pick<CarePr, "ft">[],
  cards: readonly CareJiraCard[]
): string[] {
  const openFts = new Set(prs.map((pr) => pr.ft).filter((ft): ft is string => Boolean(ft)));
  return [...cards]
    .filter((card) => card.mine && IN_PROGRESS.includes(card.status) && !openFts.has(card.key))
    .map((card) => card.key)
    .sort((a, b) => a.localeCompare(b));
}

function orphanWarningReason(
  status: string,
  evidence: CareLaneOrphanEvidence | undefined
): string {
  const closed = evidence?.closedUnmerged ?? [];
  if (closed.length > 0) {
    return `em ${status} sem PR aberto (achei PR fechado sem merge: ${closed.map((pr) => pr.pr).join(", ")})`;
  }
  return `em ${status} sem PR aberto (não achei PR aberto nem mergeado)`;
}

/**
 * Where each card should be given its open PRs: all draft → Executando, any ready → Revisar.
 * A card only moves forward; blocked, finished or unknown lanes become warnings.
 * Mine cards in Executando/Revisar with no open PR move to Finalizado when merged evidence exists.
 */
export function planCareLanes(
  prs: readonly Pick<CarePr, "key" | "url" | "draft" | "ft">[],
  cards: readonly CareJiraCard[],
  orphanEvidence: ReadonlyMap<string, CareLaneOrphanEvidence> = new Map()
): CareLanePlan {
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
    const evidence = orphanEvidence.get(card.key);
    const merged = evidence?.merged ?? [];
    if (merged.length > 0) {
      plan.moves.push({
        ft: card.key,
        from: card.status,
        to: "Finalizado",
        summary: card.summary,
        prs: merged
      });
      continue;
    }
    plan.warnings.push({
      ft: card.key,
      status: card.status,
      summary: card.summary,
      prs: [],
      reason: orphanWarningReason(card.status, evidence)
    });
  }
  return plan;
}
