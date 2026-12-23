import * as z from "zod";
import {
  CARE_ORG,
  CARE_SIGNATURE,
  type CareComment,
  type CareHistoryEntry,
  type CareLaneOrphanEvidence,
  type CareLanePrLink,
  type CareRawPr,
  type CareState,
  type CareThread
} from "@/modules/pr-care/lib/domain";
import { summarizeChecks } from "@/modules/pr-care/lib/pending";
import { hasPrDecisionMarker } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import { GhCommandError, defaultRunner, type CommandRunner } from "@/modules/prs/lib/gh-client";
import { listCareEnabledRepositorySlugs } from "@/modules/prs/lib/monitored-repositories-service";
import { repositoriesMatch } from "@/modules/prs/lib/repository-actions";

const FT_PATTERN = /\bFT-(\d+)\b/gi;
const PR_FIELDS =
  "number,title,url,isDraft,headRefName,headRefOid,baseRefName,body,mergeable,reviewDecision,statusCheckRollup,assignees,reviewRequests,latestReviews";
const THREADS_QUERY = `
query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){
reviewThreads(first:100){nodes{id isResolved isOutdated path line
first: comments(first:1){nodes{author{login __typename} body url}}
last: comments(last:1){nodes{databaseId author{login __typename} body url}}}}
comments(last:50){nodes{databaseId updatedAt author{login __typename} body url}}
reviews(last:30){nodes{databaseId state submittedAt author{login __typename} body url}}
commits(last:100){nodes{commit{oid committedDate author{user{login}} parents{totalCount}}}}}}}
`;
const HISTORY_MAX = 30;
const HISTORY_TEXT_MAX = 2000;
const RETRIES = 4;
const COLLECT_CONCURRENCY = 8;

const authorSchema = z.object({ login: z.string().optional(), __typename: z.string().optional() }).nullish();

const searchSchema = z.array(z.object({ repository: z.object({ name: z.string() }), number: z.number() }));

const prViewSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  isDraft: z.boolean(),
  headRefName: z.string(),
  headRefOid: z.string(),
  baseRefName: z.string(),
  body: z.string().nullish(),
  mergeable: z.string().nullish(),
  reviewDecision: z.string().nullish(),
  statusCheckRollup: z
    .array(
      z.object({
        conclusion: z.string().nullish(),
        state: z.string().nullish(),
        status: z.string().nullish(),
        name: z.string().nullish(),
        context: z.string().nullish()
      })
    )
    .nullish(),
  assignees: z.array(z.object({ login: z.string() })).nullish(),
  reviewRequests: z.array(z.object({ login: z.string().optional(), slug: z.string().optional() })).nullish(),
  latestReviews: z
    .array(z.object({ author: authorSchema, state: z.string(), submittedAt: z.string().nullish() }))
    .nullish()
});

const threadsSchema = z.object({
  data: z.object({
    repository: z.object({
      pullRequest: z.object({
        reviewThreads: z.object({
          nodes: z.array(
            z.object({
              id: z.string(),
              isResolved: z.boolean(),
              isOutdated: z.boolean(),
              path: z.string().nullish(),
              line: z.number().nullish(),
              first: z.object({ nodes: z.array(z.object({ author: authorSchema, body: z.string(), url: z.string().optional() })) }),
              last: z.object({
                nodes: z.array(
                  z.object({ databaseId: z.number(), author: authorSchema, body: z.string(), url: z.string() })
                )
              })
            })
          )
        }),
        comments: z.object({
          nodes: z.array(
            z.object({
              databaseId: z.number(),
              updatedAt: z.string(),
              author: authorSchema,
              body: z.string(),
              url: z.string()
            })
          )
        }),
        reviews: z.object({
          nodes: z.array(
            z.object({
              databaseId: z.number().optional(),
              state: z.string(),
              submittedAt: z.string().nullish(),
              author: authorSchema,
              body: z.string(),
              url: z.string()
            })
          )
        }),
        commits: z
          .object({
            nodes: z.array(
              z.object({
                commit: z.object({
                  oid: z.string(),
                  committedDate: z.string(),
                  author: z.object({ user: z.object({ login: z.string() }).nullish() }).nullish(),
                  parents: z.object({ totalCount: z.number() })
                })
              })
            )
          })
          .nullish()
      })
    })
  })
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `gh` with retry on GitHub 5xx, timeout and EOF; returns parsed JSON. */
export async function ghJson(args: string[], run: CommandRunner, retryDelayMs = 3000): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    const output = await run(args);
    if (output.exitCode === 0) {
      try {
        return JSON.parse(output.stdout);
      } catch {
        throw new GhCommandError(`Resposta inválida do gh (${args.slice(0, 3).join(" ")}).`);
      }
    }
    if (!/HTTP 5\d\d|timeout|EOF/.test(output.stderr) || attempt === RETRIES - 1) {
      throw new GhCommandError(`gh ${args.slice(0, 3).join(" ")}: ${output.stderr.trim()}`);
    }
    await sleep(retryDelayMs * (attempt + 1));
  }
}

