"use client";

import { useMemo, useState } from "react";
import { ExternalLink, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  PrDecisionsChatPanel,
  type PrDecisionsChatMessage
} from "@/modules/pr-decisions/components/pr-decisions-chat-panel";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import { withoutPrDecisionMarkers } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import type { PrDecisionStatus } from "@/modules/pr-decisions/lib/pr-decisions-status";
import {
  PR_DECISION_TEXT_MAX,
  type PrDecision,
  type PrDecisionAction
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions;
const chatCopy = ptBR.prDecisions.chat;

type Choice = PrDecisionAction | "none";

export type PrDecisionsFormItem = {
  id: string;
  what: string | null;
  proposal: string | null;
  task: string | null;
  /** Only the owner can do it: offers "done" in place of "accept". */
  manual: boolean;
  /** Waiting on someone/PR else: read-only, no actions. */
  wait: boolean;
  link: string | null;
  status: PrDecisionStatus;
};

type PostedResult = { commentUrl: string | null; prUrl: string };

const CHOICES: Array<{ value: Choice; label: string }> = [
  { value: "accept", label: copy.accept },
  { value: "reject", label: copy.reject },
  { value: "other", label: copy.other },
  { value: "none", label: copy.none }
];

const MANUAL_CHOICES: typeof CHOICES = [
  { value: "done", label: copy.done },
  { value: "reject", label: copy.reject },
  { value: "none", label: copy.none }
];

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
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [posted, setPosted] = useState<PostedResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chatItemId, setChatItemId] = useState<string | null>(null);
  const [chatById, setChatById] = useState<Record<string, PrDecisionsChatMessage[]>>({});

  const chatItem = useMemo(
    () => (chatItemId ? items.find((item) => item.id === chatItemId) ?? null : null),
    [chatItemId, items]
  );

  function canChat(item: PrDecisionsFormItem): boolean {
    return item.status.state === "open" && !item.wait;
  }

  const openItems = useMemo(() => items.filter((item) => item.status.state === "open"), [items]);
  const actionableItems = useMemo(() => openItems.filter((item) => !item.wait), [openItems]);

  const acceptable = useMemo(
    () => actionableItems.filter((item) => !item.manual),
    [actionableItems]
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

  function choose(id: string, choice: Choice) {
    setChoices((current) => ({ ...current, [id]: choice }));
  }

  function acceptAll() {
    setChoices((current) => ({
      ...current,
      ...Object.fromEntries(acceptable.map((item) => [item.id, "accept" as const]))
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
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <div className="flex min-w-0 max-w-3xl flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a
          href={prUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm text-[var(--app-link)] hover:underline"
        >
          {copy.prLink(prLabel)}
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
        <Button variant="outline" size="sm" onClick={acceptAll} disabled={Boolean(posted) || acceptable.length === 0}>
          {copy.acceptAll}
        </Button>
      </div>

      {stateNotice ? (
        <p className="text-xs text-[var(--app-text-muted)]">{stateNotice}</p>
      ) : null}

      <ul className="flex flex-col gap-3">
        {items.map((item) => {
          const choice = choices[item.id] ?? "none";
          return (
            <li key={item.id}>
              <Surface className="flex flex-col gap-3 p-4">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-semibold text-[var(--app-text)]">{item.id}</span>
                    {item.link ? (
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[var(--app-link)] hover:underline"
                      >
                        {copy.thread}
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : null}
                    {canChat(item) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={chatItemId === item.id ? "default" : "outline"}
                        aria-label={chatCopy.conversarAriaLabel(item.id)}
                        aria-pressed={chatItemId === item.id}
                        disabled={Boolean(posted)}
                        onClick={() => setChatItemId(item.id)}
                      >
                        <MessageSquare className="size-3.5" aria-hidden />
                        {chatCopy.conversar}
                      </Button>
                    ) : null}
                  </div>
                  {item.what ? (
                    <p className="text-sm text-[var(--app-text)]">{item.what}</p>
                  ) : (
                    <p className="text-sm text-[var(--app-text-muted)]">{copy.itemMissing}</p>
                  )}
                  {item.proposal ? (
                    <p className="text-sm text-[var(--app-text-muted)]">
                      <span className="font-medium">{copy.proposal}:</span> {item.proposal}
                    </p>
                  ) : null}
                  {item.manual && !item.wait ? (
                    <p className="text-xs text-[var(--app-text-muted)]">{copy.manualHint}</p>
                  ) : null}
                </div>

                {item.wait && item.status.state === "open" ? (
                  <p
                    className="text-sm text-[var(--app-text-muted)]"
                    data-testid={`pr-decision-wait-${item.id}`}
                  >
                    {copy.waitHint}
                  </p>
                ) : item.status.state === "decided" ? (
                  <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--app-text)]">
                    <span className="font-medium">{copy.decidedLabel[item.status.action]}.</span>
                    <span className="text-[var(--app-text-muted)]">{copy.decidedHint}</span>
                    <a
                      href={item.status.commentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--app-link)] hover:underline"
                    >
                      {copy.commentLink}
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  </p>
                ) : item.status.state === "closed" ? (
                  <p className="text-sm text-[var(--app-text-muted)]">{copy.closed}</p>
                ) : (
                  <div role="group" aria-label={copy.actionsAriaLabel(item.id)} className="flex flex-wrap gap-2">
                    {(item.manual ? MANUAL_CHOICES : CHOICES).map((option) => (
                      <Button
                        key={option.value}
                        size="sm"
                        variant={choice === option.value ? "default" : "outline"}
                        aria-pressed={choice === option.value}
                        disabled={Boolean(posted)}
                        onClick={() => choose(item.id, option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                )}

                {item.status.state === "open" && !item.wait && choice === "other" ? (
                  <Input
                    value={texts[item.id] ?? ""}
                    maxLength={PR_DECISION_TEXT_MAX}
                    placeholder={copy.otherPlaceholder}
                    aria-label={copy.otherAriaLabel(item.id)}
                    disabled={Boolean(posted)}
                    onChange={(event) =>
                      setTexts((current) => ({ ...current, [item.id]: event.target.value }))
                    }
                  />
                ) : null}
              </Surface>
            </li>
          );
        })}
      </ul>

      {openItems.length === 0 ? (
        <Surface variant="dashed" className="p-4 text-sm text-[var(--app-text-muted)]">
          {copy.nothingOpen}
        </Surface>
      ) : (
        <>
        <Surface variant="inset" className="flex flex-col gap-2 p-4">
          <h2 className="text-sm font-semibold text-[var(--app-text)]">{copy.previewTitle}</h2>
          {preview ? (
            <pre
              aria-label={copy.previewTitle}
              className="whitespace-pre-wrap break-words font-mono text-sm text-[var(--app-text)]"
            >
              {preview}
            </pre>
          ) : (
            <p className="text-sm text-[var(--app-text-muted)]">{copy.previewEmpty}</p>
          )}
          {missingText.length > 0 ? (
            <p className="text-sm text-destructive">{copy.otherTextMissing(missingText.join(", "))}</p>
          ) : null}
        </Surface>
  
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
  
        {posted ? (
          <Surface className="flex flex-wrap items-center gap-3 p-4">
            <span className="text-sm text-[var(--app-text)]">
              {posted.commentUrl ? copy.posted : copy.postedNoLink}
            </span>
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
          </Surface>
        ) : (
          <div>
            <Button onClick={submit} disabled={!canSubmit}>
              {submitting ? copy.submitting : copy.submit}
            </Button>
          </div>
        )}
        </>
      )}
      </div>

      {chatItem && canChat(chatItem) ? (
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
          onMessagesChange={(messages) =>
            setChatById((current) => ({ ...current, [chatItem.id]: messages }))
          }
          onClose={() => setChatItemId(null)}
          onApplySuggestion={(action) => choose(chatItem.id, action)}
          disabled={Boolean(posted)}
        />
      ) : null}
    </div>
  );
}
