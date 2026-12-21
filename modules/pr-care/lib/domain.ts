export const CARE_CONFIG_ID = "default";
export const CARE_ORG = "jusfy";
export const CARE_EPIC_KEY = "FT-3866";
export const CARE_GDC_REVIEWER = "leocaldeirajusfy";
export const CARE_JUSTRACKER_REVIEWERS = [
  "felipegmotta",
  "cavanus",
  "leocaldeirajusfy",
  "davi-graciano-costa",
  "marcosmoraes-glitch"
] as const;
/** Comments the routine posts as the PR author end with this text. */
export const CARE_SIGNATURE = "Resposta da rotina de PRs do Emanuel";
export const CARE_MERGE_CHANNEL = "C0CCCPC3ALV";
export const CARE_REMINDER_HOUR = 9;
export const CARE_TIMEZONE = "America/Sao_Paulo";
/**
 * Jira has two statuses both named "Revisar" (10018 in-progress, 10239 done-category).
 * JQL `status in (Revisar)` only matches one of them — list both ids plus Executando.
 */
export const CARE_MINE_STATUS_JQL = "status in (Executando, 10018, 10239)";
/** Prefer this statusCategory.key when several transitions share the same destination name. */
export const CARE_PREFERRED_STATUS_CATEGORY = "indeterminate";
export const CARE_CHANNEL_REREAD_MS = 30 * 60_000;
export const CARE_CHANNEL_LOOKBACK_MS = 14 * 86_400_000;
/**
 * Running rounds younger than this are left alone when reclaiming orphans.
 * Avoids a second process (or HMR) killing a live round and starting another —
 * that was posting "Mergeada" and DMs twice.
 */
export const CARE_ORPHAN_GRACE_MS = 15 * 60_000;
export const CARE_AGENT_TIMEOUT_MS = 50 * 60_000;
/** Clear stale `applying` claims after the agent wall clock plus a grace window. */
export const CARE_APPLYING_STALE_MS = CARE_AGENT_TIMEOUT_MS + 5 * 60_000;
export const CARE_AGENT_CONCURRENCY = 5;
export const CARE_AGENT_CONCURRENCY_PRESETS = [1, 2, 3, 4, 5, 8, 10] as const;
export const CARE_INTERVAL_PRESETS = [5, 10, 15, 30, 60] as const;

export type CareModelOption = { id: string; label: string };

export const CARE_AGENT_MODELS: Record<string, readonly CareModelOption[]> = {
  claude: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "opus", label: "Opus (mais recente)" },
    { id: "sonnet", label: "Sonnet (mais recente)" },
    { id: "haiku", label: "Haiku (mais recente)" }
  ],
  kiro: [
    { id: "auto", label: "Auto" },
    { id: "claude-opus-5.5", label: "Claude Opus 5.5" },
    { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5.5", label: "Claude Haiku 5.5" }
  ]
};

export function careModelsForAgent(agentId: string): readonly CareModelOption[] {
  return CARE_AGENT_MODELS[agentId] ?? [];
}

export function defaultCareModelForAgent(agentId: string, currentModel?: string): string {
  const options = careModelsForAgent(agentId);
  if (currentModel && options.some((option) => option.id === currentModel)) {
    return currentModel;
  }
  if (currentModel) {
    const normalized =
      agentId === "kiro"
        ? currentModel.replace(/(\d)-(\d)$/, "$1.$2")
        : currentModel.replace(/(\d)\.(\d)$/, "$1-$2");
    if (options.some((option) => option.id === normalized)) {
      return normalized;
    }
  }
  return options[0]?.id ?? currentModel ?? "claude-sonnet-5-5";
}
/** Rounds history drawer page size. */
export const CARE_ROUNDS_PAGE_SIZE = 10;
export const CARE_SLACK_MESSAGE_MAX = 4000;
/** Keep a merged PR card on the care dash for this long after it leaves the open set. */
export const CARE_MERGED_DASH_MS = 5 * 60_000;

export type CareContext = "justracker" | "gdc" | "other";

export type CarePending =
  | "classify"
  | "no_ft"
  | "conflict"
  | "ci"
  | "comments"
  | "decision"
  | "lane"
  | "remind_decision"
  | "recheck_wait"
  | "changes_requested"
  | "hygiene"
  | "notify_ready"
  | "manual_feedback";

