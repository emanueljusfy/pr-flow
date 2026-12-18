"use client";

import { useState } from "react";
import { ExternalLink, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import type { CareDraft, CareFeedback, CareRunbook } from "@/modules/pr-care/lib/domain";
import {
  PrDecisionsManual,
  type PrDecisionsManualHandlers
} from "@/modules/pr-decisions/components/pr-decisions-manual";
import type { PrDecisionStatus } from "@/modules/pr-decisions/lib/pr-decisions-status";
import {
  PR_DECISION_TEXT_MAX,
  type PrDecisionAction
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions;
const chatCopy = ptBR.prDecisions.chat;

export type PrDecisionsChoice = PrDecisionAction | "none";

export type PrDecisionsHistoryEntry = { label: string; url: string; tone: "neutral" | "problem" | "ok" };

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
  title?: string | null;
  blocking?: boolean | null;
  requestedBy?: string | null;
  history?: PrDecisionsHistoryEntry[] | null;
  steps?: string[] | null;
  reply?: string | null;
  /** Step-by-step of a manual item (absent on decisions and on old state). */
  runbook?: CareRunbook | null;
  feedback?: CareFeedback | null;
  draft?: CareDraft | null;
  /** Prompt to hand the manual item to another agent; only for open manual items. */
  handoffPrompt?: string | null;
};

const CHOICES: Array<{ value: PrDecisionsChoice; label: string }> = [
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

const HISTORY_DOT: Record<PrDecisionsHistoryEntry["tone"], string> = {
  neutral: "bg-[var(--app-text-muted)]",
  problem: "bg-[#e25560]",
  ok: "bg-[#2ecf78]"
};

const linkClass = "inline-flex items-center gap-1 text-xs text-[var(--app-link)] hover:underline";

/** Headline of the card: the short title, else the one-line task, else the full text. */
export function prDecisionHeadline(item: PrDecisionsFormItem): string | null {
  const title = item.title?.trim();
  if (title) {
    return title;
  }
  // `task` always starts with a verb in the infinitive, so it reads fine capitalized.
  const task = item.task?.trim();
  if (task) {
    return task.charAt(0).toLocaleUpperCase("pt-BR") + task.slice(1);
  }
  return item.what?.trim() || null;
}

function Chip({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md bg-[var(--app-surface-inset)] px-2 py-0.5 text-xs text-[var(--app-text-muted)]",
        className
      )}
    >
      {children}
    </span>
  );
}

function statusText(item: PrDecisionsFormItem, choice: PrDecisionsChoice | undefined): string {
  if (!choice) {
    return item.manual ? copy.choiceStatus.pendingManual : copy.choiceStatus.pending;
  }
  return copy.choiceStatus[choice];
}

