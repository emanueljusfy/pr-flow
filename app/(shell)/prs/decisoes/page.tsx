import { PageHeader } from "@/components/layout/page-header";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrDecisionsForm } from "@/modules/pr-decisions/components/pr-decisions-form";
import { loadPrDecisionsView } from "@/modules/pr-decisions/lib/pr-decisions-service";
import {
  PR_DECISIONS_OWNER,
  buildPrDecisionsPrUrl,
  prDecisionsPageQuerySchema
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function PrDecisionsRoutePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const parsed = prDecisionsPageQuerySchema.safeParse({
    repo: firstValue(params.repo) ?? "",
    pr: firstValue(params.pr) ?? "",
    ids: firstValue(params.ids) ?? ""
  });

  if (!parsed.success) {
    return (
      <div className="app-shell">
        <PageHeader title={copy.title} description={copy.description} />
        <Surface variant="dashed" className="p-4 text-sm text-[var(--app-text-muted)]">
          {copy.invalidQuery(parsed.error.issues[0]?.message ?? "")}
        </Surface>
      </div>
    );
  }

  const { repo, pr, ids } = parsed.data;
  const { lookup, statuses, checkError } = await loadPrDecisionsView({ repo, pr, ids });
  const itemsById = new Map(lookup.items.map((item) => [item.id, item]));
  const label = `${PR_DECISIONS_OWNER}/${repo}#${pr}`;

  return (
    <div className="app-shell">
      <PageHeader title={`${copy.title} · ${repo}#${pr}`} description={copy.description} />
      <PrDecisionsForm
        repo={repo}
        pr={pr}
        prUrl={buildPrDecisionsPrUrl(repo, pr)}
        prLabel={label}
        notices={[
          lookup.status === "missing" ? copy.stateMissing : lookup.status === "invalid" ? copy.stateInvalid : null,
          checkError ? copy.checkUnavailable(checkError) : null
        ].filter((notice): notice is string => notice !== null)}
        items={ids.map((id) => {
          const item = itemsById.get(id);
          const status = statuses.get(id) ?? { state: "open" as const };
          return {
            id,
            what: item?.o_que ?? null,
            proposal: item?.proposta ?? null,
            link: item?.link ?? null,
            status: status.state,
            answerUrl: status.state === "answered" ? status.commentUrl : null
          };
        })}
      />
    </div>
  );
}
