"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Surface } from "@/components/ui/surface";
import { Switch } from "@/components/ui/switch";
import { RepositoryAuthorsCombobox } from "@/modules/devtools/components/repository-authors-combobox";
import { ptBR } from "@/modules/messages/pt-BR";

type CatalogRepository = {
  repository: string;
  defaultBranch: string;
  monitorEnabled: boolean;
  careEnabled: boolean;
  reviewAuthors: string[] | null;
  lastAuthoredCommitAt: string | null;
};

const copy = ptBR.settings.repositories;

export function RepositoriesPage() {
  const [repositories, setRepositories] = useState<CatalogRepository[]>([]);
  const [authorSuggestions, setAuthorSuggestions] = useState<string[]>([]);
  const [cwd, setCwd] = useState("");
  const [initialLoading, setInitialLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [busyRepo, setBusyRepo] = useState<string | null>(null);
  const configuredLoadedRef = useRef(false);
  const configuredCacheRef = useRef<CatalogRepository[]>([]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const loadCatalog = useCallback(async (query: string, options?: { applyToView?: boolean }) => {
    const searching = query.length > 0;
    const applyToView = options?.applyToView ?? true;
    if (applyToView) {
      if (searching) {
        setSearchLoading(true);
      } else if (!configuredLoadedRef.current) {
        setInitialLoading(true);
      }
      setLoadError(null);
    }

    try {
      const params = new URLSearchParams();
      if (query) {
        params.set("q", query);
      }
      const suffix = params.toString() ? `?${params.toString()}` : "";
      const response = await fetch(`/api/settings/repositories${suffix}`);
      const payload = (await response.json()) as {
        repositories?: CatalogRepository[];
        cwd?: string | null;
        authorSuggestions?: string[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? copy.loadError);
      }

      const rows = payload.repositories ?? [];
      if (applyToView) {
        setRepositories(rows);
        setCwd(payload.cwd ?? "");
      } else if (payload.cwd !== undefined) {
        setCwd(payload.cwd ?? "");
      }
      if (payload.authorSuggestions) {
        setAuthorSuggestions(payload.authorSuggestions);
      }
      if (!searching) {
        configuredCacheRef.current = rows;
        configuredLoadedRef.current = true;
      }
    } catch (error) {
      if (!applyToView) {
        return;
      }
      const message = error instanceof Error ? error.message : copy.loadError;
      setLoadError(message);
      if (searching) {
        setRepositories([]);
      }
    } finally {
      if (applyToView) {
        setSearchLoading(false);
        setInitialLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!debouncedSearch) {
      if (configuredLoadedRef.current) {
        // Show configured repos immediately; refresh from DB in the background.
        queueMicrotask(() => {
          setSearchLoading(false);
          setRepositories(configuredCacheRef.current);
          setLoadError(null);
        });
        void loadCatalog("", { applyToView: true });
        return;
      }
      void loadCatalog("");
      return;
    }
    void loadCatalog(debouncedSearch);
  }, [debouncedSearch, loadCatalog]);

  async function patchRepository(
    repository: string,
    body: Record<string, unknown>
  ): Promise<CatalogRepository | null> {
    setBusyRepo(repository);
    try {
      const response = await fetch("/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository, ...body })
      });
      const payload = (await response.json()) as {
        repository?: CatalogRepository;
        error?: string;
      };

      if (!response.ok) {
        toast.error(payload.error ?? copy.toggleError);
        return null;
      }

      toast.success(copy.savedToast(repository));
      await loadCatalog(debouncedSearch);
      if (debouncedSearch) {
        // Keep configured cache in sync for when the user clears search.
        void loadCatalog("", { applyToView: false });
      }
      return payload.repository ?? null;
    } catch {
      toast.error(copy.toggleError);
      return null;
    } finally {
      setBusyRepo(null);
    }
  }

  async function handleAuthorsChange(item: CatalogRepository, nextAuthors: string[] | null) {
    if (JSON.stringify(nextAuthors) === JSON.stringify(item.reviewAuthors)) {
      return;
    }
    await patchRepository(item.repository, { reviewAuthors: nextAuthors });
  }

  async function handleCwdBlur() {
    const next = cwd.trim() || null;
    try {
      const response = await fetch("/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: next })
      });
      const payload = (await response.json()) as { cwd?: string | null; error?: string };
      if (!response.ok) {
        toast.error(payload.error ?? copy.toggleError);
        return;
      }
      setCwd(payload.cwd ?? "");
      toast.success(copy.cwdSaved);
    } catch {
      toast.error(copy.toggleError);
    }
  }

  const searching = debouncedSearch.length > 0;
  const loading = searching ? searchLoading : initialLoading;

  return (
    <div className="space-y-4">
      <Surface className="p-4">
        <p className="text-sm text-[var(--app-text-soft)]">{copy.help}</p>
      </Surface>

      <label className="block text-xs text-[var(--app-text-muted)]">
        {copy.cwdLabel}
        <Input
          className="mt-1"
          value={cwd}
          onChange={(event) => setCwd(event.target.value)}
          onBlur={() => {
            void handleCwdBlur();
          }}
          placeholder={copy.cwdPlaceholder}
          aria-label={copy.cwdAriaLabel}
          autoComplete="off"
        />
      </label>

      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={copy.searchPlaceholder}
        aria-label={copy.searchAriaLabel}
        autoComplete="off"
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[var(--app-text-soft)]">
          <Loader2 className="size-4 animate-spin" />
          {searching ? copy.searching : copy.loading}
        </div>
      ) : loadError ? (
        <Surface className="border-destructive/40 p-4 text-sm text-destructive">{loadError}</Surface>
      ) : repositories.length === 0 ? (
        <Surface className="p-4 text-sm text-[var(--app-text-soft)]">
          {searching ? copy.searchEmpty : copy.empty}
        </Surface>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--app-border)] text-left text-xs text-[var(--app-text-muted)]">
                <th className="px-2 py-2 font-medium">{copy.columnRepo}</th>
                <th className="px-2 py-2 font-medium">{copy.columnCare}</th>
                <th className="px-2 py-2 font-medium">{copy.columnMonitor}</th>
                <th className="px-2 py-2 font-medium">{copy.columnAuthors}</th>
              </tr>
            </thead>
            <tbody>
              {repositories.map((record) => (
                <tr key={record.repository} className="border-b border-[var(--app-border)]/60">
                  <td className="px-2 py-3 align-top">
                    <p className="font-mono text-[var(--app-text)]">{record.repository}</p>
                    <p className="text-xs text-[var(--app-text-soft)]">
                      {copy.branchLabel(record.defaultBranch)}
                    </p>
                  </td>
                  <td className="px-2 py-3 align-middle">
                    <Switch
                      checked={record.careEnabled}
                      disabled={busyRepo === record.repository}
                      aria-label={copy.careAriaLabel(record.repository)}
                      onCheckedChange={(checked) => {
                        void patchRepository(record.repository, { careEnabled: Boolean(checked) });
                      }}
                    />
                  </td>
                  <td className="px-2 py-3 align-middle">
                    <Switch
                      checked={record.monitorEnabled}
                      disabled={busyRepo === record.repository}
                      aria-label={copy.monitorAriaLabel(record.repository)}
                      onCheckedChange={(checked) => {
                        void patchRepository(record.repository, {
                          monitorEnabled: Boolean(checked)
                        });
                      }}
                    />
                  </td>
                  <td className="px-2 py-3 align-middle">
                    <RepositoryAuthorsCombobox
                      repository={record.repository}
                      value={record.reviewAuthors}
                      suggestions={authorSuggestions}
                      disabled={busyRepo === record.repository}
                      onChange={(next) => {
                        void handleAuthorsChange(record, next);
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-[var(--app-text-soft)]">{copy.authorsHint}</p>
        </div>
      )}
    </div>
  );
}
