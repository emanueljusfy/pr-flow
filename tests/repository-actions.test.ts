import { describe, expect, it } from "vitest";
import { hasAnyRepositoryAction } from "@/modules/prs/lib/repository-actions";

describe("hasAnyRepositoryAction", () => {
  it("treats empty reviewAuthors as active review participation", () => {
    expect(
      hasAnyRepositoryAction({
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: []
      })
    ).toBe(true);
    expect(
      hasAnyRepositoryAction({
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: null
      })
    ).toBe(false);
  });
});