/** Pending kinds that need the per-PR agent. */
export const CARE_AGENT_PENDING: readonly CarePending[] = [
  "conflict",
  "ci",
  "comments",
  "decision",
  "changes_requested",
  "recheck_wait",
  "manual_feedback"
];

/** Max chars for a wait line in the DM when falling back to `what`. */
export const CARE_WAIT_DETAIL_MAX = 120;

export type CareChecks = { ok: number; failed: number; pending: number; failures: string[] };

/** One commit on the PR head, as collected for the reviewer re-request rule. */
export type CareHeadCommit = {
  oid: string;
  committedAt: string;
  authorLogin: string;
  parentCount: number;
};

export type CareThread = {
  id: string;
  path: string;
  line: number | null;
  outdated: boolean;
  author: string;
  bot: boolean;
  text: string;
  lastAuthor: string;
  lastId: number;
  lastText: string;
  url: string;
  awaitsReply: boolean;
};

export type CareComment = {
  /** `conversa:<comment database id>` */
  id: string;
  author: string;
  text: string;
  /** `updatedAt`: an edit makes the comment new again. */
  version: string;
  url: string;
};

/** What people and the routine already said on the PR, so an agent does not reopen a settled subject. */
export type CareHistoryEntry = {
  kind: "review" | "routine" | "owner";
  author: string;
  /** Review state (`APPROVED`, `DISMISSED`…); only on reviews. */
  state?: string;
  text: string;
  at: string;
  url: string;
};

/** One open PR as GitHub reports it, before the routine state is applied. */
export type CareRawPr = {
  key: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  draft: boolean;
  branch: string;
  sha: string;
  base: string;
  mergeable: string;
  review: string;
  checks: CareChecks;
  ft: string | null;
  titleHasFt: boolean;
  bodyHasCard: boolean;
  assignees: string[];
  requestedReviewers: string[];
  reviews: Record<string, string>;
  /** Latest parseable `submittedAt` per reviewer login. Absent when the collect had none. */
  reviewSubmittedAt?: Record<string, string>;
  /**
   * Commits on the PR. Absent when the collect did not return them (old payload).
   * An empty array means the collect ran and there were none.
   */
  headCommits?: CareHeadCommit[];
  threads: CareThread[];
  /** URLs of review-thread comments that are resolved or outdated (for pruning stale decisions). */
  staleThreadUrls?: string[];
  conversation: CareComment[];
  /** Oldest first. */
  history: CareHistoryEntry[];
};

/** How the owner relates to an open item from the routine. */
export type CareNeedKind = "decision" | "manual" | "wait";

export type CareDecisionItem = {
  id: string;
  what: string;
  link?: string;
  proposal?: string;
  /** One sentence on what gets done: published on the PR when the owner decides. */
  task?: string;
  /** Only the owner can do it (close a PR, change another repo or PR, act on stg). */
  manual?: boolean;
  /** Waiting on another PR or person; the owner has nothing to do now. */
  wait?: boolean;
  /** Short headline for the item; older state falls back to `task`/`what`. */
  title?: string;
  /** Blocks the merge (true) or not (false); unknown when omitted. */
  blocking?: boolean;
  /** GitHub login of who asked for it (reviewer, bot). */
  requestedBy?: string;
  /** Comments and reviews that led to the item, oldest first. */
  history?: CareDecisionHistoryEntry[];
  /** Proposal broken into steps; older state only has `proposal`. */
  steps?: string[];
  /** Suggested reply to post in the thread once the item is handled. */
  reply?: string;
  /** Step-by-step for a manual item: where to run what, and what has to come back. */
  runbook?: CareRunbook;
  /** What came back from the owner or another agent for a manual item (newest wins). */
  feedback?: CareFeedback;
  /** Reply drafted from `feedback`; `feedbackAt` says which feedback it answers. */
  draft?: CareDraft;
};

export const CARE_RUNBOOK_ENVS = ["local", "dev", "stg", "prd", "github", "jira", "other"] as const;
export type CareRunbookEnv = (typeof CARE_RUNBOOK_ENVS)[number];

export type CareRunbook = {
  goal: string;
  env: CareRunbookEnv;
  steps: string[];
  expected: string;
  /** What has to come back to PR Flow (output, print, note). */
  feedbackAsk: string;
};

export type CareFeedback = {
  text: string;
  source: "owner" | "agent";
  /** ISO timestamp when it was stored. */
  at: string;
};

