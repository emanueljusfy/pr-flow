"use client";

import { useState } from "react";
import { Copy, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import { CARE_FEEDBACK_MAX, careFeedbackPending } from "@/modules/pr-care/lib/domain";
import type { PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-item-card";

const copy = ptBR.prDecisions.manual;

function sentAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export type PrDecisionsManualHandlers = {
  onSendFeedback: (id: string, text: string) => Promise<boolean>;
  onPostReply: (id: string, text: string) => Promise<boolean>;
};

/**
 * What the owner does on a manual item: the step-by-step, a prompt for another agent, the place to
 * paste the result, and the reply drafted from that result to approve and post on the PR.
 */
export function PrDecisionsManual({
  item,
  locked,
  replyUrl,
  handlers
}: {
  item: PrDecisionsFormItem;
  locked: boolean;
  replyUrl: string | null;
  handlers: PrDecisionsManualHandlers;
}) {
  const [feedbackText, setFeedbackText] = useState("");
  const [draftText, setDraftText] = useState(item.draft?.text ?? "");
  const [busy, setBusy] = useState<"feedback" | "reply" | null>(null);

  const runbook = item.runbook ?? null;
  const analyzing = careFeedbackPending({ manual: item.manual, wait: item.wait, feedback: item.feedback ?? undefined, draft: item.draft ?? undefined });
  const answersFeedback = Boolean(item.feedback && item.draft && item.draft.feedbackAt === item.feedback.at);
  const readyDraft = answersFeedback && item.draft?.status === "ready";
  const missingDraft = answersFeedback && item.draft?.status === "missing";
  const disabled = locked || busy !== null;

  async function copyPrompt() {
    if (!item.handoffPrompt) {
      return;
    }
    try {
      await navigator.clipboard.writeText(item.handoffPrompt);
      toast.success(copy.copiedPrompt);
    } catch {
      toast.error(ptBR.prDecisions.copyFailed);
    }
  }

  async function sendFeedback() {
    const text = feedbackText.trim();
    if (!text) {
      return;
    }
    setBusy("feedback");
    const ok = await handlers.onSendFeedback(item.id, text);
    setBusy(null);
    if (ok) {
      setFeedbackText("");
    }
  }

  async function postReply() {
    const text = draftText.trim();
    if (!text) {
      return;
    }
    setBusy("reply");
    await handlers.onPostReply(item.id, text);
    setBusy(null);
  }

  return (
    <Surface variant="inset" className="flex flex-col gap-3.5 px-4 py-3.5" data-testid={`pr-decision-manual-${item.id}`}>
      {runbook ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">
            {copy.runbookTitle}
          </span>
          <p className="text-sm text-[var(--app-text)]">
            <span className="text-[var(--app-text-muted)]">{copy.goal}: </span>
            {runbook.goal}
          </p>
          <p className="text-sm text-[var(--app-text)]">
            <span className="text-[var(--app-text-muted)]">{copy.env}: </span>
            {ptBR.prCare.manual.handoff.envLabel[runbook.env]}
          </p>
          {runbook.steps.length > 0 ? (
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-[var(--app-text-soft)]">
              {runbook.steps.map((step, index) => (
                <li key={index}>
                  <code className="break-all font-mono text-xs">{step}</code>
                </li>
              ))}
            </ol>
          ) : null}
          {runbook.expected ? (
            <p className="text-sm text-[var(--app-text-soft)]">
              <span className="text-[var(--app-text-muted)]">{copy.expected}: </span>
              {runbook.expected}
            </p>
          ) : null}
          {runbook.feedbackAsk ? (
            <p className="text-sm text-[var(--app-text-soft)]">
              <span className="text-[var(--app-text-muted)]">{copy.sendBack}: </span>
              {runbook.feedbackAsk}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-[var(--app-text-muted)]">{copy.noRunbook}</p>
      )}

      {item.handoffPrompt ? (
        <div>
          <Button type="button" variant="outline" size="sm" aria-label={copy.copyPromptAriaLabel(item.id)} onClick={copyPrompt}>
            <Copy aria-hidden />
            {copy.copyPrompt}
          </Button>
        </div>
      ) : null}

      {item.feedback ? (
        <p className="text-xs text-[var(--app-text-muted)]">{copy.feedbackSentAt(sentAt(item.feedback.at))}</p>
      ) : null}

      {!locked ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`pr-decision-feedback-${item.id}`} className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">
            {copy.feedbackLabel}
          </label>
          <Textarea
            id={`pr-decision-feedback-${item.id}`}
            aria-label={copy.feedbackAria(item.id)}
            value={feedbackText}
            rows={4}
            maxLength={CARE_FEEDBACK_MAX}
            placeholder={copy.feedbackPlaceholder}
            disabled={disabled}
            onChange={(event) => setFeedbackText(event.target.value)}
          />
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={disabled || !feedbackText.trim()} onClick={sendFeedback}>
              {busy === "feedback" ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {copy.feedbackSend}
            </Button>
          </div>
        </div>
      ) : null}

      {analyzing ? (
        <p role="status" className="flex items-center gap-2 text-sm text-[var(--app-text-soft)]">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {copy.analyzing}
        </p>
      ) : null}

      {readyDraft ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--app-text-muted)]">{copy.draftLabel}</span>
          <Textarea
            aria-label={copy.draftAria(item.id)}
            value={draftText}
            rows={5}
            maxLength={CARE_FEEDBACK_MAX}
            disabled={disabled || Boolean(replyUrl)}
            onChange={(event) => setDraftText(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {replyUrl ? (
              <>
                <span className="text-sm text-[#86efac]">{copy.replyPosted}</span>
                <a href={replyUrl} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
                  {copy.replyLink}
                  <ExternalLink aria-hidden />
                </a>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                aria-label={copy.postReplyAriaLabel(item.id)}
                disabled={disabled || !draftText.trim()}
                onClick={postReply}
              >
                {busy === "reply" ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {copy.postReply}
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {missingDraft && item.draft ? (
        <p className="text-sm text-[var(--app-text-soft)]">
          <span className="font-medium text-[var(--app-text)]">{copy.draftMissing}: </span>
          {item.draft.text}
        </p>
      ) : null}
    </Surface>
  );
}
