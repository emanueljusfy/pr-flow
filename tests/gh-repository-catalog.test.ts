import { describe, expect, it } from "vitest";
import { buildRepositorySearchQuery } from "@/modules/settings/lib/gh-repository-catalog";

describe("buildRepositorySearchQuery", () => {
  it("uses repo:owner/name for full slugs", () => {
    expect(buildRepositorySearchQuery("jusfy/lilsuit")).toBe("repo:jusfy/lilsuit");
    expect(buildRepositorySearchQuery("  acme/app  ")).toBe("repo:acme/app");
  });

  it("passes free text through for GitHub search", () => {
    expect(buildRepositorySearchQuery("lilsuit")).toBe("lilsuit");
    expect(buildRepositorySearchQuery("")).toBe("");
  });
});
