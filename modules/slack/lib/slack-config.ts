export const SLACK_PR_CHANNEL_DEFAULT = "squad-jornada-pr";

/** Default allowlist for MCP thread tools (`read_slack_channel`, `reply_in_slack_thread`, `add_slack_reaction`). */
export const SLACK_THREAD_TOOL_CHANNELS_DEFAULT = "C0CCCPC3ALV";

export function getSlackBotToken(): string | null {
  const token = process.env.SLACK_BOT_OAUTH_TOKEN?.trim();
  return token ? token : null;
}

export function getSlackPrChannel(): string {
  const fromEnv = process.env.SLACK_PR_CHANNEL?.trim();
  return fromEnv || SLACK_PR_CHANNEL_DEFAULT;
}

/**
 * Channel IDs allowed for the Slack thread MCP tools.
 * From `SLACK_THREAD_TOOL_CHANNELS` (comma-separated); default is `#squad-gdc-pr`.
 */
export function getSlackThreadToolAllowedChannels(): string[] {
  const raw = process.env.SLACK_THREAD_TOOL_CHANNELS?.trim();
  const source = raw && raw.length > 0 ? raw : SLACK_THREAD_TOOL_CHANNELS_DEFAULT;
  return [...new Set(source.split(",").map((id) => id.trim()).filter(Boolean))];
}

export function isSlackThreadToolChannelAllowed(channelId: string): boolean {
  return getSlackThreadToolAllowedChannels().includes(channelId.trim());
}

export function getSlackPrShareChannels(): string[] {
  return [...new Set([getSlackPrChannel(), ...getSlackThreadToolAllowedChannels()])];
}

export function resolveSlackPrShareChannel(channel?: string | null): string {
  const wanted = channel?.trim();
  if (!wanted) {
    return getSlackPrChannel();
  }
  const allowed = getSlackPrShareChannels();
  if (!allowed.includes(wanted)) {
    throw new SlackConfigError(
      `O canal ${wanted} não está liberado para PRs. Liberados: ${allowed.join(", ")} (SLACK_PR_CHANNEL e SLACK_THREAD_TOOL_CHANNELS).`
    );
  }
  return wanted;
}

export function isSlackConfigured(): boolean {
  return Boolean(getSlackBotToken());
}

export function getSlackBotTokenOrThrow(): string {
  const token = getSlackBotToken();
  if (!token) {
    throw new SlackConfigError(
      "Configure SLACK_BOT_OAUTH_TOKEN no .env para enviar mensagens ao Slack."
    );
  }
  return token;
}

/** Optional fixed Slack user id for owner-only DMs (`send_private_message`). */
export function getSlackOwnerUserIdFromEnv(): string | null {
  const value = process.env.SLACK_OWNER_USER_ID?.trim();
  return value ? value : null;
}

export class SlackConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SlackConfigError";
  }
}