export type CareDraft = {
  text: string;
  /** `ready`: a reply to post. `missing`: the feedback did not close the item; `text` says what is missing. */
  status: "ready" | "missing";
  at: string;
  /** `at` of the feedback this draft answers. */
  feedbackAt: string;
};

/** Longest feedback text accepted (command output fits here). */
export const CARE_FEEDBACK_MAX = 20000;

/** A manual item has feedback that no draft answers yet. */
export function careFeedbackPending(item: Pick<CareDecisionItem, "manual" | "wait" | "feedback" | "draft">): boolean {
  if (!item.manual || item.wait || !item.feedback) {
    return false;
  }
  if (!item.draft) {
    return true;
  }
  return Date.parse(item.draft.feedbackAt) < Date.parse(item.feedback.at);
}

/** How a history entry reads: plain, it raised a problem, or it cleared one. */
export type CareDecisionHistoryTone = "neutral" | "problem" | "ok";

export type CareDecisionHistoryEntry = {
  label: string;
  url: string;
  tone: CareDecisionHistoryTone;
};

/** Caps for the optional item details the agent writes. */
export const CARE_DECISION_HISTORY_MAX = 10;
export const CARE_DECISION_STEPS_MAX = 8;

/** Classify an item; missing flags (old state) mean decision. */
export function careItemKind(item: Pick<CareDecisionItem, "manual" | "wait">): CareNeedKind {
  if (item.wait) {
    return "wait";
  }
  if (item.manual) {
    return "manual";
  }
  return "decision";
}

/** Short wait line for the DM: prefer `task`, else truncate `what`. */
export function careWaitDetail(item: Pick<CareDecisionItem, "task" | "what" | "proposal">): string {
  const task = item.task?.replace(/\s+/g, " ").trim();
  if (task) {
    return task;
  }
  const what = (item.what || item.proposal || "a confirmar").replace(/\s+/g, " ").trim();
  if (what.length <= CARE_WAIT_DETAIL_MAX) {
    return what;
  }
  return `${what.slice(0, CARE_WAIT_DETAIL_MAX - 1).trimEnd()}…`;
}

const CITED_PR_REF = /(?:jusfy\/)?([A-Za-z0-9._-]+)#(\d+)/g;

/** PR keys (`repo#n`) mentioned in free text (what/task/proposal/link). */
export function careCitedPrKeys(...texts: Array<string | undefined | null>): string[] {
  const keys = new Set<string>();
  for (const text of texts) {
    if (!text) {
      continue;
    }
    for (const match of text.matchAll(CITED_PR_REF)) {
      keys.add(`${match[1]}#${match[2]}`);
    }
  }
  return [...keys];
}

/** A decision the owner took and the routine closed. */
export type CareSettledDecision = {
  id: string;
  action: CareCommand["action"];
  what: string;
  text?: string;
  link?: string;
  commentUrl: string;
  at: string;
};

export type CareDecisions = {
  items: CareDecisionItem[];
  since: string | null;
  /** Local day (`YYYY-MM-DD`) of the last daily reminder. */
  remindedOn: string | null;
  /** Local day of the last wait recheck by the agent; omit on old state. */
  waitCheckedOn?: string | null;
  lastId: number;
};

/** Ids currently being applied by decision-apply or a full-round agent. */
export type CareApplying = {
  ids: string[];
  startedAt: string;
  source: "decision" | "round" | "feedback";
};

/** What the routine remembers about one PR between rounds. */
export type CarePrState = {
  url?: string;
  sha?: string;
  /** Last known Jira FT while the PR was open — used for the post-merge dash grace. */
  ft?: string | null;
  threads: Record<string, number>;
  conversation: Record<string, string>;
  decisions?: CareDecisions;
  /** Highest `D<n>` ever used; outlives `decisions`, so a number never names two subjects. */
  lastDecisionId?: number;
  settled?: CareSettledDecision[];
  /** Decision ids claimed while an agent applies them; missing migrates as none. */
  applying?: CareApplying;
  ciSeen?: { sha: string; failures: string[] };
  conflictSha?: string;
  changesRequestedSha?: string;
  hygieneSha?: string;
  noFtSha?: string;
  readySha?: string;
  laneSeen?: string;
  last?: string;
  closed?: boolean;
  /** ISO timestamp when the PR first left the open set (merge/close). */
  closedAt?: string;
};

export type CareChannelState = { marked: string[]; tracked: string[]; lastReadAt: number };

export type CareGlobalState = {
  epicFts: string[];
  outsideFts: string[];
  laneDay: string | null;
  channel: CareChannelState;
};

