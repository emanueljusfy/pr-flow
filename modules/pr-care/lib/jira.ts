import * as z from "zod";
import { jiraFetch } from "@/modules/jira/lib/jira-client";
import { getJiraBrowseUrl } from "@/modules/jira-issue-key";
import { careStamp } from "@/modules/pr-care/lib/care-time";
import {
  CARE_EPIC_KEY,
  CARE_MINE_STATUS_JQL,
  CARE_PREFERRED_STATUS_CATEGORY,
  type CareJiraCard,
  type CareLaneMove
} from "@/modules/pr-care/lib/domain";

const searchSchema = z.object({
  issues: z
    .array(
      z.object({
        key: z.string(),
        fields: z
          .object({
            summary: z.string().nullish(),
            status: z.object({ name: z.string() }).nullish(),
            parent: z.object({ key: z.string() }).nullish()
          })
          .default({})
      })
    )
    .default([])
});

type Fetch = typeof jiraFetch;

async function search(jql: string, fields: string[], fetchJira: Fetch) {
  const response = await fetchJira<unknown>("/search/jql", {
    method: "POST",
    body: JSON.stringify({ jql, maxResults: 100, fields })
  });
  return searchSchema.parse(response).issues;
}

/** For each FT: true when it is a child or grandchild of the Novo GDC epic. Missing cards are left out. */
export async function classifyCareFts(fts: readonly string[], fetchJira: Fetch = jiraFetch): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  if (fts.length === 0) {
    return result;
  }
  const issues = await search(`key in (${fts.join(",")})`, ["parent"], fetchJira);
  const parents = new Map(issues.map((issue) => [issue.key, issue.fields.parent?.key ?? null]));
  const grand = [...new Set([...parents.values()].filter((key): key is string => Boolean(key) && key !== CARE_EPIC_KEY))];
  const grandParents =
    grand.length > 0
      ? new Map((await search(`key in (${grand.join(",")})`, ["parent"], fetchJira)).map((issue) => [issue.key, issue.fields.parent?.key ?? null]))
      : new Map<string, string | null>();
  for (const [key, parent] of parents) {
    result.set(key, parent === CARE_EPIC_KEY || (parent !== null && grandParents.get(parent) === CARE_EPIC_KEY));
  }
  return result;
}

/** Cards of the open PRs and, on the daily check, the owner's cards in progress (`mine`). */
export async function readCareJiraCards(
  fts: readonly string[],
  includeMine: boolean,
  fetchJira: Fetch = jiraFetch
): Promise<CareJiraCard[]> {
  const cards = new Map<string, CareJiraCard>();
  const toCard = (issue: Awaited<ReturnType<typeof search>>[number], mine: boolean): CareJiraCard => ({
    key: issue.key,
    status: issue.fields.status?.name ?? "",
    summary: issue.fields.summary ?? "",
    mine
  });
  if (fts.length > 0) {
    for (const issue of await search(`key in (${fts.join(",")})`, ["summary", "status"], fetchJira)) {
      cards.set(issue.key, toCard(issue, false));
    }
  }
  if (includeMine) {
    const mine = await search(`assignee = currentUser() AND ${CARE_MINE_STATUS_JQL}`, ["summary", "status"], fetchJira);
    for (const issue of mine) {
      cards.set(issue.key, { ...(cards.get(issue.key) ?? toCard(issue, true)), mine: true });
    }
  }
  return [...cards.values()];
}

const transitionsSchema = z.object({
  transitions: z
    .array(
      z.object({
        id: z.string(),
        to: z
          .object({
            name: z.string(),
            statusCategory: z.object({ key: z.string() }).nullish()
          })
          .nullish()
      })
    )
    .default([])
});

