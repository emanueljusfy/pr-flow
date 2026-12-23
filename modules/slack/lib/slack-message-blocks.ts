import * as z from "zod";

/** Block Kit limits: an `actions` block holds up to 25 elements; button text up to 75 chars; url up to 3000. */
export const SLACK_LINK_BUTTONS_MAX = 25;
export const SLACK_LINK_BUTTON_TEXT_MAX = 75;
export const SLACK_LINK_BUTTON_URL_MAX = 3000;
/** Block Kit `section` text limit. */
const SLACK_SECTION_TEXT_MAX = 3000;

export const slackLinkButtonSchema = z.object({
  text: z.string().trim().min(1).max(SLACK_LINK_BUTTON_TEXT_MAX).describe("Button label (1-75 chars)."),
  url: z
    .url({ protocol: /^https?$/ })
    .max(SLACK_LINK_BUTTON_URL_MAX)
    .describe("http(s) URL the button opens (up to 3000 chars).")
});

export const slackLinkButtonsSchema = z.array(slackLinkButtonSchema).max(SLACK_LINK_BUTTONS_MAX);

export type SlackLinkButton = z.infer<typeof slackLinkButtonSchema>;

type SlackBlock = Record<string, unknown>;

/** Splits mrkdwn into section-sized chunks, preferring line breaks. */
function splitSectionText(text: string): string[] {
  if (text.length <= SLACK_SECTION_TEXT_MAX) {
    return [text];
  }
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    let rest = line;
    while (rest.length > SLACK_SECTION_TEXT_MAX) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(rest.slice(0, SLACK_SECTION_TEXT_MAX));
      rest = rest.slice(SLACK_SECTION_TEXT_MAX);
    }
    const candidate = current ? `${current}\n${rest}` : rest;
    if (candidate.length > SLACK_SECTION_TEXT_MAX) {
      chunks.push(current);
      current = rest;
    } else {
      current = candidate;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Block Kit payload for `chat.postMessage`. Returns undefined when plain `text` is enough.
 * With buttons: text block (`markdown` or `section` mrkdwn) + one `actions` block of link buttons.
 */
export function buildSlackMessageBlocks(input: {
  text: string;
  markdown?: boolean;
  buttons?: SlackLinkButton[];
}): SlackBlock[] | undefined {
  const buttons = input.buttons ?? [];
  if (buttons.length === 0) {
    return input.markdown ? [{ type: "markdown", text: input.text }] : undefined;
  }

  const textBlocks: SlackBlock[] = input.markdown
    ? [{ type: "markdown", text: input.text }]
    : splitSectionText(input.text).map((chunk) => ({
        type: "section",
        text: { type: "mrkdwn", text: chunk }
      }));

  return [
    ...textBlocks,
    {
      type: "actions",
      elements: buttons.map((button, index) => ({
        type: "button",
        text: { type: "plain_text", text: button.text, emoji: true },
        url: button.url,
        action_id: `link_button_${index}`
      }))
    }
  ];
}
