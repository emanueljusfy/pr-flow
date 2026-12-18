import type { CareDecisionItem, CareFeedback, CareDraft, CareRunbook, CareState } from "@/modules/pr-care/lib/domain";
import { careState, rawPr, AUTHOR, NOW } from "./pr-care-fixtures";

export { AUTHOR, NOW, rawPr };

export const KEY = "jusfy-lawsuit-front#256";
export const REPO = "jusfy-lawsuit-front";
export const PR_URL = "https://github.com/jusfy/jusfy-lawsuit-front/pull/256";
export const THREAD_LINK = `${PR_URL}#discussion_r100`;
export const COMMENT_LINK = `${PR_URL}#issuecomment-5`;

/** Before NOW (2026-12-15 13:30Z, from pr-care-fixtures). */
export const FEEDBACK_AT = "2026-12-15T13:00:00.000Z";
export const OLD_AT = "2026-12-15T10:00:00.000Z";

export const runbook: CareRunbook = {
  goal: "atualizar as estatísticas do banco",
  env: "stg",
  steps: ["psql -c 'ANALYZE lawsuit.processos'"],
  expected: "ANALYZE concluído sem erro",
  feedbackAsk: "saída completa do comando"
};

export function manualItem(extra: Partial<CareDecisionItem> = {}): CareDecisionItem {
  return {
    id: "D1",
    what: "Rodar ANALYZE antes de subir a PR",
    task: "Rodar ANALYZE no banco de stg",
    manual: true,
    link: THREAD_LINK,
    requestedBy: "leocaldeirajusfy",
    ...extra
  };
}

export function feedback(text = "ANALYZE concluído: 12 tabelas", at = FEEDBACK_AT): CareFeedback {
  return { text, source: "owner", at };
}

export function draft(extra: Partial<CareDraft> = {}): CareDraft {
  return { text: "Rodei o ANALYZE no stg e deu certo.", status: "ready", at: FEEDBACK_AT, feedbackAt: FEEDBACK_AT, ...extra };
}

export function stateWith(
  items: CareDecisionItem[],
  extra: Partial<NonNullable<CareState["prs"][string]>> = {}
): CareState {
  return careState({
    [KEY]: {
      threads: {},
      conversation: {},
      decisions: { items, since: null, remindedOn: null, lastId: items.length },
      ...extra
    }
  });
}

export const agentPaths = {
  reposRoot: "/r",
  workDir: "/w",
  resultFile: "/w/r.json",
  baseUrl: "http://app"
};
