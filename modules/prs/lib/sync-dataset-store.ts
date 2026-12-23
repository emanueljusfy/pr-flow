import { PR_MONITOR_SYNC_UPDATED_EVENT } from "@/modules/prs/lib/pr-monitor-cache";

/** Ordered by strength: a request may join an in-flight one that is at least as strong. */
export type SyncRequestKind = "get" | "background" | "manual";

const REQUEST_STRENGTH: Record<SyncRequestKind, number> = { get: 0, background: 1, manual: 2 };

type SyncOk = { status: "ok"; fetchedAt: string; githubLogin: string; data: unknown[] };
type SyncStale = Omit<SyncOk, "status"> & { status: "stale"; message: string };
type SyncFailure = { status: "error" | "unauthenticated"; message: string };
type SyncResponse = SyncOk | SyncStale | SyncFailure;

export type SyncRequestResult<TResponse> =
  | { notModified: true }
  | { notModified?: false; ok: boolean; body: TResponse; etag: string | null };

export type SyncDatasetSnapshot<TResponse, TOk> = {
  /** What the pages render: last server answer, or a stale/error fallback after a failure. */
  response: TResponse | null;
  /** Last successful payload (also what is persisted in localStorage). */
  lastOk: TOk | null;
  loading: boolean;
  isFetching: boolean;
};

export type SyncRunOptions = {
  /** Silent runs never touch `loading`/`isFetching` and ignore failures. */
  silent?: boolean;
  failureMessage?: string;
  /** Runs before the request, inside the same in-flight slot (errors are ignored). */
  prepare?: () => Promise<unknown>;
};

type SyncDatasetConfig<TResponse, TOk> = {
  request: (kind: SyncRequestKind, etag: string | null) => Promise<SyncRequestResult<TResponse>>;
  loadCached: () => TOk | null;
  saveCached: (response: TOk) => void;
  loadFailureMessage: string;
  networkErrorMessage: string;
};

type Flight<TResponse> = {
  kind: SyncRequestKind;
  /** True once any non-silent caller takes part: failures then surface as stale/error. */
  loud: boolean;
  failureMessage: string;
  promise: Promise<TResponse | null>;
};

// Stores persist through the cache modules, which dispatch the sync event. While a store is
// the writer, every store ignores the event instead of re-reading its own localStorage blob.
let storeWriteDepth = 0;

/**
 * Client-side source of truth for one PR dataset: holds the last response, dedupes requests
 * and only notifies subscribers (and writes localStorage) when the payload really changed.
 */
export class SyncDatasetStore<TResponse extends SyncResponse, TOk extends TResponse & SyncOk> {
  private state: SyncDatasetSnapshot<TResponse, TOk>;
  private readonly serverState: SyncDatasetSnapshot<TResponse, TOk>;
  private readonly listeners = new Set<() => void>();
  private hydrated = false;
  private serialized: string | null = null;
  private etag: string | null = null;
  private flight: Flight<TResponse> | null = null;
  private revalidation: Promise<TResponse | null> | null = null;
  private loudRuns = 0;
  private lastSuccessAt = 0;
  private generation = 0;

  constructor(private readonly config: SyncDatasetConfig<TResponse, TOk>) {
    this.serverState = { response: null, lastOk: null, loading: true, isFetching: false };
    this.state = this.serverState;
  }

  getSnapshot = (): SyncDatasetSnapshot<TResponse, TOk> => {
    this.hydrate();
    return this.state;
  };

  getServerSnapshot = (): SyncDatasetSnapshot<TResponse, TOk> => this.serverState;

