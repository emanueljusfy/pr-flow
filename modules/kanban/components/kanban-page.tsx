"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Columns3, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Surface } from "@/components/ui/surface";
import { Textarea } from "@/components/ui/textarea";
import { ptBR } from "@/modules/messages/pt-BR";
import { moveCardInBoard } from "@/modules/kanban/lib/card-move";
import { moveColumnIdToTargetIndex } from "@/modules/kanban/lib/column-order";
import { readKanbanFailureReason } from "@/modules/kanban/lib/mutation-failure";
import type { KanbanBoard, KanbanCard, KanbanColumn } from "@/modules/kanban/lib/kanban-service";

const COLUMN_MIME = "text/kanban-column";
const CARD_MIME = "text/kanban-card";

type LoadState = "loading" | "ready" | "error";

function newClientId(): string {
  return `kanban-${Math.random().toString(36).slice(2, 10)}`;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * Tells the user a board change did not go through. `response` is the rejected answer, when
 * there is one; a request that never got an answer shows the message alone.
 */
async function notifyFailure(message: string, response?: Response): Promise<void> {
  const description = response ? await readKanbanFailureReason(response) : undefined;
  toast.error(message, description ? { description } : undefined);
}

export function KanbanPage() {
  const clientIdRef = useRef(newClientId());
  const cardDraggedRef = useRef(false);
  /** Card moves sent and not answered yet; while > 0 the optimistic board wins over refetches. */
  const pendingCardMovesRef = useRef(0);
  /** Latest-wins guard for quiet board refetches. */
  const boardRefetchSeqRef = useRef(0);
  const [state, setState] = useState<LoadState>("loading");
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [draftColumnName, setDraftColumnName] = useState("");
  const [cardDrafts, setCardDrafts] = useState<Record<string, { title: string; description: string }>>({});
  const [editingCard, setEditingCard] = useState<KanbanCard | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [pendingDeleteColumn, setPendingDeleteColumn] = useState<KanbanColumn | null>(null);
  const [pendingDeleteCard, setPendingDeleteCard] = useState<KanbanCard | null>(null);
  const [renamingColumnId, setRenamingColumnId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const boardLabelId = useId();

  function openCardModal(card: KanbanCard) {
    setEditingCard(card);
    setEditTitle(card.title);
    setEditDescription(card.description);
  }

  const loadBoard = useCallback(async (options?: { showLoading?: boolean }) => {
    if (options?.showLoading) {
      setState("loading");
    }
    try {
      const response = await fetch("/api/kanban");
      if (!response.ok) {
        setState("error");
        return;
      }
      const body = (await response.json()) as { board: KanbanBoard };
      setBoard(body.board);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  /**
   * Refetches the board without touching the loading state. The answer is dropped when a newer
   * refetch started meanwhile or a card move is still in flight: such a snapshot may predate the
   * move and would make the card jump back. The last move to settle refetches again.
   */
  const loadBoardQuiet = useCallback(async () => {
    boardRefetchSeqRef.current += 1;
    const seq = boardRefetchSeqRef.current;
    try {
      const response = await fetch("/api/kanban");
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as { board: KanbanBoard };
      if (seq !== boardRefetchSeqRef.current || pendingCardMovesRef.current > 0) {
        return;
      }
      setBoard(body.board);
      setState("ready");
    } catch {
      // keep current view
    }
  }, []);

  useEffect(() => {
    const clientId = clientIdRef.current;
    // The server does not echo this client's own changes; `board` means someone else changed it.
    const source = new EventSource(`/api/kanban/events?clientId=${encodeURIComponent(clientId)}`);
    source.addEventListener("board", () => {
      void loadBoardQuiet();
    });
    return () => source.close();
  }, [loadBoardQuiet]);

  /** Sends a board change; on rejection or network failure shows `failureMessage` and returns false. */
  async function mutate(path: string, init: RequestInit, failureMessage: string): Promise<boolean> {
    let response: Response;
    try {
      response = await fetch(path, {
        ...init,
        headers: { "Content-Type": "application/json", ...(init.headers ?? {}) }
      });
    } catch {
      await notifyFailure(failureMessage);
      return false;
    }
    if (!response.ok) {
      await notifyFailure(failureMessage, response);
      return false;
    }
    if (response.status !== 204) {
      const body = (await readJson(response)) as
        | { board?: KanbanBoard; column?: KanbanColumn; card?: KanbanCard }
        | undefined;
      if (body?.board) {
        setBoard(body.board);
      } else {
        await loadBoardQuiet();
      }
    } else {
      await loadBoardQuiet();
    }
    return true;
  }

  async function handleAddColumn() {
    const name = draftColumnName.trim() || ptBR.kanban.addColumn;
    const ok = await mutate(
      "/api/kanban/columns",
      { method: "POST", body: JSON.stringify({ clientId: clientIdRef.current, name }) },
      ptBR.kanban.toasts.addColumnFailed
    );
    if (ok) {
      setDraftColumnName("");
    }
  }

  async function handleRenameColumn(columnId: string) {
    const name = renameValue.trim();
    if (!name) {
      return;
    }
    const ok = await mutate(
      `/api/kanban/columns/${columnId}`,
      { method: "PATCH", body: JSON.stringify({ clientId: clientIdRef.current, name }) },
      ptBR.kanban.toasts.renameColumnFailed
    );
    if (ok) {
      setRenamingColumnId(null);
    }
  }

  async function handleDeleteColumn() {
    if (!pendingDeleteColumn) {
      return;
    }
    await mutate(
      `/api/kanban/columns/${pendingDeleteColumn.id}?clientId=${encodeURIComponent(clientIdRef.current)}`,
      { method: "DELETE" },
      ptBR.kanban.toasts.deleteColumnFailed
    );
    setPendingDeleteColumn(null);
  }

  async function handleAddCard(columnId: string) {
    const draft = cardDrafts[columnId] ?? { title: "", description: "" };
    const title = draft.title.trim();
    if (!title) {
      return;
    }
    const ok = await mutate(
      "/api/kanban/cards",
      {
        method: "POST",
        body: JSON.stringify({
          clientId: clientIdRef.current,
          columnId,
          title,
          description: draft.description.trim() || undefined
        })
      },
      ptBR.kanban.toasts.addCardFailed
    );
    if (ok) {
      setCardDrafts((prev) => ({ ...prev, [columnId]: { title: "", description: "" } }));
    }
  }

  async function handleSaveCard() {
    if (!editingCard) {
      return;
    }
    const title = editTitle.trim();
    if (!title) {
      return;
    }
    const ok = await mutate(
      `/api/kanban/cards/${editingCard.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          clientId: clientIdRef.current,
          title,
          description: editDescription
        })
      },
      ptBR.kanban.toasts.saveCardFailed
    );
    if (ok) {
      setEditingCard(null);
    }
  }

  async function handleDeleteCard() {
    if (!pendingDeleteCard) {
      return;
    }
    await mutate(
      `/api/kanban/cards/${pendingDeleteCard.id}?clientId=${encodeURIComponent(clientIdRef.current)}`,
      { method: "DELETE" },
      ptBR.kanban.toasts.deleteCardFailed
    );
    setPendingDeleteCard(null);
  }

  async function handleDropCard(cardId: string, columnId: string, position: number) {
    if (!board) {
      return;
    }
    const optimistic = moveCardInBoard(board, cardId, columnId, position);
    if (!optimistic) {
      return;
    }
    const previous = board;
    setBoard(optimistic);
    pendingCardMovesRef.current += 1;
    let response: Response | undefined;
    try {
      response = await fetch(`/api/kanban/cards/${cardId}/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: clientIdRef.current, columnId, position })
      });
    } catch {
      response = undefined;
    } finally {
      pendingCardMovesRef.current -= 1;
    }
    if (!response?.ok) {
      // Roll back right away unless a later move was already stacked on top of this one.
      setBoard((current) => (current === optimistic ? previous : current));
      void notifyFailure(ptBR.kanban.toasts.moveCardFailed, response);
    }
    if (pendingCardMovesRef.current === 0) {
      // The move route answers with the card only; reconcile with the server's board.
      await loadBoardQuiet();
    }
  }

  async function handleDropColumn(draggedId: string, targetId: string) {
    if (!board) {
      return;
    }
    const currentIds = board.columns.map((column) => column.id);
    const nextIds = moveColumnIdToTargetIndex(currentIds, draggedId, targetId);
    if (!nextIds) {
      return;
    }
    const byId = new Map(board.columns.map((column) => [column.id, column]));
    const optimistic: KanbanBoard = {
      columns: nextIds.map((id, position) => {
        const column = byId.get(id)!;
        return { ...column, position };
      })
    };
    const previous = board;
    setBoard(optimistic);
    let response: Response | undefined;
    try {
      response = await fetch("/api/kanban/column-order", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: clientIdRef.current, columnIds: nextIds })
      });
    } catch {
      response = undefined;
    }
    if (!response?.ok) {
      // Roll back right away (the reload below may fail too) unless the board changed meanwhile.
      setBoard((current) => (current === optimistic ? previous : current));
      void notifyFailure(ptBR.kanban.toasts.reorderColumnsFailed, response);
      await loadBoardQuiet();
      return;
    }
    const body = (await readJson(response)) as { board?: KanbanBoard } | undefined;
    if (body?.board) {
      setBoard(body.board);
    } else {
      await loadBoardQuiet();
    }
  }

  if (state === "loading" && !board) {
    return (
      <Surface variant="dashed" className="flex flex-1 items-center justify-center p-6 text-sm text-[var(--app-text-muted)]">
        {ptBR.kanban.loading}
      </Surface>
    );
  }

  if (state === "error" && !board) {
    return (
      <Surface variant="dashed" className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
        <p className="text-sm text-[var(--app-text-muted)]">{ptBR.kanban.loadError}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadBoard({ showLoading: true })}>
          {ptBR.kanban.retry}
        </Button>
      </Surface>
    );
  }

  if (!board) {
    return null;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem] flex-1">
          <label className="mb-1 block text-xs text-[var(--app-text-muted)]" htmlFor={`${boardLabelId}-new-column`}>
            {ptBR.kanban.columnNameLabel}
          </label>
          <Input
            id={`${boardLabelId}-new-column`}
            value={draftColumnName}
            onChange={(event) => setDraftColumnName(event.target.value)}
            placeholder={ptBR.kanban.addColumn}
          />
        </div>
        <Button type="button" size="sm" onClick={() => void handleAddColumn()}>
          <Plus className="size-4" />
          {ptBR.kanban.addColumn}
        </Button>
      </div>

      <div
        className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2"
        role="region"
        aria-label={ptBR.kanban.boardAriaLabel}
      >
        {board.columns.map((column) => {
          const draft = cardDrafts[column.id] ?? { title: "", description: "" };
          const renaming = renamingColumnId === column.id;
          return (
            <Surface
              key={column.id}
              className="flex w-72 shrink-0 flex-col gap-2 p-3"
              aria-label={ptBR.kanban.columnAriaLabel(column.name)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const draggedColumnId = event.dataTransfer.getData(COLUMN_MIME);
                if (draggedColumnId) {
                  void handleDropColumn(draggedColumnId, column.id);
                  return;
                }
                const cardId = event.dataTransfer.getData(CARD_MIME);
                if (!cardId) {
                  return;
                }
                void handleDropCard(cardId, column.id, column.cards.length);
              }}
            >
              <div
                className={
                  renaming
                    ? "flex items-start gap-2"
                    : "flex cursor-grab items-start gap-2 active:cursor-grabbing"
                }
                draggable={!renaming}
                aria-label={ptBR.kanban.columnHeaderAriaLabel(column.name)}
                onDragStart={(event) => {
                  if (renaming) {
                    event.preventDefault();
                    return;
                  }
                  event.dataTransfer.setData(COLUMN_MIME, column.id);
                  event.dataTransfer.effectAllowed = "move";
                }}
              >
                <Columns3 className="mt-0.5 size-4 shrink-0 text-[var(--app-text-muted)]" />
                {renaming ? (
                  <Input
                    value={renameValue}
                    autoFocus
                    aria-label={ptBR.kanban.columnNameLabel}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onBlur={() => void handleRenameColumn(column.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleRenameColumn(column.id);
                      }
                      if (event.key === "Escape") {
                        setRenamingColumnId(null);
                      }
                    }}
                    className="h-8"
                  />
                ) : (
                  <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{column.name}</h2>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${ptBR.kanban.renameColumn} ${column.name}`}
                        onPointerDown={(event) => event.stopPropagation()}
                      />
                    }
                  >
                    <MoreHorizontal className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        setRenamingColumnId(column.id);
                        setRenameValue(column.name);
                      }}
                    >
                      {ptBR.kanban.renameColumn}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setPendingDeleteColumn(column)}>
                      {ptBR.kanban.deleteColumn}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="flex min-h-[8rem] flex-1 flex-col gap-2">
                {column.cards.length === 0 ? (
                  <p className="px-1 text-xs text-[var(--app-text-muted)]">{ptBR.kanban.emptyColumn}</p>
                ) : null}
                {column.cards.map((card, index) => (
                  <Surface
                    key={card.id}
                    variant="inset"
                    aria-label={ptBR.kanban.openCardAriaLabel(card.title)}
                    className="cursor-pointer p-2 active:cursor-grabbing"
                    draggable
                    onDragStart={(event) => {
                      cardDraggedRef.current = true;
                      event.dataTransfer.setData(CARD_MIME, card.id);
                      event.dataTransfer.setData("text/kanban-from-column", column.id);
                      event.dataTransfer.setData("text/kanban-from-index", String(index));
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const cardId = event.dataTransfer.getData(CARD_MIME);
                      if (!cardId) {
                        return;
                      }
                      void handleDropCard(cardId, column.id, index);
                    }}
                    onClick={() => {
                      if (cardDraggedRef.current) {
                        cardDraggedRef.current = false;
                        return;
                      }
                      openCardModal(card);
                    }}
                  >
                    <div className="flex items-start gap-1">
                      <p
                        className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--app-text)]"
                        title={card.title}
                      >
                        {card.title}
                      </p>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${ptBR.kanban.editCard} ${card.title}`}
                              onClick={(event) => event.stopPropagation()}
                              onPointerDown={(event) => event.stopPropagation()}
                            />
                          }
                        >
                          <MoreHorizontal className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openCardModal(card)}>
                            {ptBR.kanban.editCard}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setPendingDeleteCard(card)}>
                            {ptBR.kanban.deleteCard}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </Surface>
                ))}
              </div>

              <div className="flex flex-col gap-2 border-t border-[var(--app-border)] pt-2">
                <Input
                  value={draft.title}
                  aria-label={ptBR.kanban.cardTitleLabel}
                  placeholder={ptBR.kanban.cardTitleLabel}
                  onChange={(event) =>
                    setCardDrafts((prev) => ({
                      ...prev,
                      [column.id]: { ...draft, title: event.target.value }
                    }))
                  }
                />
                <Textarea
                  value={draft.description}
                  aria-label={ptBR.kanban.cardDescriptionLabel}
                  placeholder={ptBR.kanban.cardDescriptionLabel}
                  rows={2}
                  onChange={(event) =>
                    setCardDrafts((prev) => ({
                      ...prev,
                      [column.id]: { ...draft, description: event.target.value }
                    }))
                  }
                />
                <Button type="button" variant="outline" size="sm" onClick={() => void handleAddCard(column.id)}>
                  <Plus className="size-4" />
                  {ptBR.kanban.addCard}
                </Button>
              </div>
            </Surface>
          );
        })}
      </div>

      <Dialog open={Boolean(editingCard)} onOpenChange={(open) => !open && setEditingCard(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{ptBR.kanban.editCard}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input
              value={editTitle}
              aria-label={ptBR.kanban.cardTitleLabel}
              onChange={(event) => setEditTitle(event.target.value)}
            />
            <Textarea
              value={editDescription}
              aria-label={ptBR.kanban.cardDescriptionLabel}
              rows={8}
              onChange={(event) => setEditDescription(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditingCard(null)}>
              {ptBR.kanban.cancel}
            </Button>
            <Button type="button" onClick={() => void handleSaveCard()}>
              {ptBR.kanban.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(pendingDeleteColumn)}
        onOpenChange={(open) => !open && setPendingDeleteColumn(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ptBR.kanban.deleteColumnTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteColumn ? ptBR.kanban.deleteColumnBody(pendingDeleteColumn.name) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ptBR.kanban.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteColumn()}>
              {ptBR.kanban.confirmDelete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(pendingDeleteCard)} onOpenChange={(open) => !open && setPendingDeleteCard(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ptBR.kanban.deleteCardTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteCard ? ptBR.kanban.deleteCardBody(pendingDeleteCard.title) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ptBR.kanban.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteCard()}>{ptBR.kanban.confirmDelete}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