function isBot(author: z.infer<typeof authorSchema>): boolean {
  return author?.__typename === "Bot" || (author?.login ?? "").endsWith("[bot]");
}

function fts(text: string): string[] {
  return [...text.matchAll(FT_PATTERN)].map((match) => `FT-${match[1]}`);
}

/** One open PR by repo+number (threads, conversation, checks). Used by full collect and decision-apply. */
export async function collectCarePr(
  repo: string,
  number: number,
  author: string,
  run: CommandRunner = defaultRunner
): Promise<CareRawPr> {
  return collectOne(repo, number, author, run);
}

async function collectOne(repo: string, number: number, author: string, run: CommandRunner): Promise<CareRawPr> {
  const [view, graph] = await Promise.all([
    ghJson(["pr", "view", String(number), "-R", `${CARE_ORG}/${repo}`, "--json", PR_FIELDS], run),
    ghJson(
      ["api", "graphql", "-f", `query=${THREADS_QUERY}`, "-F", `o=${CARE_ORG}`, "-F", `r=${repo}`, "-F", `n=${number}`],
      run
    )
  ]);
  const pr = prViewSchema.parse(view);
  const pull = threadsSchema.parse(graph).data.repository.pullRequest;
  const body = pr.body ?? "";

  const threads: CareThread[] = [];
  const staleThreadUrls = new Set<string>();
  for (const thread of pull.reviewThreads.nodes) {
    const first = thread.first.nodes[0];
    const last = thread.last.nodes[0];
    if (thread.isResolved || thread.isOutdated) {
      if (first?.url) {
        staleThreadUrls.add(first.url);
      }
      if (last?.url) {
        staleThreadUrls.add(last.url);
      }
    }
    if (thread.isResolved || !first || !last) {
      continue;
    }
    const lastAuthor = last.author?.login ?? "";
    threads.push({
      id: thread.id,
      path: thread.path ?? "",
      line: thread.line ?? null,
      outdated: thread.isOutdated,
      author: first.author?.login ?? "",
      bot: first.author?.__typename === "Bot",
      text: first.body.slice(0, 1500),
      lastAuthor,
      lastId: last.databaseId,
      lastText: last.body.slice(0, 1500),
      url: last.url,
      awaitsReply: lastAuthor !== author
    });
  }

  const conversation: CareComment[] = [];
  const history: CareHistoryEntry[] = [];
  for (const comment of pull.comments.nodes) {
    const login = comment.author?.login ?? "";
    if (!login || isBot(comment.author)) {
      continue;
    }
    const decision = hasPrDecisionMarker(comment.body);
    const fromRoutine = login === author && comment.body.includes(CARE_SIGNATURE) && !decision;
    if (login === author) {
      history.push({
        kind: fromRoutine ? "routine" : "owner",
        author: login,
        text: comment.body.slice(0, HISTORY_TEXT_MAX),
        at: comment.updatedAt,
        url: comment.url
      });
    }
    if (fromRoutine) {
      continue;
    }
    conversation.push({
      id: `conversa:${comment.databaseId}`,
      author: login,
      // The markers sit at the end of each line: cutting the comment would lose decisions.
      text: decision ? comment.body : comment.body.slice(0, 4000),
      version: comment.updatedAt,
      url: comment.url
    });
  }

  for (const review of pull.reviews.nodes) {
    const login = review.author?.login ?? "";
    if (login && !isBot(review.author) && review.submittedAt && review.body.trim()) {
      history.push({
        kind: "review",
        author: login,
        state: review.state,
        text: review.body.slice(0, HISTORY_TEXT_MAX),
        at: review.submittedAt,
        url: review.url
      });
      if (login !== author && (review.state === "COMMENTED" || review.state === "CHANGES_REQUESTED")) {
        conversation.push({
          id: `review:${review.databaseId ?? review.url}`,
          author: login,
          text: review.body.slice(0, 4000),
          version: review.submittedAt,
          url: review.url
        });
      }
    }
  }
  history.sort((a, b) => a.at.localeCompare(b.at));

  const reviews: Record<string, string> = {};
  for (const review of pr.latestReviews ?? []) {
    if (review.author?.login) {
      reviews[review.author.login] = review.state;
    }
  }

  const reviewSubmittedAt: Record<string, string> = {};
  for (const review of pull.reviews.nodes) {
    const login = review.author?.login;
    const at = review.submittedAt;
    if (!login || !at || Number.isNaN(Date.parse(at))) {
      continue;
    }
    const previous = reviewSubmittedAt[login];
    if (!previous || Date.parse(at) > Date.parse(previous)) {
      reviewSubmittedAt[login] = at;
    }
  }
  for (const review of pr.latestReviews ?? []) {
    const login = review.author?.login;
    const at = review.submittedAt;
    if (!login || !at || Number.isNaN(Date.parse(at))) {
      continue;
    }
    reviewSubmittedAt[login] = at;
  }
  const headCommits = pull.commits
    ? pull.commits.nodes.map(({ commit }) => ({
        oid: commit.oid,
        committedAt: commit.committedDate,
        authorLogin: commit.author?.user?.login ?? "",
        parentCount: commit.parents.totalCount
      }))
    : undefined;

  return {
    key: `${repo}#${number}`,
    repo,
    number,
    title: pr.title,
    url: pr.url,
    draft: pr.isDraft,
    branch: pr.headRefName,
    sha: pr.headRefOid,
    base: pr.baseRefName,
    mergeable: pr.mergeable ?? "UNKNOWN",
    review: pr.reviewDecision ?? "",
    checks: summarizeChecks(pr.statusCheckRollup ?? []),
    ft: [...fts(`${pr.title} ${pr.headRefName}`), ...fts(body)][0] ?? null,
    titleHasFt: fts(pr.title).length > 0,
    bodyHasCard: body.includes("atlassian.net/browse/FT-"),
    assignees: (pr.assignees ?? []).map((assignee) => assignee.login),
    requestedReviewers: (pr.reviewRequests ?? []).map((request) => request.login || request.slug || ""),
    reviews,
    reviewSubmittedAt,
    ...(headCommits ? { headCommits } : {}),
    threads,
    staleThreadUrls: [...staleThreadUrls],
    conversation,
    history: history.slice(-HISTORY_MAX)
  };
}

