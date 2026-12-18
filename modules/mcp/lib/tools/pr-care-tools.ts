import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { errorToolResult, jsonToolResult } from "@/modules/mcp/lib/mcp-tool-result";
import { CARE_FEEDBACK_MAX } from "@/modules/pr-care/lib/domain";
import { submitCareFeedback } from "@/modules/pr-care/lib/manual-feedback";

export const SUBMIT_PR_CARE_FEEDBACK_DESCRIPTION =
  "Publishes the result of a manual action on one of the owner's PRs (the 'Retorno' of a manual item in PR Flow /prs/decisoes). " +
  "Use it after running the steps from the handoff prompt: pass the item id (D<n>) and the output or note as text. " +
  "PR Flow stores it and the routine drafts the reply for the owner to approve; this tool never posts on the PR.";

export const submitPrCareFeedbackInputSchema = {
  repo: z.string().trim().min(1).max(100).describe("Repository name in the jusfy org, e.g. lawsuit-front."),
  pr: z.number().int().positive().describe("Pull request number."),
  id: z.string().trim().describe("Manual item id, D<n>, as in the handoff prompt."),
  text: z
    .string()
    .trim()
    .min(1)
    .max(CARE_FEEDBACK_MAX)
    .describe(`Result of the steps: command output, observation or the reason it could not run (up to ${CARE_FEEDBACK_MAX} chars).`)
};

export function registerPrCareTools(server: McpServer): void {
  server.registerTool(
    "submit_pr_care_feedback",
    {
      title: "Submit the result of a manual PR action",
      description: SUBMIT_PR_CARE_FEEDBACK_DESCRIPTION,
      inputSchema: submitPrCareFeedbackInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    async ({ repo, pr, id, text }) => {
      const result = await submitCareFeedback({ repo, pr, id, text, source: "agent" });
      if (!result.ok) {
        return errorToolResult(result.error, { code: result.code });
      }
      return jsonToolResult({ status: result.status, applying: result.applying });
    }
  );
}
