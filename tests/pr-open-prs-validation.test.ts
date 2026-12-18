import { describe, expect, it, vi } from "vitest";
import { collectOpenPrsFromRepos } from "@/modules/prs/lib/gh-client";
import { openPullRequestsResponseSchema } from "@/modules/prs/lib/pr-open-prs-validation";

function page(review: Record<string, unknown>) {
  return {
    data: {
      repository: {
        pullRequests: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: "PR_117",
              number: 117,
              title: "FT-6201",
              url: "https://github.com/jusfy/customer-management-service/pull/117",
              reviews: { nodes: [review] }
            }
          ]
        }
      }
    }
  };
}

describe("openPullRequestsResponseSchema", () => {
  it("review body schema accepts string, null and omitted, and rejects a number", async () => {
    const withString = openPullRequestsResponseSchema.safeParse(
      page({ author: { login: "leocaldeirajusfy" }, state: "COMMENTED", body: "🔴 Bloqueante" })
    );
    const withNull = openPullRequestsResponseSchema.safeParse(
      page({ author: { login: "leocaldeirajusfy" }, state: "COMMENTED", body: null })
    );
    const omitted = openPullRequestsResponseSchema.safeParse(
      page({ author: { login: "leocaldeirajusfy" }, state: "COMMENTED" })
    );
    const withNumber = openPullRequestsResponseSchema.safeParse(
      page({ author: { login: "leocaldeirajusfy" }, state: "COMMENTED", body: 1 })
    );

    expect(withString.success).toBe(true);
    expect(withNull.success).toBe(true);
    expect(omitted.success).toBe(true);
    expect(withNumber.success).toBe(false);
    if (omitted.success) {
      expect(omitted.data.data?.repository?.pullRequests?.nodes?.[0]?.reviews?.nodes?.[0]?.body).toBeUndefined();
    }

    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "emanueljusfy", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({
        stdout: JSON.stringify(page({ author: { login: "leocaldeirajusfy" }, state: "COMMENTED" })),
        stderr: "",
        exitCode: 0
      });

    const result = await collectOpenPrsFromRepos(["jusfy/customer-management-service"], run);
    expect(result.prs[0].reviews[0]).not.toHaveProperty("body");
  });
});
