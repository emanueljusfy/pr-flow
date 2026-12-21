/** Polling interval for updating the live agent activity phrase in the flowchart. */
export const CARE_AGENT_ACTIVITY_INTERVAL_MS = 3_000;

const MAX_BUFFER_CHARS = 8_000;
const MAX_PHRASE_CHARS = 72;

// Matches CSI / OSC ANSI escape sequences.
const ANSI_REGEX = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

const ACTIVITY_PATTERNS: ReadonlyArray<{ test: RegExp; label: string }> = [
  { test: /\bgit\s+(?:rebase|merge|cherry-pick)\b/i, label: "Resolvendo conflito / rebase" },
  { test: /\bgit\s+push\b/i, label: "Subindo alterações no PR" },
  { test: /\bgit\s+commit\b/i, label: "Fazendo commit" },
  { test: /\bgit\s+(?:worktree|checkout|switch|fetch|pull|status|diff|log)\b/i, label: "Conferindo branch e worktree" },
  { test: /\b(?:pytest|vitest|jest|npm\s+test|pnpm\s+test|yarn\s+test|go\s+test|cargo\s+test)\b/i, label: "Rodando testes" },
  { test: /\b(?:eslint|ruff|mypy|tsc|typecheck|npm\s+run\s+(?:lint|check|build))\b/i, label: "Rodando lint / typecheck" },
  { test: /\bgh\s+pr\s+(?:comment|review|edit|merge|ready)\b/i, label: "Atualizando PR no GitHub" },
  { test: /\bgh\s+(?:pr|api|run|issue)\b/i, label: "Consultando PR e CI no GitHub" },
  { test: /\b(?:getJiraIssue|searchJiraIssues|jira)\b/i, label: "Consultando card no Jira" },
  { test: /\b(?:fs_write|StrReplace|Write|Edit|editing|writing)\b/i, label: "Editando arquivos" },
  { test: /\b(?:fs_read|Read|Grep|Glob|reading|searching)\b/i, label: "Lendo arquivos do PR" },
  { test: /\[tool\]\s+Run\b|\b(?:execute_bash|run_command|Running\s+tool|Bash)\b/i, label: "Executando comando" }
];

const NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /^\[sandbox\]/i,
  /^\[tool\]\s+status:/i
];