function paragraph(text: string) {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

/** When two transitions share a destination name (duplicate "Revisar"), prefer in-progress. */
export function pickCareTransition(
  transitions: ReadonlyArray<{ id: string; to?: { name?: string; statusCategory?: { key?: string } | null } | null }>,
  to: string
): { id: string } | undefined {
  const matches = transitions.filter((item) => item.to?.name === to);
  if (matches.length === 0) {
    return undefined;
  }
  return (
    matches.find((item) => item.to?.statusCategory?.key === CARE_PREFERRED_STATUS_CATEGORY) ?? matches[0]
  );
}

/** Moves the card forward and comments why. Throws when the lane has no direct transition. */
export async function moveCareJiraCard(move: CareLaneMove, now: Date, fetchJira: Fetch = jiraFetch): Promise<void> {
  const available = transitionsSchema.parse(await fetchJira<unknown>(`/issue/${move.ft}/transitions`));
  const transition = pickCareTransition(available.transitions, move.to);
  if (!transition) {
    throw new Error(`sem transição direta de ${move.from} para ${move.to}`);
  }
  await postJira(`/issue/${move.ft}/transitions`, { transition: { id: transition.id } }, fetchJira);
  const finished = move.to === "Finalizado";
  const prs = move.prs
    .map((pr) =>
      finished ? `${pr.pr} (${pr.url})` : `${pr.pr} (${pr.url}) — ${pr.draft ? "draft" : "aguardando review"}`
    )
    .join("; ");
  await postJira(
    `/issue/${move.ft}/comment`,
    {
      body: {
        type: "doc",
        version: 1,
        content: [
          paragraph(`Movido de ${move.from} para ${move.to} pela rotina de PRs do Emanuel (${careStamp(now)}).`),
          paragraph(`${finished ? "PRs mergeados" : "PRs abertos"}: ${prs}`)
        ]
      }
    },
    fetchJira
  );
}

/** Jira answers a transition with 204 and no body, which `jiraFetch` cannot parse. */
async function postJira(path: string, body: unknown, fetchJira: Fetch): Promise<void> {
  try {
    await fetchJira<unknown>(path, { method: "POST", body: JSON.stringify(body) });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return;
    }
    throw error;
  }
}

/** Jira's Team field, the same id on every Atlassian site. */
const TEAM_FIELD = "customfield_10001";

const sourceCardSchema = z.object({
  fields: z.object({
    project: z.object({ key: z.string() }),
    issuetype: z.object({ id: z.string(), subtask: z.boolean().nullish() }),
    parent: z.object({ key: z.string() }).nullish(),
    assignee: z.object({ accountId: z.string() }).nullish(),
    [TEAM_FIELD]: z.object({ id: z.string() }).nullish()
  })
});

const createdSchema = z.object({ key: z.string() });

export type CareNewCard = { sourceFt: string; summary: string; description: string; origin: string };

/**
 * Opens a card next to the PR's own card: same project, type, parent, team and assignee.
 * A subtask source would need its parent as the new card's parent, so the card goes under the source instead.
 */
export async function createCareJiraCard(card: CareNewCard, fetchJira: Fetch = jiraFetch): Promise<string> {
  const source = sourceCardSchema.parse(
    await fetchJira<unknown>(`/issue/${card.sourceFt}?fields=project,issuetype,parent,assignee,${TEAM_FIELD}`)
  ).fields;
  const parent = source.issuetype.subtask ? card.sourceFt : source.parent?.key;
  const team = source[TEAM_FIELD]?.id;
  const paragraphs = [...card.description.split(/\n{2,}/), card.origin].map((text) => text.trim()).filter(Boolean);
  const fields = (withTeam: boolean) => ({
    project: { key: source.project.key },
    issuetype: { id: source.issuetype.id },
    summary: card.summary,
    description: { type: "doc", version: 1, content: paragraphs.map(paragraph) },
    ...(parent ? { parent: { key: parent } } : {}),
    ...(source.assignee ? { assignee: { accountId: source.assignee.accountId } } : {}),
    ...(withTeam && team ? { [TEAM_FIELD]: team } : {})
  });
  const create = async (withTeam: boolean) =>
    createdSchema.parse(await fetchJira<unknown>("/issue", { method: "POST", body: JSON.stringify({ fields: fields(withTeam) }) })).key;
  try {
    return await create(true);
  } catch (error) {
    if (!team) {
      throw error;
    }
    return create(false);
  }
}

const commentSchema = z.object({ id: z.string().optional() }).passthrough();

export type CareCardComment = { ft: string; body: string; origin: string };

/** Comments on the PR's own card: the body split into paragraphs, then where it came from. */
export async function commentCareJiraCard(comment: CareCardComment, fetchJira: Fetch = jiraFetch): Promise<string | undefined> {
  const paragraphs = [...comment.body.split(/\n{2,}/), comment.origin].map((text) => text.trim()).filter(Boolean);
  const response = await fetchJira<unknown>(`/issue/${comment.ft}/comment`, {
    method: "POST",
    body: JSON.stringify({ body: { type: "doc", version: 1, content: paragraphs.map(paragraph) } })
  });
  return commentSchema.parse(response ?? {}).id;
}

export function careJiraUrl(key: string): string {
  return getJiraBrowseUrl(key);
}

export function careJiraCommentUrl(key: string, commentId: string | undefined): string {
  const url = careJiraUrl(key);
  return commentId ? `${url}?focusedCommentId=${encodeURIComponent(commentId)}` : url;
}
