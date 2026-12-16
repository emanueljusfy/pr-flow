"use client";

import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ptBR } from "@/modules/messages/pt-BR";
import { cn } from "@/lib/utils";

const copy = ptBR.settings.repositories;

function normalizeLogin(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

type RepositoryAuthorsComboboxProps = {
  repository: string;
  value: string[] | null;
  suggestions: string[];
  disabled?: boolean;
  onChange: (next: string[] | null) => void;
};

export function RepositoryAuthorsCombobox({
  repository,
  value,
  suggestions,
  disabled = false,
  onChange
}: RepositoryAuthorsComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selected = useMemo(() => value ?? [], [value]);
  const isAny = value !== null && value.length === 0;
  const isOut = value === null;

  const filteredSuggestions = useMemo(() => {
    const needle = normalizeLogin(query);
    const pool = suggestions.filter((login) => !selected.includes(login));
    if (!needle) {
      return pool.slice(0, 12);
    }
    return pool.filter((login) => login.includes(needle)).slice(0, 12);
  }, [query, selected, suggestions]);

  const typedLogin = normalizeLogin(query);
  const canAddTyped =
    typedLogin.length > 0 &&
    typedLogin !== "*" &&
    !selected.includes(typedLogin) &&
    !filteredSuggestions.includes(typedLogin);

  function commit(next: string[] | null) {
    onChange(next);
    setQuery("");
  }

  function addLogin(login: string) {
    const normalized = normalizeLogin(login);
    if (!normalized) {
      return;
    }
    if (isAny || isOut) {
      commit([normalized]);
      return;
    }
    if (selected.includes(normalized)) {
      return;
    }
    commit([...selected, normalized]);
  }

  function removeLogin(login: string) {
    const next = selected.filter((item) => item !== login);
    commit(next.length === 0 ? null : next);
  }

  function triggerLabel() {
    if (isOut) {
      return copy.authorsOutLabel;
    }
    if (isAny) {
      return copy.authorsAnyLabel;
    }
    return selected.join(", ");
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (disabled) {
          return;
        }
        setOpen(next);
        if (!next) {
          setQuery("");
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={copy.authorsAriaLabel(repository)}
            className="h-auto min-h-8 w-full justify-between gap-2 px-2.5 py-1.5 text-left font-normal"
          />
        }
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {isOut || isAny ? (
            <span className={cn("truncate text-sm", isOut && "text-[var(--app-text-soft)]")}>
              {triggerLabel()}
            </span>
          ) : (
            selected.map((login) => (
              <span
                key={login}
                className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs"
              >
                <span className="truncate">{login}</span>
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={copy.authorsRemoveAria(login)}
                  className="rounded-sm text-[var(--app-text-muted)] hover:text-foreground"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    removeLogin(login);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.stopPropagation();
                      removeLogin(login);
                    }
                  }}
                >
                  <X className="size-3" />
                </span>
              </span>
            ))
          )}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2" sideOffset={4}>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={copy.authorsSearchPlaceholder}
          aria-label={copy.authorsSearchAriaLabel(repository)}
          autoComplete="off"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (canAddTyped) {
                addLogin(typedLogin);
              }
            }
          }}
        />
        <div className="mt-2 max-h-52 overflow-y-auto">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            onClick={() => commit([])}
          >
            <Check className={cn("size-3.5", isAny ? "opacity-100" : "opacity-0")} />
            {copy.authorsAnyLabel}
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            onClick={() => commit(null)}
          >
            <Check className={cn("size-3.5", isOut ? "opacity-100" : "opacity-0")} />
            {copy.authorsOutLabel}
          </button>
          {filteredSuggestions.length > 0 ? (
            <div className="mt-1 border-t border-[var(--app-border)] pt-1">
              {filteredSuggestions.map((login) => (
                <button
                  key={login}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-sm hover:bg-muted"
                  onClick={() => addLogin(login)}
                >
                  <Check
                    className={cn(
                      "size-3.5",
                      selected.includes(login) ? "opacity-100" : "opacity-0"
                    )}
                  />
                  {login}
                </button>
              ))}
            </div>
          ) : null}
          {canAddTyped ? (
            <button
              type="button"
              className="mt-1 flex w-full items-center gap-2 rounded-md border border-dashed border-[var(--app-border)] px-2 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => addLogin(typedLogin)}
            >
              {copy.authorsAddLogin(typedLogin)}
            </button>
          ) : null}
          {!canAddTyped && filteredSuggestions.length === 0 && typedLogin ? (
            <p className="px-2 py-1.5 text-xs text-[var(--app-text-soft)]">{copy.authorsSearchEmpty}</p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
