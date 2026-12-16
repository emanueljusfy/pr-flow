"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Surface } from "@/components/ui/surface";
import { Switch } from "@/components/ui/switch";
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

function authorsToText(authors: string[] | null): string {
  if (authors == null) {
    return "";
  }
  if (authors.length === 0) {
    return "*";
  }
  return authors.join(", ");
}

/** Empty → null (out of IA). `*` alone → []. Otherwise login list. */
function parseAuthorsDraft(text: string): string[] | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed === "*") {
    return [];
  }
  return trimmed
    .split(/[\s,]+/)
    .map((login) => login.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

export function RepositoriesPage() {
  const [repositories, setRepositories] = useState<CatalogRepository[]>([]);
  const [cwd, setCwd] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [busyRepo, setBusyRepo] = useState<string | null>(null);
  const [authorsDraft, setAuthorsDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const loadCatalog = useCallback(async (query: string) => {
    setLoading(true);
    setLoadError(null);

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
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? copy.loadError);
      }

      const rows = payload.repositories ?? [];
      setRepositories(rows);
      setCwd(payload.cwd ?? "");
      setAuthorsDraft((prev) => {
        const next = { ...prev };
        for (const row of rows) {
          if (next[row.repository] === undefined) {
            next[row.repository] = authorsToText(row.reviewAuthors);
          }
        }
        return next;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : copy.loadError;
      setLoadError(message);
      setRepositories([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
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
      return payload.repository ?? null;
    } catch {
      toast.error(copy.toggleError);
      return null;
    } finally {
      setBusyRepo(null);
    }
  }

  async function handleAuthorsBlur(item: CatalogRepository) {
    const draft = authorsDraft[item.repository] ?? authorsToText(item.reviewAuthors);
    const nextAuthors = parseAuthorsDraft(draft);
    if (JSON.stringify(nextAuthors) === JSON.stringify(item.reviewAuthors)) {
      return;
    }

    await patchRepository(item.repository, { reviewAuthors: nextAuthors });
    setAuthorsDraft((prev) => ({
      ...prev,
      [item.repository]: authorsToText(nextAuthors)
    }));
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
          {copy.loading}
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
                    <Input
                      value={authorsDraft[record.repository] ?? authorsToText(record.reviewAuthors)}
                      placeholder={copy.authorsPlaceholder}
                      aria-label={copy.authorsAriaLabel(record.repository)}
                      disabled={busyRepo === record.repository}
                      onChange={(event) => {
                        const value = event.target.value;
                        setAuthorsDraft((prev) => ({ ...prev, [record.repository]: value }));
                      }}
                      onBlur={() => {
                        void handleAuthorsBlur(record);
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
