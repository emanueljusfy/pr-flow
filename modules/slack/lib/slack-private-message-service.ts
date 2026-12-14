import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import {
  SlackApiError,
  getSlackPermalink,
  openSlackDm,
  postSlackMessage
} from "@/modules/slack/lib/slack-client";
import { SlackConfigError, getSlackOwnerUserIdFromEnv } from "@/modules/slack/lib/slack-config";
import type { SlackLinkButton } from "@/modules/slack/lib/slack-message-blocks";
import { resolveGithubLoginToSlackUserId } from "@/modules/slack/lib/slack-github-user-resolve";
import {
  findSlackPrivateMessageDedupe,
  insertSlackPrivateMessageDedupe
} from "@/modules/slack/lib/slack-private-message-repository";

const PRIVATE_MESSAGE_SLACK_OPTS = { unfurlLinks: false, unfurlMedia: false } as const;

export type SendPrivateSlackMessageInput = {
  text: string;
  threadTs?: string;
  dedupeKey?: string;
  markdown?: boolean;
  buttons?: SlackLinkButton[];
};

export type SendPrivateSlackMessageResult = {
  ok: true;
  channel: string;
  ts: string;
  permalink: string | null;
  skipped: boolean;
};

export async function resolveSlackOwnerUserId(): Promise<string> {
  const fromEnv = getSlackOwnerUserIdFromEnv();
  if (fromEnv) {
    return fromEnv;
  }

  const login = await getGithubLogin();
  if (!login) {
    throw new SlackConfigError(
      "Configure SLACK_OWNER_USER_ID no .env ou faça login no GitHub para resolver o dono do PR Flow."
    );
  }

  const slackId = await resolveGithubLoginToSlackUserId(login);
  if (!slackId) {
    throw new SlackConfigError(
      `Não foi possível mapear o login GitHub "${login}" para um usuário do Slack. Configure SLACK_OWNER_USER_ID.`
    );
  }
  return slackId;
}

export async function sendPrivateSlackMessage(
  input: SendPrivateSlackMessageInput
): Promise<SendPrivateSlackMessageResult> {
  const dedupeKey = input.dedupeKey?.trim() || undefined;
  if (dedupeKey) {
    const existing = findSlackPrivateMessageDedupe(dedupeKey);
    if (existing) {
      return {
        ok: true,
        channel: existing.channel,
        ts: existing.ts,
        permalink: existing.permalink,
        skipped: true
      };
    }
  }

  const ownerId = await resolveSlackOwnerUserId();
  const channel = await openSlackDm(ownerId);
  const posted = await postSlackMessage({
    channel,
    text: input.text,
    threadTs: input.threadTs,
    markdown: input.markdown,
    buttons: input.buttons,
    ...PRIVATE_MESSAGE_SLACK_OPTS
  });

  const ts = posted.ts;
  if (!ts) {
    throw new SlackApiError("A API do Slack não devolveu o timestamp da mensagem.");
  }

  const permalink = await getSlackPermalink(channel, ts);

  if (dedupeKey) {
    insertSlackPrivateMessageDedupe({
      dedupeKey,
      channel,
      ts,
      permalink
    });
  }

  return {
    ok: true,
    channel,
    ts,
    permalink,
    skipped: false
  };
}
