import { describe, expect, it } from "vitest";
import { GET as getBoardRoute } from "@/app/api/kanban/route";
import { POST as createCardRoute } from "@/app/api/kanban/cards/route";
import { POST as moveCardRoute } from "@/app/api/kanban/cards/[id]/move/route";
import { GET as eventsRoute } from "@/app/api/kanban/events/route";
import { getBoard } from "@/modules/kanban/lib/kanban-service";
import { withKanbanTestDb } from "./kanban-test-db";

const CLIENT = "browser-1";

function req(method: string, url: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

describe("kanban routes", () => {
  it("POST move card updates column and position", () =>
    withKanbanTestDb(async () => {
      const seeded = await getBoardRoute();
      expect(seeded.status).toBe(200);
      const { board } = await seeded.json();
      const from = board.columns[0].id as string;
      const to = board.columns[1].id as string;

      const created = await createCardRoute(
        req("POST", "/api/kanban/cards", { clientId: CLIENT, columnId: from, title: "Mover" })
      );
      expect(created.status).toBe(201);
      const { card } = await created.json();

      const moved = await moveCardRoute(
        req("POST", `/api/kanban/cards/${card.id}/move`, {
          clientId: CLIENT,
          columnId: to,
          position: 0
        }),
        ctx({ id: card.id })
      );
      expect(moved.status).toBe(200);
      const body = await moved.json();
      expect(body.card).toMatchObject({ id: card.id, columnId: to, position: 0, title: "Mover" });

      const after = getBoard();
      expect(after.columns[0].cards).toHaveLength(0);
      expect(after.columns[1].cards.map((item) => item.id)).toEqual([card.id]);
    }));

  it("events require clientId", () =>
    withKanbanTestDb(async () => {
      const missing = eventsRoute(req("GET", "/api/kanban/events"));
      expect(missing.status).toBe(400);
      expect((await missing.json()).error).toBe("invalid_body");
    }));
});
