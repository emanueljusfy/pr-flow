import { listPages } from "@/modules/whiteboard/lib/whiteboard-board-ops";
import { readWhiteboard } from "@/modules/whiteboard/lib/whiteboard-document-service";
import { whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(): Response {
  const pages = readWhiteboard((store) =>
    listPages(store).map((page) => ({
      id: page.id,
      name: page.name,
      shapeCount: page.shapeCount,
      url: whiteboardPageUrl(page.id)
    }))
  );
  return Response.json({ pages });
}
