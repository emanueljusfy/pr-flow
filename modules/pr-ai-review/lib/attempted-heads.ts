import { isRetriableDocsSkip } from "@/modules/pr-ai-review/lib/docs-only";

/**
 * A silent skip on a head that moved past the last posted review gets one more
 * cycle. GitHub rewrites an old approval's commit id onto the new head, and the
 * agent reads that as "nothing was committed". A second silent skip closes the
 * head so a looping agent cannot run every cycle.
 */
export const MOVED_HEAD_SILENT_SKIP_LIMIT = 1;

export type FinishedHeadRun = {
  prUrl: string;
  headSha: string;
  status: string;
  verdict: string | null;
  stdout: string | null;
};

function prKey(prUrl: string): string {
  return prUrl.trim().replace(/\/+$/, "").toLowerCase();
}

function headKey(prUrl: string, headSha: string): string {
  return `${prKey(prUrl)}@${headSha.toLowerCase()}`;
}

/**
 * Heads that already have a finished attempt and must not be picked again.
 * Empty headSha rows are ignored. A docs-only skip stays open. A silent skip
 * stays open once when the only posted verdicts are on a different head.
 */
export function headsClosedByRuns(rows: FinishedHeadRun[]): Array<{ prUrl: string; headSha: string }> {
  const verdictHeadsByPr = new Map<string, Set<string>>();
  const silentSkipsByHead = new Map<string, number>();

  for (const row of rows) {
    if (row.headSha.length === 0) {
      continue;
    }
    if (row.verdict) {
      const key = prKey(row.prUrl);
      const heads = verdictHeadsByPr.get(key) ?? new Set<string>();
      heads.add(row.headSha.toLowerCase());
      verdictHeadsByPr.set(key, heads);
    }
    if (row.status === "succeeded" && !row.verdict && !isRetriableDocsSkip(row)) {
      const key = headKey(row.prUrl, row.headSha);
      silentSkipsByHead.set(key, (silentSkipsByHead.get(key) ?? 0) + 1);
    }
  }

  const closed = new Map<string, { prUrl: string; headSha: string }>();
  for (const row of rows) {
    if (row.headSha.length === 0 || isRetriableDocsSkip(row)) {
      continue;
    }
    if (isOpenMovedHeadSkip(row, verdictHeadsByPr, silentSkipsByHead)) {
      continue;
    }
    closed.set(headKey(row.prUrl, row.headSha), { prUrl: row.prUrl, headSha: row.headSha });
  }
  return [...closed.values()];
}

function isOpenMovedHeadSkip(
  row: FinishedHeadRun,
  verdictHeadsByPr: Map<string, Set<string>>,
  silentSkipsByHead: Map<string, number>
): boolean {
  if (row.status !== "succeeded" || row.verdict) {
    return false;
  }
  const verdicts = verdictHeadsByPr.get(prKey(row.prUrl));
  if (!verdicts || verdicts.size === 0 || verdicts.has(row.headSha.toLowerCase())) {
    return false;
  }
  const skips = silentSkipsByHead.get(headKey(row.prUrl, row.headSha)) ?? 0;
  return skips <= MOVED_HEAD_SILENT_SKIP_LIMIT;
}
