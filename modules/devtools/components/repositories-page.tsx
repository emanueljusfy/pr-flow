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
  enabled: boolean;
  lastAuthoredCommitAt: string | null;
};

const copy = ptBR.settings.repositories;

export function RepositoriesPage() {
  const [repositories, setRepositories] = useState<CatalogRepository[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);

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
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? copy.loadError);
      }

      setRepositories(payload.repositories ?? []);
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

  async function handleToggle(item: CatalogRepository, enabled: boolean) {
    setToggling(item.repository);

    try {
      const response = await fetch("/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: item.repository, enabled })
      });
      const payload = (await response.json()) as {
        repository?: CatalogRepository;
        error?: string;
      };

      if (!response.ok) {
        toast.error(payload.error ?? copy.toggleError);
        return;
      }

      toast.success(
        enabled ? copy.enabledToast(item.repository) : copy.disabledToast(item.repository)
      );
      await loadCatalog(debouncedSearch);
    } catch {
      toast.error(copy.toggleError);
    } finally {
      setToggling(null);
    }
  }

  const searching = debouncedSearch.length > 0;

  return (
    <div className="space-y-4">
      <Surface className="p-4">
        <p className="text-sm text-[var(--app-text-soft)]">{copy.help}</p>
      </Surface>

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
        <div className="space-y-2">
          {repositories.map((record) => (
            <Surface key={record.repository} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm text-[var(--app-text)]">{record.repository}</p>
                <p className="text-xs text-[var(--app-text-soft)]">
                  {copy.branchLabel(record.defaultBranch)}
                </p>
              </div>
              <Switch
                checked={record.enabled}
                disabled={toggling === record.repository}
                aria-label={copy.toggleAriaLabel(record.repository)}
                onCheckedChange={(checked) => {
                  void handleToggle(record, Boolean(checked));
                }}
              />
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}
