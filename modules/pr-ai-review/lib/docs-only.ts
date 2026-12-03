const DOC_EXTENSION = /\.(md|mdx|markdown|rst|adoc|txt)$/i;

/**
 * A changed path counts as documentation when it lives under `.context/` or the
 * top-level `docs/` tree, or when the file itself is markdown-like.
 */
export function isDocsOnlyPath(filePath: string): boolean {
  const normalized = filePath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("\0")) {
    return false;
  }
  const segments = normalized.split("/");
  if (segments.includes(".context")) {
    return true;
  }
  if (segments[0] === "docs") {
    return true;
  }
  return DOC_EXTENSION.test(normalized);
}

/** True when every changed path is documentation. An empty diff is not. */
export function isDocsOnlyChange(paths: readonly string[]): boolean {
  return paths.length > 0 && paths.every(isDocsOnlyPath);
}

const DOCS_SKIP_STDOUT =
  /só docs|somente docs|só mexe em docs|só mexe em documenta|sem código de app|sem codigo de app/i;

/**
 * The agent used to finish without posting when the diff was docs-only.
 * That head must be eligible again so the app can approve it.
 */
export function isRetriableDocsSkip(run: {
  status: string;
  verdict: string | null;
  stdout: string | null;
}): boolean {
  return run.status === "succeeded" && !run.verdict && DOCS_SKIP_STDOUT.test(run.stdout ?? "");
}