/** Keeps only hits whose repo is in the care-enabled slug list (strict: empty → none). */
export function filterCareSearchHits<T extends { repository: { name: string } }>(
  hits: T[],
  careSlugs: readonly string[]
): T[] {
  if (careSlugs.length === 0) {
    return [];
  }
  return hits.filter((hit) =>
    careSlugs.some((slug) => repositoriesMatch(hit.repository.name, slug))
  );
}

/** Every open PR of `author` in care-enabled repos, with checks, review threads and conversation. */
export async function collectCarePrs(
  author: string,
  run: CommandRunner = defaultRunner,
  careSlugs?: readonly string[]
): Promise<CareRawPr[]> {
  const found = searchSchema.parse(
    await ghJson(
      ["search", "prs", "--owner", CARE_ORG, "--author", author, "--state", "open", "--limit", "100", "--json", "repository,number"],
      run
    )
  );
  const slugs = careSlugs ?? (await listCareEnabledRepositorySlugs());
  const filtered = filterCareSearchHits(found, slugs);
  const results: CareRawPr[] = new Array(filtered.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(COLLECT_CONCURRENCY, filtered.length) }, async () => {
      while (next < filtered.length) {
        const index = next++;
        results[index] = await collectOne(filtered[index].repository.name, filtered[index].number, author, run);
      }
    })
  );
  return results;
}

const mergeStateSchema = z.object({ state: z.string(), mergedAt: z.string().nullish() });

