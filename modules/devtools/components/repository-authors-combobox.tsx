"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  repositoryUsersSearchResponseSchema,
  type RepositoryUser
} from "@/modules/settings/lib/repository-users-validation";
import { cn } from "@/lib/utils";

const copy = ptBR.settings.repositories;

const SEARCH_DEBOUNCE_MS = 250;
const MAX_OPTIONS = 12;

function normalizeLogin(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

type RemoteSearch = {
  /** Needle the result belongs to; a stale one is ignored while the next loads. */
  needle: string;
  users: RepositoryUser[];
  failed: boolean;
};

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

  const [remote, setRemote] = useState<RemoteSearch | null>(null);

  const typedLogin = normalizeLogin(query);
  const searchNeedle = open ? query.trim().replace(/^@/, "") : "";

  useEffect(() => {
    if (!searchNeedle) {
      return;
    }
    const controller = new AbortController();
    const handle = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ repository, q: searchNeedle });
        const response = await fetch(`/api/settings/repositories/authors?${params.toString()}`, {
          signal: controller.signal
        });
        const parsed = repositoryUsersSearchResponseSchema.safeParse(await response.json());
        if (!response.ok || !parsed.success) {
          setRemote({ needle: searchNeedle, users: [], failed: true });
          return;
        }
        setRemote({ needle: searchNeedle, users: parsed.data.users, failed: false });
      } catch {
        if (!controller.signal.aborted) {
          setRemote({ needle: searchNeedle, users: [], failed: true });
        }
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [repository, searchNeedle]);

  const remoteCurrent = remote !== null && remote.needle === searchNeedle ? remote : null;
  const searching = searchNeedle.length > 0 && remoteCurrent === null;
  const searchFailed = remoteCurrent?.failed ?? false;

  // Saved logins first (instant), then whatever GitHub found by login or name.
  const options = useMemo(() => {
    const merged = new Map<string, RepositoryUser>();
    for (const login of suggestions) {
      if (!typedLogin || login.includes(typedLogin)) {
        merged.set(login, { login, name: null });
      }
    }
    for (const user of remoteCurrent?.users ?? []) {
      merged.set(user.login, user);
    }
    return [...merged.values()]
      .filter((user) => !selected.includes(user.login))
      .slice(0, MAX_OPTIONS);
  }, [remoteCurrent, selected, suggestions, typedLogin]);

  const canAddTyped =
    typedLogin.length > 0 &&
    typedLogin !== "*" &&
    !selected.includes(typedLogin) &&
    !options.some((user) => user.login === typedLogin);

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
          {options.length > 0 ? (
            <div className="mt-1 border-t border-[var(--app-border)] pt-1">
              {options.map((user) => (
                <button
                  key={user.login}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => addLogin(user.login)}
                >
                  <span className="size-3.5 shrink-0" />
                  <span className="shrink-0 font-mono">{user.login}</span>
                  {user.name ? (
                    <span className="truncate text-xs text-[var(--app-text-soft)]">{user.name}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {searching ? (
            <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-[var(--app-text-soft)]">
              <Loader2 className="size-3 animate-spin" />
              {copy.authorsSearching}
            </p>
          ) : null}
          {searchFailed ? (
            <p className="px-2 py-1.5 text-xs text-[var(--app-text-soft)]">
              {copy.authorsSearchError}
            </p>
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
          {!canAddTyped && !searching && !searchFailed && options.length === 0 && typedLogin ? (
            <p className="px-2 py-1.5 text-xs text-[var(--app-text-soft)]">{copy.authorsSearchEmpty}</p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
