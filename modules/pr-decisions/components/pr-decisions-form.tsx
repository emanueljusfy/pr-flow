"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  PrDecisionsChatPanel,
  type PrDecisionsChatMessage
} from "@/modules/pr-decisions/components/pr-decisions-chat-panel";
import {
  PrDecisionsItemCard,
  type PrDecisionsChoice,
  type PrDecisionsFormItem
} from "@/modules/pr-decisions/components/pr-decisions-item-card";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import { withoutPrDecisionMarkers } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import { careFeedbackPending } from "@/modules/pr-care/lib/domain";
import type { PrDecision } from "@/modules/pr-decisions/lib/pr-decisions-validation";

export type { PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-item-card";

const copy = ptBR.prDecisions;

type PostedResult = { commentUrl: string | null; prUrl: string };

export function PrDecisionsForm({
  repo,
  pr,
  prUrl,
  prLabel,
  stateNotice,
  items
}: {
  repo: string;
  pr: number;
  prUrl: string;
  prLabel: string;
  stateNotice: string | null;
  items: PrDecisionsFormItem[];
}) {
  const [choices, setChoices] = useState<Record<string, PrDecisionsChoice>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [posted, setPosted] = useState<PostedResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chatItemId, setChatItemId] = useState<string | null>(null);
  const [chatById, setChatById] = useState<Record<string, PrDecisionsChatMessage[]>>({});
  const [replyUrls, setReplyUrls] = useState<Record<string, string>>({});
  const router = useRouter();

  const analyzing = useMemo(
    () =>
      items.some(
        (item) =>
          item.status.state === "open" &&
          careFeedbackPending({ manual: item.manual, wait: item.wait, feedback: item.feedback ?? undefined, draft: item.draft ?? undefined })
      ),
    [items]
  );

  // While a manual item waits for the routine to draft its reply, reload the page data every few seconds.
  useEffect(() => {
    if (!analyzing) {
      return;
    }
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [analyzing, router]);

  const openItems = useMemo(() => items.filter((item) => item.status.state === "open"), [items]);
  const actionableItems = useMemo(() => openItems.filter((item) => !item.wait), [openItems]);
  const acceptable = useMemo(() => actionableItems.filter((item) => !item.manual), [actionableItems]);
  const manuals = useMemo(() => actionableItems.filter((item) => item.manual), [actionableItems]);

  const chatItem = useMemo(
    () => (chatItemId ? actionableItems.find((item) => item.id === chatItemId) ?? null : null),
    [chatItemId, actionableItems]
  );

  const { decisions, missingText } = useMemo(() => {
    const list: PrDecision[] = [];
    const missing: string[] = [];
    for (const item of actionableItems) {
      const choice = choices[item.id] ?? "none";
      if (choice === "accept" || choice === "reject" || choice === "done") {
        list.push({ id: item.id, action: choice });
      } else if (choice === "other") {
        const text = (texts[item.id] ?? "").replace(/[\r\n]+/g, " ").trim();
        if (text) {
          list.push({ id: item.id, action: "other", text });
        } else {
          missing.push(item.id);
        }
      }
    }
    return { decisions: list, missingText: missing };
  }, [choices, actionableItems, texts]);

  const preview = withoutPrDecisionMarkers(buildPrDecisionComment(decisions, actionableItems));
  const canSubmit = !posted && !submitting && decisions.length > 0 && missingText.length === 0;
  const decidedCount = actionableItems.filter((item) => choices[item.id]).length;
  const progress = actionableItems.length > 0 ? Math.round((decidedCount / actionableItems.length) * 100) : 0;
  const markAllLabel =
    acceptable.length > 0 && manuals.length > 0
      ? copy.markAllMixed
      : manuals.length > 0
        ? copy.markAllDone
        : copy.acceptAll;

  async function sendFeedback(id: string, text: string): Promise<boolean> {
    const response = await fetch("/api/prs/care/actions/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo, pr, id, text, source: "owner" })
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      toast.error(payload.error ?? ptBR.prDecisions.manual.errors.feedback);
      return false;
    }
    toast.success(ptBR.prDecisions.manual.feedbackSent);
    router.refresh();
    return true;
  }

  async function postReply(id: string, text: string): Promise<boolean> {
    const response = await fetch("/api/prs/care/actions/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo, pr, id, text })
    });
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      replyUrl?: string | null;
      rereview?: string[];
      rereviewError?: string;
    };
    if (!response.ok) {
      toast.error(payload.error ?? ptBR.prDecisions.manual.errors.reply);
      return false;
    }
    if (payload.replyUrl) {
      setReplyUrls((current) => ({ ...current, [id]: payload.replyUrl as string }));
    }
    toast.success(ptBR.prDecisions.manual.replyPosted);
    if (payload.rereview && payload.rereview.length > 0) {
      toast.success(ptBR.prDecisions.manual.replyRequested(payload.rereview.join(", ")));
    }
    if (payload.rereviewError) {
      toast.error(ptBR.prDecisions.manual.replyRereviewFailed);
    }
    router.refresh();
    return true;
  }

  function choose(id: string, choice: PrDecisionsChoice) {
    setChoices((current) => ({ ...current, [id]: choice }));
  }

  function markAll() {
    setChoices((current) => ({
      ...current,
      ...Object.fromEntries(acceptable.map((item) => [item.id, "accept" as const])),
      ...Object.fromEntries(manuals.map((item) => [item.id, "done" as const]))
    }));
  }

  async function submit() {
    if (!canSubmit) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/prs/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo, pr, decisions })
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        commentUrl?: string | null;
        prUrl?: string;
      };
      if (!response.ok) {
        const message = payload.error ?? copy.errors.unexpected;
        setError(message);
        toast.error(message);
        return;
      }
      setPosted({ commentUrl: payload.commentUrl ?? null, prUrl: payload.prUrl ?? prUrl });
      toast.success(copy.posted);
    } catch {
      setError(copy.errors.network);
      toast.error(copy.errors.network);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <section aria-label={copy.title} className="flex min-w-0 flex-1 flex-col gap-4">
        {stateNotice ? <p className="text-xs text-[var(--app-text-muted)]">{stateNotice}</p> : null}

        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.id}>
              <PrDecisionsItemCard
                item={item}
                choice={choices[item.id]}
                text={texts[item.id] ?? ""}
                locked={Boolean(posted)}
                chatOpen={chatItemId === item.id}
                onChoose={(choice) => choose(item.id, choice)}
                onText={(text) => setTexts((current) => ({ ...current, [item.id]: text }))}
                onOpenChat={() => setChatItemId(item.id)}
                manualHandlers={{ onSendFeedback: sendFeedback, onPostReply: postReply }}
                replyUrl={replyUrls[item.id] ?? null}
              />
            </li>
          ))}
        </ul>

        {openItems.length === 0 ? (
          <Surface variant="dashed" className="p-4 text-sm text-[var(--app-text-muted)]">
            {copy.nothingOpen}
          </Surface>
        ) : null}
      </section>

      <aside className="flex w-full flex-col gap-4 lg:sticky lg:top-4 lg:w-80 xl:w-96">
        {chatItem ? (
          <div className="flex h-[28rem] overflow-hidden rounded-xl border border-[var(--app-border)] [&>*]:w-full [&>*]:border-l-0">
            <PrDecisionsChatPanel
              repo={repo}
              pr={pr}
              item={{
                id: chatItem.id,
                what: chatItem.what,
                proposal: chatItem.proposal,
                task: chatItem.task,
                manual: chatItem.manual,
                link: chatItem.link
              }}
              messages={chatById[chatItem.id] ?? []}
              onMessagesChange={(messages) => setChatById((current) => ({ ...current, [chatItem.id]: messages }))}
              onClose={() => setChatItemId(null)}
              onApplySuggestion={(action) => choose(chatItem.id, action)}
              disabled={Boolean(posted)}
            />
          </div>
        ) : null}

        <Surface className="flex flex-col gap-3 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--app-text)]">{copy.progressTitle}</h2>
            <span className="text-xs text-[var(--app-text-muted)]">
              {copy.progressCount(decidedCount, actionableItems.length)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={copy.progressTitle}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-1.5 overflow-hidden rounded-full bg-[var(--app-surface-inset)]"
          >
            <div className="h-full rounded-full bg-[var(--brand)] transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <Button
            variant="outline"
            onClick={markAll}
            disabled={Boolean(posted) || actionableItems.length === 0}
          >
            {markAllLabel}
          </Button>
        </Surface>

        {openItems.length > 0 ? (
          <Surface className="flex flex-col gap-3 p-4">
            <h2 className="text-sm font-semibold text-[var(--app-text)]">{copy.previewTitle}</h2>
            {preview ? (
              <pre
                aria-label={copy.previewTitle}
                className="panel-inset whitespace-pre-wrap break-words rounded-lg px-3 py-2.5 font-mono text-xs leading-relaxed text-[var(--app-text)]"
              >
                {preview}
              </pre>
            ) : (
              <p className="rounded-lg border border-dashed border-[var(--app-border)] px-3 py-5 text-center text-sm text-[var(--app-text-muted)]">
                {copy.previewEmpty}
              </p>
            )}
            {missingText.length > 0 ? (
              <p className="text-sm text-destructive">{copy.otherTextMissing(missingText.join(", "))}</p>
            ) : null}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            {posted ? (
              <div className="flex flex-col gap-2">
                <span className="text-sm text-[var(--app-text)]">
                  {posted.commentUrl ? copy.posted : copy.postedNoLink}
                </span>
                <div className="flex flex-wrap gap-2">
                  {posted.commentUrl ? (
                    <a
                      href={posted.commentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
                      {copy.commentLink}
                    </a>
                  ) : null}
                  <a
                    href={posted.prUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    {copy.prLink(prLabel)}
                  </a>
                </div>
              </div>
            ) : (
              <Button size="lg" onClick={submit} disabled={!canSubmit}>
                {submitting ? copy.submitting : copy.submit}
              </Button>
            )}
            <span className="text-xs text-[var(--app-text-muted)]">{copy.noneHint}</span>
          </Surface>
        ) : null}
      </aside>
    </div>
  );
}
