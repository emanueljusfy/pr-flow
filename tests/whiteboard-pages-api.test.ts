import { describe, expect, it } from "vitest";
import { GET as getPages } from "@/app/api/whiteboard/pages/route";
import { createPage, createShapes } from "@/modules/whiteboard/lib/whiteboard-board-ops";
import { runWhiteboardOp } from "@/modules/whiteboard/lib/whiteboard-document-service";
import { whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";
import { whiteboardPagesResponseSchema } from "@/modules/whiteboard/lib/whiteboard-validation";
import { withWhiteboardTestDb } from "./whiteboard-test-db";

describe("GET /api/whiteboard/pages", () => {
  it("lists pages with url", () =>
    withWhiteboardTestDb(async () => {
      const created = runWhiteboardOp((store) => createPage(store, "Fluxo"));
      runWhiteboardOp((store) => createShapes(store, created.id, [{ type: "geo" }, { type: "note" }]));

      const response = getPages();
      expect(response.status).toBe(200);
      const body = whiteboardPagesResponseSchema.parse(await response.json());
      expect(body.pages.length).toBeGreaterThanOrEqual(2);
      const page = body.pages.find((entry) => entry.id === created.id);
      expect(page).toMatchObject({
        id: created.id,
        name: "Fluxo",
        shapeCount: 2,
        url: whiteboardPageUrl(created.id)
      });
      for (const entry of body.pages) {
        expect(entry.url).toBe(whiteboardPageUrl(entry.id));
      }
    }));
});
