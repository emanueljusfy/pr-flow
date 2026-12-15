export type LogLevel = "debug" | "info" | "warn" | "error";

export const LOG_LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];

export const CRON_LOG_SOURCES = [
  { id: "cron:prs-sync", label: "PRs — sincronização (10 min)" },
  { id: "cron:pr-review-reminders", label: "PRs — lembretes de revisão (5 min)" },
  { id: "cron:jira-sync", label: "Jira — sincronização (10 min)" },
  { id: "cron:dashboard-briefing", label: "Dash — briefing (a cada hora)" },
  { id: "cron:pr-ai-review", label: "PRs — Revisor IA (1 min)" },
  { id: "cron:pr-care", label: "PRs — Cuidar dos meus PRs (1 min)" }
] as const;

export type CronLogSourceId = (typeof CRON_LOG_SOURCES)[number]["id"];

export type SystemLogEvent = {
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  details?: unknown;
};
