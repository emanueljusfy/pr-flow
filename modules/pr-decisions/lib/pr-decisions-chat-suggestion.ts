import type { PrDecisionsChatSuggestionAction } from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

/** Whether a chat suggestion can be applied on this item kind. */
export function isCompatibleChatSuggestion(
  action: PrDecisionsChatSuggestionAction,
  manual: boolean
): boolean {
  if (action === "reject") {
    return true;
  }
  if (action === "done") {
    return manual;
  }
  if (action === "accept") {
    return !manual;
  }
  return false;
}
