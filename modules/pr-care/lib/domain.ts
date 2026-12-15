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
export const CARE_CHANNEL_REREAD_MS = 30 * 60_000;
export const CARE_CHANNEL_LOOKBACK_MS = 14 * 86_400_000;
export const CARE_AGENT_TIMEOUT_MS = 50 * 60_000;
export const CARE_AGENT_CONCURRENCY = 5;
export const CARE_STALE_ROUND_MS = 4 * 60 * 60_000;
export const CARE_INTERVAL_PRESETS = [5, 10, 15, 30, 60] as const;
export const CARE_SLACK_MESSAGE_MAX = 4000;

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
  | "changes_requested"
  | "hygiene"
  | "notify_ready";

/** Pending kinds that need the per-PR agent. */
export const CARE_AGENT_PENDING: readonly CarePending[] = [
  "conflict",
  "ci",
  "comments",
  "decision",
  "changes_requested"
];

export type CareChecks = { ok: number; failed: number; pending: number; failures: string[] };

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
  threads: CareThread[];
  conversation: CareComment[];
};

export type CareDecisionItem = { id: string; what: string; link?: string; proposal?: string };

export type CareDecisions = {
  items: CareDecisionItem[];
  since: string | null;
  /** Local day (`YYYY-MM-DD`) of the last daily reminder. */
  remindedOn: string | null;
  lastId: number;
};

/** What the routine remembers about one PR between rounds. */
export type CarePrState = {
  url?: string;
  sha?: string;
  threads: Record<string, number>;
  conversation: Record<string, string>;
  decisions?: CareDecisions;
  ciSeen?: { sha: string; failures: string[] };
  conflictSha?: string;
  changesRequestedSha?: string;
  hygieneSha?: string;
  noFtSha?: string;
  readySha?: string;
  laneSeen?: string;
  last?: string;
  closed?: boolean;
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
  action: "accept" | "reject" | "other";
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
  needsYou?: Array<Omit<CareDecisionItem, "id"> & { id?: string }>;
  waiting: string;
  summary: string;
};

export type CareLanePrLink = { pr: string; url: string; draft: boolean };
export type CareLaneMove = { ft: string; from: string; to: string; summary: string; prs: CareLanePrLink[]; ok?: boolean };
export type CareLaneWarning = { ft: string; status?: string; summary?: string; prs: CareLanePrLink[]; reason: string };
export type CareLanePlan = { moves: CareLaneMove[]; warnings: CareLaneWarning[] };
export type CareJiraCard = { key: string; status: string; summary: string; mine?: boolean };

export type CareChannelMerge = { ts: string; permalink: string | null; prs: string[] };
export type CareChannelPartial = { ts: string; permalink: string | null; open: string[] };
export type CareChannelOutcome = { marked: CareChannelMerge[]; partial: CareChannelPartial[] };

/** A Jira card opened for an accepted decision. */
export type CareOpenedCard = { prKey: string; decisionId: string; jiraKey: string; summary: string };

export type CareRoundTrigger = "cron" | "manual";
export type CareRoundStatus = "running" | "succeeded" | "failed";

export type PrCareConfigDto = {
  enabled: boolean;
  intervalMinutes: number;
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
