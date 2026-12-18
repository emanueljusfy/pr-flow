import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import { buildManualHandoffPrompt } from "@/modules/pr-care/lib/manual-handoff";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";
import { loadPrDecisionsHeader, type PrDecisionsReview } from "@/modules/pr-decisions/lib/pr-decisions-header";
import { loadPrDecisionStatuses } from "@/modules/pr-decisions/lib/pr-decisions-service";
import {
  PR_DECISIONS_OWNER,
  buildPrDecisionsPrUrl,
  prDecisionsPageQuerySchema
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function reviewPill(review: PrDecisionsReview): { className: string; text: string } {
  switch (review.state) {
    case "approved":
      return { className: "status-approved", text: copy.review.approved(review.by.join(", ")) };
    case "changes_requested":
      return { className: "status-changes", text: copy.review.changesRequested(review.by.join(", ")) };
    case "pending_review":
      return { className: "status-pending", text: copy.review.pendingReview(review.by.join(", ")) };
    default:
      return { className: "status-none", text: copy.review.noReviewers };
  }
}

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
  const [{ lookup, statuses, commentsChecked }, header] = await Promise.all([
    loadPrDecisionStatuses({ repo, pr, ids }),
    loadPrDecisionsHeader(repo, pr)
  ]);
  const itemsById = new Map(lookup.items.map((item) => [item.id, item]));
  const label = `${PR_DECISIONS_OWNER}/${repo}#${pr}`;
  const prUrl = buildPrDecisionsPrUrl(repo, pr);
  const items: PrDecisionsFormItem[] = ids.map((id) => {
    const item = itemsById.get(id);
    return {
      id,
      what: item?.o_que ?? null,
      proposal: item?.proposta ?? null,
      task: item?.fazer ?? null,
      manual: item?.manual ?? false,
      wait: item?.wait ?? false,
      link: item?.link ?? null,
      status: statuses[id] ?? { state: "open" },
      title: item?.title ?? null,
      blocking: item?.blocking ?? null,
      requestedBy: item?.requestedBy ?? null,
      history: item?.history ?? null,
      steps: item?.steps ?? null,
      reply: item?.reply ?? null,
      runbook: item?.runbook ?? null,
      feedback: item?.feedback ?? null,
      draft: item?.draft ?? null,
      handoffPrompt:
        item?.manual && !item.wait
          ? buildManualHandoffPrompt({
              repo,
              pr,
              prUrl,
              item: {
                id,
                what: item.o_que ?? "",
                task: item.fazer ?? undefined,
                link: item.link ?? undefined,
                requestedBy: item.requestedBy ?? undefined,
                runbook: item.runbook ?? undefined
              }
            })
          : null
    };
  });
  const pending = items.filter((item) => item.status.state === "open" && !item.wait).length;
  const pill = header.review ? reviewPill(header.review) : null;

  return (
    <div className="app-shell">
      <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-2 text-sm text-[var(--app-text-muted)]">
        <Link href="/prs/cuidar" className="hover:text-[var(--app-text)]">
          {copy.breadcrumb}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-[var(--app-text)]">
          {repo}#{pr}
        </span>
      </nav>
      <PageHeader
        className="mb-2"
        title={`${header.title ?? `${copy.title} · ${repo}#${pr}`} · ${copy.pendingCount(pending)}`}
        description={copy.description}
        actions={
          <a
            href={prUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            {copy.openOnGithub}
            <ExternalLink aria-hidden />
          </a>
        }
      />
      {pill || header.sha ? (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {pill ? <span className={cn("status-pill", pill.className)}>{pill.text}</span> : null}
          {header.sha ? (
            <span
              aria-label={copy.shaAriaLabel(header.sha.slice(0, 8))}
              className="rounded-md bg-[var(--app-surface-inset)] px-2 py-0.5 font-mono text-xs text-[var(--app-text-soft)]"
            >
              {header.sha.slice(0, 8)}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="mb-4" />
      )}
      <PrDecisionsForm
        repo={repo}
        pr={pr}
        prUrl={prUrl}
        prLabel={label}
        stateNotice={
          lookup.status === "missing"
            ? copy.stateMissing
            : lookup.status === "invalid"
              ? copy.stateInvalid
              : commentsChecked
                ? null
                : copy.commentsUnchecked
        }
        items={items}
      />
    </div>
  );
}
