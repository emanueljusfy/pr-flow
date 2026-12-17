"use client";

import { Loader2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ptBR } from "@/modules/messages/pt-BR";
import { isCompatibleChatSuggestion } from "@/modules/pr-decisions/lib/pr-decisions-chat-suggestion";
import type { PrDecisionsChatSuggestionAction } from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";
import type { PrDecisionAction } from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions.chat;

export type PrDecisionsChatMessage = {
  role: "user" | "assistant";
  content: string;
  suggestion?: { action: PrDecisionsChatSuggestionAction };
};

export type PrDecisionsChatPanelItem = {
  id: string;
  what: string | null;
  proposal: string | null;
  task: string | null;
  manual: boolean;
  link: string | null;
};

function applyLabel(action: PrDecisionsChatSuggestionAction): string {
  if (action === "accept") {
    return copy.applyAccept;
  }
  if (action === "done") {
    return copy.applyDone;
  }
  return copy.applyReject;
}

export function PrDecisionsChatPanel({
  repo,
  pr,
  item,
  messages,
  onMessagesChange,
  onClose,
  onApplySuggestion,
  disabled
}: {
  repo: string;
  pr: number;
  item: PrDecisionsChatPanelItem;
  messages: PrDecisionsChatMessage[];
  onMessagesChange: (messages: PrDecisionsChatMessage[]) => void;
  onClose: () => void;
  onApplySuggestion: (action: PrDecisionAction) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const content = draft.trim();
    if (!content || sending || disabled) {
      return;
    }
    const nextMessages: PrDecisionsChatMessage[] = [...messages, { role: "user", content }];
    onMessagesChange(nextMessages);
    setDraft("");
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/prs/decisions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo,
          pr,
          decisionId: item.id,
          item: {
            id: item.id,
            what: item.what,
            proposal: item.proposal,
            task: item.task,
            manual: item.manual,
            link: item.link
          },
          messages: nextMessages.map((message) => ({ role: message.role, content: message.content }))
        })
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        reply?: string;
        suggestion?: { action?: PrDecisionsChatSuggestionAction };
      };
      if (!response.ok) {
        setError(payload.error ?? copy.errors.unexpected);
        return;
      }
      if (!payload.reply?.trim()) {
        setError(copy.errors.unexpected);
        return;
      }
      const suggestion =
        payload.suggestion?.action &&
        isCompatibleChatSuggestion(payload.suggestion.action, item.manual)
          ? { action: payload.suggestion.action }
          : undefined;
      onMessagesChange([
        ...nextMessages,
        { role: "assistant", content: payload.reply.trim(), suggestion }
      ]);
    } catch {
      setError(copy.errors.network);
    } finally {
      setSending(false);
    }
  }

  return (
    <aside
      aria-label={copy.panelAriaLabel}
      aria-busy={sending || undefined}
      className="flex min-h-0 w-full flex-col border-l border-[var(--app-border)] bg-[var(--app-surface)] md:w-[min(24rem,100%)]"
      data-testid="pr-decisions-chat-panel"
    >
      <header className="flex items-start justify-between gap-2 border-b border-[var(--app-border)] px-4 py-3">
        <h2 className="text-sm font-semibold text-[var(--app-text)]">{copy.panelTitle(item.id)}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={copy.closeAriaLabel}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 && !error ? (
          <p className="text-sm text-[var(--app-text-muted)]">{copy.emptyHint}</p>
        ) : null}
        {messages.map((message, index) => (
          <div
            key={`${message.role}-${index}`}
            className="flex flex-col gap-2"
            data-testid={`pr-decisions-chat-message-${message.role}-${index}`}
          >
            <p
              className={
                message.role === "user"
                  ? "rounded-md bg-[var(--brand-dim)] px-3 py-2 text-sm text-[var(--app-text)]"
                  : "rounded-md bg-[var(--app-surface-inset,transparent)] px-3 py-2 text-sm text-[var(--app-text)]"
              }
            >
              {message.content}
            </p>
            {message.role === "assistant" && message.suggestion ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(disabled)}
                onClick={() => onApplySuggestion(message.suggestion!.action)}
              >
                {applyLabel(message.suggestion.action)}
              </Button>
            ) : null}
          </div>
        ))}
        {error ? (
          <p className="text-sm text-destructive" data-testid="pr-decisions-chat-error">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--app-border)] px-4 py-3">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={copy.inputPlaceholder}
          aria-label={copy.inputAriaLabel}
          disabled={sending || Boolean(disabled)}
          rows={3}
          className="min-h-[4.5rem] resize-none"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          disabled={sending || Boolean(disabled) || !draft.trim()}
          onClick={() => void send()}
        >
          {sending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {copy.sending}
            </>
          ) : (
            copy.send
          )}
        </Button>
      </div>
    </aside>
  );
}