/** State of `<repo>#<n>` and, when merged, when. */
export async function getCareMergeState(
  ref: string,
  run: CommandRunner = defaultRunner
): Promise<{ state: string; mergedAt: Date | null }> {
  const [repo, number] = ref.split("#");
  const data = mergeStateSchema.parse(
    await ghJson(["pr", "view", number, "-R", `${CARE_ORG}/${repo}`, "--json", "state,mergedAt"], run)
  );
  return { state: data.state, mergedAt: data.state === "MERGED" && data.mergedAt ? new Date(data.mergedAt) : null };
}

const mergedSearchSchema = z.array(
  z.object({
    repository: z.object({ name: z.string() }),
    number: z.number(),
    url: z.string().nullish(),
    title: z.string()
  })
);

function carePrLink(key: string, url?: string | null): CareLanePrLink | null {
  const [repo, number] = key.split("#");
  if (!repo || !number) {
    return null;
  }
  return {
    pr: key,
    url: url || `https://github.com/${CARE_ORG}/${repo}/pull/${number}`,
    draft: false
  };
}

/**
 * For mine cards in Executando/Revisar with no open PR: find merged PRs of each FT
 * (care state first, then `gh search`), plus closed-without-merge refs for clearer warnings.
 */
export async function resolveCareOrphanFtEvidence(
  fts: readonly string[],
  state: CareState,
  author: string,
  run: CommandRunner = defaultRunner,
  mergeState: typeof getCareMergeState = getCareMergeState
): Promise<Map<string, CareLaneOrphanEvidence>> {
  const result = new Map<string, CareLaneOrphanEvidence>();
  for (const ft of fts) {
    result.set(ft, { merged: [], closedUnmerged: [] });
  }
  if (fts.length === 0) {
    return result;
  }

  const want = new Set(fts);
  for (const [key, seen] of Object.entries(state.prs)) {
    if (!seen.closed || !seen.ft || !want.has(seen.ft)) {
      continue;
    }
    const link = carePrLink(key, seen.url);
    if (!link) {
      continue;
    }
    const bucket = result.get(seen.ft)!;
    try {
      const { state: prState } = await mergeState(key, run);
      if (prState === "MERGED") {
        bucket.merged.push(link);
      } else {
        bucket.closedUnmerged.push(link);
      }
    } catch {
      // Search below may still find a merge; otherwise the FT keeps an empty bucket.
    }
  }

  for (const ft of fts) {
    const bucket = result.get(ft)!;
    if (bucket.merged.length > 0) {
      continue;
    }
    try {
      const hits = mergedSearchSchema.parse(
        await ghJson(
          [
            "search",
            "prs",
            "--owner",
            CARE_ORG,
            "--author",
            author,
            "--state",
            "merged",
            "--limit",
            "20",
            "--json",
            "repository,number,url,title",
            ft
          ],
          run
        )
      );
      const ftRe = new RegExp(`\\b${ft.replace("-", "\\-")}\\b`, "i");
      const known = new Set(bucket.merged.map((item) => item.pr));
      for (const hit of hits) {
        if (!ftRe.test(hit.title)) {
          continue;
        }
        const key = `${hit.repository.name}#${hit.number}`;
        if (known.has(key)) {
          continue;
        }
        known.add(key);
        const link = carePrLink(key, hit.url);
        if (link) {
          bucket.merged.push(link);
        }
      }
    } catch {
      // Leave empty → planCareLanes warns that no PR was found.
    }
  }

  return result;
}

/** Adds the author as assignee and asks the context reviewers. Each call fails on its own. */
export async function applyCareHygiene(
  input: { repo: string; number: number; assignee: string | null; reviewers: readonly string[] },
  run: CommandRunner = defaultRunner
): Promise<string[]> {
  const errors: string[] = [];
  if (input.assignee) {
    const output = await run([
      "api", "-X", "POST", `repos/${CARE_ORG}/${input.repo}/issues/${input.number}/assignees`,
      "-f", `assignees[]=${input.assignee}`
    ]);
    if (output.exitCode !== 0) {
      errors.push(`assignee: ${output.stderr.trim()}`);
    }
  }
  if (input.reviewers.length > 0) {
    const output = await run([
      "api", "-X", "POST", `repos/${CARE_ORG}/${input.repo}/pulls/${input.number}/requested_reviewers`,
      ...input.reviewers.flatMap((reviewer) => ["-f", `reviewers[]=${reviewer}`])
    ]);
    if (output.exitCode !== 0) {
      errors.push(`revisor: ${output.stderr.trim()}`);
    }
  }
  return errors;
}
