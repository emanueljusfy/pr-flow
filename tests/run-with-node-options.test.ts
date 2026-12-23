import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_OLD_SPACE_SIZE_MB,
  buildNodeOptions
} from "../scripts/run-with-node-options.mjs";

describe("buildNodeOptions", () => {
  it("adds sqlite and the default heap cap when NODE_OPTIONS is empty", () => {
    expect(buildNodeOptions({})).toBe(
      `--experimental-sqlite --max-old-space-size=${DEFAULT_MAX_OLD_SPACE_SIZE_MB}`
    );
  });

  it("keeps an existing heap cap and still adds sqlite", () => {
    expect(
      buildNodeOptions({
        NODE_OPTIONS: "--max-old-space-size=4096"
      })
    ).toBe("--max-old-space-size=4096 --experimental-sqlite");
  });

  it("uses PR_FLOW_MAX_OLD_SPACE_SIZE when no heap cap is set", () => {
    expect(
      buildNodeOptions({
        NODE_OPTIONS: "--experimental-sqlite",
        PR_FLOW_MAX_OLD_SPACE_SIZE: "3072"
      })
    ).toBe("--experimental-sqlite --max-old-space-size=3072");
  });

  it("rejects a non-integer heap size", () => {
    expect(() =>
      buildNodeOptions({
        PR_FLOW_MAX_OLD_SPACE_SIZE: "6g"
      })
    ).toThrow(/PR_FLOW_MAX_OLD_SPACE_SIZE/);
  });
});
