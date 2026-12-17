import { careMergeDay } from "@/modules/pr-care/lib/care-time";
import {
  CARE_CHANNEL_LOOKBACK_MS,
  CARE_CHANNEL_REREAD_MS,
  CARE_MERGE_CHANNEL,
  CARE_ORG,
  type CareChannelOutcome,
  type CareChannelState
} from "@/modules/pr-care/lib/domain";
import { getCareMergeState } from "@/modules/pr-care/lib/collect";
import {
  addSlackChannelReaction,
  readSlackChannel,
  readSlackThreadReplies,
  replyInSlackThread,
  type SlackChannelToolMessage
} from "@/modules/slack/lib/slack-thread-channel-service";

const PR_LINK = new RegExp(`github\\.com/${CARE_ORG}/([A-Za-z0-9._-]+)/pull/(\\d+)`, "g");
const MERGE_REPLY = /^\s*Mergead[ao]s?\b/i;

export type CareChannelDeps = {
  read?: typeof readSlackChannel;
  reply?: typeof replyInSlackThread;
  react?: typeof addSlackChannelReaction;
  mergeState?: (ref: string) => Promise<{ state: string; mergedAt: Date | null }>;
  /** Re-read one thread before posting (defaults to Slack). Used to avoid duplicate "Mergeada". */
  threadReplies?: (threadTs: string) => Promise<Array<{ text: string }>>;
};

/** `<repo>#<n>` of every PR link in the message and its thread, without repeats. */
export function careChannelPrRefs(message: Pick<SlackChannelToolMessage, "text" | "replies">): string[] {
  const texts = [message.text, ...(message.replies ?? []).map((reply) => reply.text)];
  const refs = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(PR_LINK)) {
      refs.add(`${match[1]}#${match[2]}`);
    }
  }
  return [...refs];
}

export function careMergeMessage(merges: ReadonlyArray<{ ref: string; day: string }>): string {
  if (merges.length === 1) {
    return `Mergeada em ${merges[0].day}`;
  }
  const days = new Set(merges.map((merge) => merge.day));
  if (days.size === 1) {
    return `Mergeadas em ${merges[0].day} (${merges.map((merge) => merge.ref).join(" e ")})`;
  }
  return merges.map((merge) => `${merge.ref} mergeada em ${merge.day}`).join(" e ");
}

function hasMergeReply(replies: ReadonlyArray<{ text: string }> | undefined): boolean {
  return (replies ?? []).some((item) => MERGE_REPLY.test(item.text));
}

/** The channel is read again after 30 min, or as soon as a PR it follows is merged. */
export async function isCareChannelDue(state: CareChannelState, now: Date, deps: CareChannelDeps = {}): Promise<boolean> {
  if (now.getTime() - state.lastReadAt * 1000 >= CARE_CHANNEL_REREAD_MS) {
    return true;
  }
  for (const ref of state.tracked) {
    try {
      if ((await (deps.mergeState ?? getCareMergeState)(ref)).state === "MERGED") {
        return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

/**
 * Answers "Mergeada em DD-MM-AAAA" and reacts with 🚀 on threads of #squad-gdc-pr whose PRs all merged.
 * A thread someone already marked (🚀 or a "Mergeada" reply) is only recorded; a partial merge is reported, not posted.
 * Re-reads the thread right before posting so two overlapping rounds do not double-reply.
 */
export async function runCareChannel(
  state: CareChannelState,
  now: Date,
  deps: CareChannelDeps = {}
): Promise<{ state: CareChannelState; outcome: CareChannelOutcome }> {
  const read = deps.read ?? readSlackChannel;
  const reply = deps.reply ?? replyInSlackThread;
  const react = deps.react ?? addSlackChannelReaction;
  const mergeState = deps.mergeState ?? getCareMergeState;
  const threadReplies =
    deps.threadReplies ??
    (async (threadTs: string) =>
      readSlackThreadReplies({ channel: CARE_MERGE_CHANNEL, threadTs }));

  const history = await read({
    channel: CARE_MERGE_CHANNEL,
    oldest: String(Math.floor((now.getTime() - CARE_CHANNEL_LOOKBACK_MS) / 1000)),
    includeThreads: true,
    now
  });

  const marked = new Set(state.marked);
  const tracked = new Set<string>();
  const outcome: CareChannelOutcome = { marked: [], partial: [] };

  for (const message of history.messages) {
    if (marked.has(message.ts) || message.reactions.some((reaction) => reaction.name === "rocket")) {
      continue;
    }
    const refs = careChannelPrRefs(message);
    if (refs.length === 0) {
      continue;
    }
    if (hasMergeReply(message.replies)) {
      await react({ channel: CARE_MERGE_CHANNEL, timestamp: message.ts, name: "rocket" });
      marked.add(message.ts);
      continue;
    }

    const merges: Array<{ ref: string; day: string }> = [];
    const open: string[] = [];
    for (const ref of refs) {
      let situation: { state: string; mergedAt: Date | null };
      try {
        situation = await mergeState(ref);
      } catch {
        open.push(ref);
        continue;
      }
      if (situation.state === "MERGED" && situation.mergedAt) {
        merges.push({ ref, day: careMergeDay(situation.mergedAt) });
      } else if (situation.state === "OPEN") {
        open.push(ref);
      }
    }
    open.forEach((ref) => tracked.add(ref));

    if (merges.length > 0 && open.length === 0) {
      // Another overlapping round may have posted between our history read and now.
      const latest = await threadReplies(message.ts).catch(() => message.replies ?? []);
      if (hasMergeReply(latest)) {
        await react({ channel: CARE_MERGE_CHANNEL, timestamp: message.ts, name: "rocket" });
        marked.add(message.ts);
        continue;
      }
      marked.add(message.ts);
      await reply({ channel: CARE_MERGE_CHANNEL, threadTs: message.ts, text: careMergeMessage(merges) });
      await react({ channel: CARE_MERGE_CHANNEL, timestamp: message.ts, name: "rocket" });
      outcome.marked.push({ ts: message.ts, permalink: message.permalink, prs: merges.map((merge) => merge.ref) });
    } else if (merges.length > 0) {
      outcome.partial.push({ ts: message.ts, permalink: message.permalink, open });
    }
  }

  return {
    state: { marked: [...marked].sort(), tracked: [...tracked].sort(), lastReadAt: Math.floor(now.getTime() / 1000) },
    outcome
  };
}
