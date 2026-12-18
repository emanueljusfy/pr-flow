import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { HAND_POSTED_LOOKBACK_DAYS } from "@/modules/prs/lib/pr-slack-announcement";
import { getPrSlackShareThreadByUrl } from "@/modules/prs/lib/pr-slack-share-repository";
import { findPrMentionsInSlackChannel, resolveSlackChannelId } from "@/modules/slack/lib/slack-channel-history";
import { addSlackReaction } from "@/modules/slack/lib/slack-client";
import { getSlackPrShareChannels, isSlackConfigured } from "@/modules/slack/lib/slack-config";
import type { AiReviewSlackReaction, AiReviewVerdict } from "@/modules/pr-ai-review/lib/domain";
import { VERDICT_REACTION_EMOJI } from "@/modules/pr-ai-review/lib/verdict";

const LOG_SOURCE = "prs:ai-review-reaction";

type ReactionTarget = { channel: string; ts: string };

/**
 * Locates the message to react to after an AI review:
 * - recorded share in `pr_slack_shares` when present;
 * - otherwise, the newest mention of the PR across all configured PR channels
 *   (`getSlackPrShareChannels`), including thread replies (so both the initial
 *   bot/author review request and any later re-review reply get reacted to).
 */
async function findAiReviewReactionTarget(prUrl: string): Promise<ReactionTarget | null> {
  const share = await getPrSlackShareThreadByUrl(prUrl);
  if (share) {
    return { channel: await resolveSlackChannelId(share.channel), ts: share.threadTs };
  }

  let newest: { channel: string; ts: string; tsNum: number } | null = null;
  let lastError: unknown = null;

  for (const channel of getSlackPrShareChannels()) {
    try {
      const found = await findPrMentionsInSlackChannel({
        channel,
        urls: [prUrl],
        lookbackDays: HAND_POSTED_LOOKBACK_DAYS
      });
      for (const mention of found.mentionsByUrl.get(prUrl) ?? []) {
        const tsNum = Number.parseFloat(mention.ts);
        if (!newest || tsNum > newest.tsNum) {
          newest = { channel: found.channelId, ts: mention.ts, tsNum };
        }
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (newest) {
    return { channel: newest.channel, ts: newest.ts };
  }
  if (lastError) {
    throw lastError;
  }
  return null;
}

/** Reacts on the PR review request message per the channel rule: approved ✅, comment 💬. Never throws. */
export async function reactToAiReviewVerdict(input: {
  prUrl: string;
  verdict: AiReviewVerdict;
}): Promise<AiReviewSlackReaction> {
  if (!isSlackConfigured()) {
    return "skipped";
  }

  try {
    const target = await findAiReviewReactionTarget(input.prUrl);
    if (!target) {
      return "not_found";
    }
    const added = await addSlackReaction({
      channel: target.channel,
      timestamp: target.ts,
      name: VERDICT_REACTION_EMOJI[input.verdict]
    });
    return added ? "reacted" : "already_reacted";
  } catch (error) {
    writeSystemLogFireAndForget({
      level: "warn",
      source: LOG_SOURCE,
      message: "Falha ao reagir no anúncio da PR após a review da IA.",
      details: { prUrl: input.prUrl, verdict: input.verdict, error: error instanceof Error ? error.message : String(error) }
    });
    return "error";
  }
}
