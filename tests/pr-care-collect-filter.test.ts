import { describe, expect, it } from "vitest";
import { filterCareSearchHits } from "@/modules/pr-care/lib/collect";

describe("filterCareSearchHits", () => {
  it("keeps only careEnabled repositories", () => {
    const hits = [
      { repository: { name: "jusfy-lawsuit" }, number: 1 },
      { repository: { name: "jusfy-front" }, number: 2 },
      { repository: { name: "justracker-thanos" }, number: 3 }
    ];
    expect(filterCareSearchHits(hits, ["jusfy/jusfy-lawsuit"])).toEqual([
      { repository: { name: "jusfy-lawsuit" }, number: 1 }
    ]);
  });

  it("zero careEnabled yields empty collect", () => {
    const hits = [
      { repository: { name: "jusfy-lawsuit" }, number: 1 },
      { repository: { name: "jusfy-front" }, number: 2 }
    ];
    expect(filterCareSearchHits(hits, [])).toEqual([]);
  });
});