/** Removes ANSI escape codes and normalizes carriage returns. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "").replace(/\r+/g, "\n");
}

function truncatePhrase(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= MAX_PHRASE_CHARS) {
    return clean;
  }
  return `${clean.slice(0, MAX_PHRASE_CHARS - 1).trimEnd()}…`;
}

function fileBasename(rawPath: string): string | null {
  const cleaned = rawPath.trim().replace(/^["'`]|["'`,;.)\]]+$/g, "");
  if (!cleaned) {
    return null;
  }
  const parts = cleaned.split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  return last && last.length <= 40 ? last : null;
}

function isNoiseLine(line: string): boolean {
  if (line.length < 3) {
    return true;
  }
  // Pure punctuation, borders, spinners, or raw JSON fragments
  if (/^[\s\-=_~─━│┃┌┐└┘├┤┬┴┼*•·.,:;!?()[\]{}<>|/\\]+$/.test(line)) {
    return true;
  }
  if (/^[{}\[\]",]+$/.test(line)) {
    return true;
  }
  return NOISE_PATTERNS.some((pattern) => pattern.test(line));
}

function matchPattern(text: string): string | null {
  for (const pattern of ACTIVITY_PATTERNS) {
    if (pattern.test.test(text)) {
      return pattern.label;
    }
  }
  return null;
}

/** Extracts a readable signal from Claude CLI `--output-format stream-json` lines. */
function summarizeStreamJsonLine(line: string): string | null {
  if (!line.startsWith("{")) {
    return null;
  }
  try {
    const parsed = JSON.parse(line) as {
      type?: string;
      message?: {
        content?: Array<{
          type?: string;
          name?: string;
          text?: string;
          input?: Record<string, unknown>;
        }>;
      };
    };
    if (parsed.type !== "assistant" || !Array.isArray(parsed.message?.content)) {
      return null;
    }
    const blocks = parsed.message.content;
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const block = blocks[i];
      if (!block) {
        continue;
      }
      if (block.type === "tool_use" && typeof block.name === "string") {
        const input = block.input ?? {};
        const cmd = typeof input.command === "string" ? input.command : "";
        if (cmd) {
          const matched = matchPattern(cmd);
          if (matched) {
            return matched;
          }
        }
        const rawPath =
          typeof input.file_path === "string"
            ? input.file_path
            : typeof input.path === "string"
              ? input.path
              : "";
        const base = rawPath ? fileBasename(rawPath) : null;
        if (/^(?:Edit|Write|StrReplace|fs_write)$/i.test(block.name)) {
          return base ? truncatePhrase(`Ajustando ${base}`) : "Editando arquivos";
        }
        if (/^(?:Read|Grep|Glob|fs_read)$/i.test(block.name)) {
          return base ? truncatePhrase(`Lendo ${base}`) : "Lendo arquivos do PR";
        }
        return matchPattern(block.name) ?? truncatePhrase(`Executando ${block.name}`);
      }
      if (block.type === "text" && typeof block.text === "string") {
        const firstLine = block.text
          .split("\n")
          .map((item) => item.trim())
          .find((item) => item.length >= 3 && !isNoiseLine(item));
        if (firstLine) {
          return truncatePhrase(firstLine);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Extracts a specific file action from kiro-cli `[tool] Edit/Write/Read <path>` lines. */
function summarizeKiroToolLine(line: string): string | null {
  const editMatch = line.match(/^\[tool\]\s+(?:Edit|Write|Modify|Create|Patch)\s+(.+)$/i);
  if (editMatch?.[1]) {
    const base = fileBasename(editMatch[1]);
    return base ? truncatePhrase(`Ajustando ${base}`) : "Editando arquivos";
  }
  const readMatch = line.match(/^\[tool\]\s+(?:Read|Search|Grep|Glob)\s+(.+)$/i);
  if (readMatch?.[1]) {
    const base = fileBasename(readMatch[1]);
    return base ? truncatePhrase(`Lendo ${base}`) : "Lendo arquivos do PR";
  }
  return null;
}

/**
 * Extracts a short, human-readable phrase describing what the agent is currently doing
 * from its recent stdout/stderr output. Returns null when there is no meaningful signal yet.
 */
export function summarizeCareAgentOutput(rawBuffer: string): string | null {
  const cleaned = stripAnsi(rawBuffer);
  const lines = cleaned
    .split("\n")
    .map((line) => line.replace(/^[>$#❯▸•\-*]+\s*/, "").trim())
    .filter((line) => !isNoiseLine(line));

  if (lines.length === 0) {
    return null;
  }

  // Check from most recent line backwards for structured JSONL, kiro tool lines, or known patterns.
  const recent = lines.slice(-16);
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const line = recent[i]!;
    if (line.startsWith("{")) {
      const fromJson = summarizeStreamJsonLine(line);
      if (fromJson) {
        return fromJson;
      }
      continue;
    }
    const fromKiro = summarizeKiroToolLine(line);
    if (fromKiro) {
      return fromKiro;
    }
    const matched = matchPattern(line);
    if (matched) {
      return matched;
    }
  }

  // Fallback to the most recent clean non-JSON readable line.
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const line = recent[i]!;
    if (!line.startsWith("{")) {
      return truncatePhrase(line);
    }
  }

  return null;
}

export type CareAgentActivityTracker = {
  push: (chunk: string) => void;
  flush: () => void;
  stop: () => void;
};

/**
 * Buffers agent output chunks, emits the first detected activity immediately,
 * and then emits updated short phrases on a fixed interval whenever the activity changes.
 */
export function createCareAgentActivityTracker(
  onActivity: (phrase: string) => void,
  intervalMs: number = CARE_AGENT_ACTIVITY_INTERVAL_MS
): CareAgentActivityTracker {
  let buffer = "";
  let lastEmitted: string | null = null;

  const flush = () => {
    const phrase = summarizeCareAgentOutput(buffer);
    if (phrase && phrase !== lastEmitted) {
      lastEmitted = phrase;
      onActivity(phrase);
    }
  };

  const timer = setInterval(flush, intervalMs);
  if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }

  return {
    push(chunk: string) {
      if (!chunk) {
        return;
      }
      buffer = (buffer + chunk).slice(-MAX_BUFFER_CHARS);
      if (lastEmitted === null) {
        flush();
      }
    },
    flush,
    stop() {
      clearInterval(timer);
    }
  };
}