export type CareState = { global: CareGlobalState; prs: Record<string, CarePrState> };

export type CareCommand = {
  id: string;
  action: "accept" | "reject" | "other" | "done";
  text?: string;
  commentUrl: string;
  known: boolean;
};

export type CareOpenComment = {
  url: string;
  author: string;
  bot: boolean;
  where: string;
  text: string;
  withWhom: "routine" | "reviewer";
};

/** A PR with the routine state applied: what is pending in this round. */
export type CarePr = CareRawPr & {
  context: CareContext | null;
  decisions: CareDecisionItem[];
  decisionsSince: string | null;
  /** Decision IDs pruned this round because their review thread is resolved or outdated. */
  prunedDecisionIds?: string[];
  settled: CareSettledDecision[];
  openComments: CareOpenComment[];
  newConversation: string[];
  commands: CareCommand[];
  ready: boolean;
  pending: CarePending[];
};

export type CareCommit = { url: string; description: string };

/** Outcome of one PR in a round: written by the agent, or filled in by the round itself. */
export type CareResult = {
  key: string;
  inEpic?: boolean;
  conflict?: "none" | "resolved" | "aborted";
  ci?: "ok" | "fixed" | "rerun" | "base" | "needs_you";
  threads: Record<string, string>;
  commits: CareCommit[];
  pushed: boolean;
  /** Full list still with the owner; absent keeps the stored list. */
  needsYou?: Array<
    Omit<CareDecisionItem, "id" | "feedback" | "draft"> & {
      id?: string;
      /** Reply the agent wrote for a manual item that had feedback; the record adds `feedbackAt`. */
      draft?: Pick<CareDraft, "text" | "status">;
    }
  >;
  waiting: string;
  summary: string;
};

export type CareLanePrLink = { pr: string; url: string; draft: boolean };
export type CareLaneMove = { ft: string; from: string; to: string; summary: string; prs: CareLanePrLink[]; ok?: boolean };
export type CareLaneWarning = { ft: string; status?: string; summary?: string; prs: CareLanePrLink[]; reason: string };
export type CareLanePlan = { moves: CareLaneMove[]; warnings: CareLaneWarning[] };
/** Merged / closed-without-merge PRs for a mine card that has no open PR (daily lane check). */
export type CareLaneOrphanEvidence = { merged: CareLanePrLink[]; closedUnmerged: CareLanePrLink[] };
export type CareJiraCard = { key: string; status: string; summary: string; mine?: boolean };

export type CareChannelMerge = { ts: string; permalink: string | null; prs: string[] };
export type CareChannelPartial = { ts: string; permalink: string | null; open: string[] };
export type CareChannelOutcome = { marked: CareChannelMerge[]; partial: CareChannelPartial[] };

/** A Jira card opened for an accepted decision. */
export type CareOpenedCard = { prKey: string; decisionId: string; jiraKey: string; summary: string };

/** Other work already under way for the same subject, as the agent sees it. */
export type CareRelatedWork = {
  cards: Array<{ ft: string; decisionId: string; summary: string; prs: string[] }>;
  /** Open PRs whose base is this PR's branch. */
  stacked: Array<{ url: string; title: string; ft: string | null }>;
};

export type CareRoundTrigger = "cron" | "manual" | "decision" | "feedback";
export type CareRoundStatus = "running" | "succeeded" | "failed";

export type PrCareConfigDto = {
  enabled: boolean;
  intervalMinutes: number;
  agentConcurrency: number;
  agentId: string;
  model: string;
  nextRunAt: string;
  legacyImported: boolean;
  updatedAt: string;
};

export type PrCareRoundDto = {
  id: string;
  trigger: CareRoundTrigger;
  status: CareRoundStatus;
  summary: string;
  log: string;
  startedAt: string;
  finishedAt: string | null;
};

export function emptyCareGlobalState(): CareGlobalState {
  return { epicFts: [], outsideFts: [], laneDay: null, channel: { marked: [], tracked: [], lastReadAt: 0 } };
}

export function isJustrackerRepo(repo: string): boolean {
  return repo.startsWith("justracker-") || repo === "kor-dbjus";
}

/** Where this app answers: used in the DM buttons and in the calls the per-PR agent makes back. */
export function careBaseUrl(): string {
  return (process.env.PR_FLOW_BASE_URL?.trim() || `http://localhost:${process.env.PORT?.trim() || "3847"}`).replace(/\/$/, "");
}
