import { emptyCareGlobalState, type CareRawPr, type CareState, type CareThread } from "@/modules/pr-care/lib/domain";

export const AUTHOR = "emanueljusfy";
/** 15/12/2026 10:30 in Brasília, after the reminder hour. */
export const NOW = new Date("2026-12-15T13:30:00Z");

export function rawPr(overrides: Partial<CareRawPr> = {}): CareRawPr {
  const repo = overrides.repo ?? "jusfy-lawsuit-front";
  const number = overrides.number ?? 256;
  return {
    key: `${repo}#${number}`,
    repo,
    number,
    title: "FT-6161 Confronto de clientes",
    url: `https://github.com/jusfy/${repo}/pull/${number}`,
    draft: false,
    branch: "feat/FT-6161-confronto",
    sha: "sha1",
    base: "main",
    mergeable: "MERGEABLE",
    review: "",
    checks: { ok: 3, failed: 0, pending: 0, failures: [] },
    ft: "FT-6161",
    titleHasFt: true,
    bodyHasCard: true,
    assignees: [AUTHOR],
    requestedReviewers: ["leocaldeirajusfy"],
    reviews: {},
    threads: [],
    conversation: [],
    history: [],
    ...overrides
  };
}

export function thread(overrides: Partial<CareThread> = {}): CareThread {
  return {
    id: "T1",
    path: "src/a.ts",
    line: 10,
    outdated: false,
    author: "leocaldeirajusfy",
    bot: false,
    text: "Renomeia isso",
    lastAuthor: "leocaldeirajusfy",
    lastId: 100,
    lastText: "Renomeia isso",
    url: "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#discussion_r100",
    awaitsReply: true,
    ...overrides
  };
}

export function careState(prs: CareState["prs"] = {}, global: Partial<CareState["global"]> = {}): CareState {
  return { global: { ...emptyCareGlobalState(), epicFts: ["FT-6161"], ...global }, prs };
}
