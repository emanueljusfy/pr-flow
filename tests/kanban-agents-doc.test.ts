import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("AGENTS.md kanban route", () => {
  it("AGENTS.md mentions /kanban", () => {
    const text = fs.readFileSync(path.join(process.cwd(), "AGENTS.md"), "utf8");
    expect(text).toMatch(/\| `\/kanban` \|/);
    expect(text).toMatch(/\*_kanban_\*/);
  });
});