  subscribe = (listener: () => void): (() => void) => {
    this.hydrate();
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      window.addEventListener(PR_MONITOR_SYNC_UPDATED_EVENT, this.onExternalCacheWrite);
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        window.removeEventListener(PR_MONITOR_SYNC_UPDATED_EVENT, this.onExternalCacheWrite);
        // Nobody is watching: drop memory so the next subscriber starts from localStorage.
        this.reset();
      }
    };
  };

  /** Forgets in-memory state; results of requests still in flight are discarded. */
  reset(): void {
    this.generation += 1;
    this.hydrated = false;
    this.state = this.serverState;
    this.serialized = null;
    this.etag = null;
    this.flight = null;
    this.revalidation = null;
    this.loudRuns = 0;
    this.lastSuccessAt = 0;
  }

  /**
   * Starts from a snapshot read on the server (page props). Returns the stable snapshot to use
   * as the server/hydration value. On the client it replaces what the store holds unless the
   * store already has something newer (e.g. a page restored from the router cache). Nothing is
   * persisted here: the next successful request writes localStorage and fires the event.
   */
  seed(initial: TResponse): SyncDatasetSnapshot<TResponse, TOk> {
    const seededOk = initial.status === "ok" ? (initial as unknown as TOk) : null;
    const snapshot: SyncDatasetSnapshot<TResponse, TOk> = {
      response: initial,
      lastOk: seededOk,
      loading: false,
      isFetching: false
    };
    if (typeof window === "undefined") {
      return snapshot;
    }

    this.hydrate();
    const held = this.state.response;
    if (held !== null) {
      const heldAt = "fetchedAt" in held ? Date.parse(held.fetchedAt) : Number.NaN;
      const seedAt = "fetchedAt" in initial ? Date.parse(initial.fetchedAt) : Number.NaN;
      if (Number.isNaN(seedAt) || (!Number.isNaN(heldAt) && heldAt > seedAt)) {
        return snapshot;
      }
      if (JSON.stringify(held) === JSON.stringify(initial)) {
        return snapshot;
      }
    }

    this.etag = null;
    this.state = {
      ...this.state,
      response: initial,
      lastOk: seededOk ?? this.state.lastOk,
      loading: false
    };
    if (seededOk) {
      this.lastSuccessAt = Date.now();
    }
    if (this.listeners.size > 0) {
      // Called while a page renders: tell the other subscribers after the render finishes.
      const generation = this.generation;
      queueMicrotask(() => {
        if (generation === this.generation) {
          this.emit();
        }
      });
    }
    return snapshot;
  }

  /** Returns the held response when it was confirmed within `maxAgeMs`, else fetches silently. */
  async ensureFresh(maxAgeMs: number): Promise<TResponse | null> {
    this.hydrate();
    if (this.state.response && Date.now() - this.lastSuccessAt <= maxAgeMs) {
      return this.state.response;
    }
    return this.run("get", { silent: true });
  }

  /** Resolves once no request is in flight (right away when the store is idle). */
  async whenIdle(): Promise<void> {
    const generation = this.generation;
    while (this.flight && generation === this.generation) {
      await this.flight.promise;
    }
  }

  /**
   * Silent conditional GET that is guaranteed to start after this call. Used when the server
   * says the data changed: a request already in flight may have read the old data, so it is
   * waited out instead of joined. Calls made while one is waiting share it.
   */
  revalidate(): Promise<TResponse | null> {
    if (this.revalidation) {
      return this.revalidation;
    }
    if (!this.flight) {
      return this.run("get", { silent: true });
    }

    const generation = this.generation;
    const waitAndRun = async (): Promise<TResponse | null> => {
      await this.whenIdle();
      if (generation !== this.generation) {
        return null;
      }
      // Cleared before the request starts: a change reported while it runs queues another.
      this.revalidation = null;
      return this.run("get", { silent: true });
    };
    this.revalidation = waitAndRun();
    return this.revalidation;
  }

  async run(kind: SyncRequestKind, options: SyncRunOptions = {}): Promise<TResponse | null> {
    this.hydrate();
    const generation = this.generation;
    const loud = !options.silent;

    if (loud) {
      this.loudRuns += 1;
      this.setState({ isFetching: true, loading: this.state.lastOk === null });
    }

    try {
      return await this.joinOrStart(kind, options, loud);
    } finally {
      if (loud && generation === this.generation) {
        this.loudRuns -= 1;
        const stillLoud = this.loudRuns > 0;
        this.setState({ isFetching: stillLoud, loading: stillLoud && this.state.loading });
      }
    }
  }

  private async joinOrStart(
    kind: SyncRequestKind,
    options: SyncRunOptions,
    loud: boolean
  ): Promise<TResponse | null> {
    const generation = this.generation;

    while (this.flight) {
      const current = this.flight;
      if (!options.prepare && REQUEST_STRENGTH[current.kind] >= REQUEST_STRENGTH[kind]) {
        current.loud ||= loud;
        return current.promise;
      }
      await current.promise;
      if (generation !== this.generation) {
        return null;
      }
    }

    const flight: Flight<TResponse> = {
      kind,
      loud,
      failureMessage: options.failureMessage ?? this.config.loadFailureMessage,
      promise: Promise.resolve(null)
    };
    this.flight = flight;
    flight.promise = this.execute(flight, options.prepare).finally(() => {
      if (this.flight === flight) {
        this.flight = null;
      }
    });
    return flight.promise;
  }

  private async execute(
    flight: Flight<TResponse>,
    prepare: SyncRunOptions["prepare"]
  ): Promise<TResponse | null> {
    const generation = this.generation;

    try {
      if (prepare) {
        try {
          await prepare();
        } catch {
          // Still read the last known data when the preparation step fails.
        }
      }

      const result = await this.config.request(flight.kind, flight.kind === "get" ? this.etag : null);
      if (generation !== this.generation) {
        return null;
      }

      if (result.notModified) {
        this.lastSuccessAt = Date.now();
        return this.state.response;
      }

      if (!result.ok && !flight.loud) {
        return null;
      }

      const next = this.resolveResponse(result.ok, result.body, flight.failureMessage);
      if (result.ok) {
        this.lastSuccessAt = Date.now();
      }
      this.apply(next, result.ok ? result.etag : null);
      return next;
    } catch (error) {
      if (generation !== this.generation || !flight.loud) {
        return null;
      }

      const message = error instanceof Error ? error.message : this.config.networkErrorMessage;
      const next = this.failureResponse(message);
      this.apply(next, null);
      return next;
    }
  }

  private resolveResponse(ok: boolean, body: TResponse, failureMessage: string): TResponse {
    if (ok || body.status === "stale") {
      return body;
    }

    if (body.status === "error") {
      return this.staleFromLastOk(body.message) ?? body;
    }

    return this.failureResponse(failureMessage);
  }

  private failureResponse(message: string): TResponse {
    return this.staleFromLastOk(message) ?? ({ status: "error", message } as TResponse);
  }

  private staleFromLastOk(message: string): TResponse | null {
    const lastOk = this.state.lastOk;
    if (!lastOk) {
      return null;
    }

    return { ...lastOk, status: "stale", message } as unknown as TResponse;
  }

  /** The single write path: an identical payload changes nothing and notifies nobody. */
  private apply(next: TResponse, etag: string | null): void {
    this.etag = etag;

    const serialized = JSON.stringify(next);
    if (serialized === this.serialized) {
      return;
    }

    this.serialized = serialized;
    if (next.status === "ok") {
      const ok = next as unknown as TOk;
      this.state = { ...this.state, response: next, lastOk: ok };
      storeWriteDepth += 1;
      try {
        this.config.saveCached(ok);
      } finally {
        storeWriteDepth -= 1;
      }
    } else {
      this.state = { ...this.state, response: next };
    }
    this.emit();
  }

  private hydrate(): void {
    if (this.hydrated || typeof window === "undefined") {
      return;
    }

    this.hydrated = true;
    const cached = this.config.loadCached();
    this.serialized = cached ? JSON.stringify(cached) : null;
    this.state = { response: cached, lastOk: cached, loading: cached === null, isFetching: false };
  }

  /** Someone wrote the localStorage cache directly (e.g. the Slack share patch). */
  private onExternalCacheWrite = (): void => {
    if (storeWriteDepth > 0) {
      return;
    }

    const cached = this.config.loadCached();
    if (!cached) {
      return;
    }

    const serialized = JSON.stringify(cached);
    const current = this.state.response;
    if (current === null || current.status === "ok") {
      if (serialized === this.serialized) {
        return;
      }
      this.serialized = serialized;
      this.etag = null;
      this.state = { ...this.state, response: cached, lastOk: cached, loading: false };
    } else if (serialized !== JSON.stringify(this.state.lastOk)) {
      this.state = { ...this.state, lastOk: cached };
    } else {
      return;
    }
    this.emit();
  };

  private setState(patch: Pick<SyncDatasetSnapshot<TResponse, TOk>, "loading" | "isFetching">): void {
    if (this.state.loading === patch.loading && this.state.isFetching === patch.isFetching) {
      return;
    }

    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