export function PrDecisionsItemCard({
  item,
  choice,
  text,
  locked,
  chatOpen,
  onChoose,
  onText,
  onOpenChat,
  manualHandlers,
  replyUrl
}: {
  item: PrDecisionsFormItem;
  choice: PrDecisionsChoice | undefined;
  text: string;
  /** The comment went out: nothing else can change. */
  locked: boolean;
  chatOpen: boolean;
  onChoose: (choice: PrDecisionsChoice) => void;
  onText: (text: string) => void;
  onOpenChat: () => void;
  manualHandlers?: PrDecisionsManualHandlers;
  /** Link of the reply posted from PR Flow for this item, once it went out. */
  replyUrl?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const headline = prDecisionHeadline(item);
  const context = item.what && item.what.trim() !== headline ? item.what : null;
  const open = item.status.state === "open";
  const actionable = open && !item.wait;
  const kind = item.wait ? "wait" : item.manual ? "manual" : "decision";
  // A runbook already lists the steps; the proposal keeps the text and the suggested reply.
  const steps = item.runbook ? [] : (item.steps?.filter((step) => step.trim()) ?? []);
  const hasProposal = steps.length > 0 || Boolean(item.proposal) || Boolean(item.reply);

  async function copyReply() {
    if (!item.reply) {
      return;
    }
    try {
      await navigator.clipboard.writeText(item.reply);
      setCopied(true);
    } catch {
      toast.error(copy.copyFailed);
    }
  }

  return (
    <Surface
      as="article"
      aria-labelledby={`pr-decision-${item.id}-title`}
      className={cn(
        "flex flex-col overflow-hidden p-0",
        actionable && item.blocking && !choice && "border-[rgba(226,85,96,0.35)]"
      )}
    >
      <div className="flex flex-col gap-3.5 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="shrink-0 rounded-md bg-[var(--app-surface-inset)] px-2 py-0.5 font-mono text-xs text-[var(--app-text-soft)]">
            {item.id}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 id={`pr-decision-${item.id}-title`} className="text-base font-semibold leading-snug text-[var(--app-text)]">
              {headline ?? <span className="font-normal text-[var(--app-text-muted)]">{copy.itemMissing}</span>}
            </h2>
            <div className="flex flex-wrap gap-2">
              {typeof item.blocking === "boolean" ? (
                <span className={cn("status-pill", item.blocking ? "status-changes" : "status-pending")}>
                  {item.blocking ? copy.blocking : copy.notBlocking}
                </span>
              ) : null}
              {item.requestedBy ? <Chip>{copy.requestedBy(item.requestedBy)}</Chip> : null}
              <Chip>{copy.kind[kind]}</Chip>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            {item.link ? (
              <a
                href={item.link}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-[var(--app-text-muted)]")}
              >
                {copy.thread}
                <ExternalLink aria-hidden />
              </a>
            ) : null}
            {actionable ? (
              <Button
                type="button"
                size="sm"
                variant={chatOpen ? "secondary" : "ghost"}
                aria-label={chatCopy.conversarAriaLabel(item.id)}
                aria-pressed={chatOpen}
                disabled={locked}
                onClick={onOpenChat}
              >
                <MessageSquare aria-hidden />
                {chatCopy.conversar}
              </Button>
            ) : null}
          </div>
        </div>

        {context ? <p className="text-sm text-[var(--app-text-soft)]">{context}</p> : null}

        {item.manual && actionable ? (
          <p className="text-xs text-[var(--app-text-muted)]">{copy.manualHint}</p>
        ) : null}

        {item.history && item.history.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs text-[var(--app-text-muted)]">{copy.historyLabel}</span>
            {item.history.map((entry) => (
              <a
                key={`${entry.url}-${entry.label}`}
                href={entry.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--app-border)] px-2 py-0.5 text-xs text-[var(--app-text-soft)] hover:border-[var(--app-border-strong)] hover:text-[var(--app-text)]"
              >
                <span aria-hidden className={cn("size-1.5 rounded-full", HISTORY_DOT[entry.tone])} />
                {entry.label}
              </a>
            ))}
          </div>
        ) : null}

        {item.manual && open && !item.wait && manualHandlers ? (
          <PrDecisionsManual
            key={`${item.draft?.at ?? ""}|${item.draft?.text ?? ""}`}
            item={item}
            locked={locked}
            replyUrl={replyUrl ?? null}
            handlers={manualHandlers}
          />
        ) : null}

        {hasProposal ? (
          <Surface variant="inset" className="flex flex-col gap-2.5 px-4 py-3.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">
              {copy.proposal}
            </span>
            {steps.length > 0 ? (
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-[var(--app-text-soft)]">
                {steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            ) : item.proposal ? (
              <p className="text-sm text-[var(--app-text-soft)]">{item.proposal}</p>
            ) : null}
            {item.reply ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--app-text-muted)]">{copy.suggestedReply}</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    aria-label={copy.copyReplyAriaLabel(item.id)}
                    onClick={copyReply}
                  >
                    {copied ? copy.copiedReply : copy.copyReply}
                  </Button>
                </div>
                <p className="rounded-md bg-[var(--app-surface)] px-3 py-2 text-sm text-[var(--app-text)]">
                  {item.reply}
                </p>
              </div>
            ) : null}
          </Surface>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 border-t border-[var(--app-border)] bg-[var(--app-surface-inset)] px-4 py-3 sm:px-5">
        {item.wait && open ? (
          <p className="text-sm text-[var(--app-text-muted)]" data-testid={`pr-decision-wait-${item.id}`}>
            {copy.waitHint}
          </p>
        ) : item.status.state === "decided" ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--app-text)]">
            <span className="font-medium">{copy.decidedLabel[item.status.action]}.</span>
            <span className="text-[var(--app-text-muted)]">{copy.decidedHint}</span>
            <a href={item.status.commentUrl} target="_blank" rel="noreferrer" className={linkClass}>
              {copy.commentLink}
              <ExternalLink className="size-3" aria-hidden />
            </a>
          </p>
        ) : item.status.state === "closed" ? (
          <p className="text-sm text-[var(--app-text-muted)]">{copy.closed}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span
                className={cn(
                  "text-sm",
                  choice === "accept" || choice === "done" || choice === "other"
                    ? "text-[#86efac]"
                    : choice === "reject"
                      ? "text-[#fda4af]"
                      : "text-[var(--app-text-muted)]"
                )}
              >
                {statusText(item, choice)}
              </span>
              <div
                role="group"
                aria-label={copy.actionsAriaLabel(item.id)}
                className="inline-flex flex-wrap gap-0.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-0.5"
              >
                {(item.manual ? MANUAL_CHOICES : CHOICES).map((option) => (
                  <Button
                    key={option.value}
                    size="sm"
                    variant={choice === option.value ? (option.value === "none" ? "secondary" : "default") : "ghost"}
                    aria-pressed={choice === option.value}
                    disabled={locked}
                    onClick={() => onChoose(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
            {choice === "other" ? (
              <Input
                value={text}
                maxLength={PR_DECISION_TEXT_MAX}
                placeholder={copy.otherPlaceholder}
                aria-label={copy.otherAriaLabel(item.id)}
                disabled={locked}
                onChange={(event) => onText(event.target.value)}
              />
            ) : null}
          </>
        )}
      </div>
    </Surface>
  );
}
