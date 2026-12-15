import { describe, expect, it, vi } from "vitest";
import { openCareCard, type OpenCareCardDeps } from "@/modules/pr-care/lib/card-service";
import { buildCareDm } from "@/modules/pr-care/lib/dm";
import { createCareJiraCard } from "@/modules/pr-care/lib/jira";
import { listUnreportedCareCards, markCareCardsReported, saveCareState } from "@/modules/pr-care/lib/repository";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { NOW, careState } from "./pr-care-fixtures";

vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const BODY = {
  repo: "jusfy-lawsuit-front",
  pr: 256,
  ft: "FT-6161",
  decisionId: "d1",
  summary: "[Novo GDC] Eventos Segment do Confronto",
  description: "Por quê\n\nO que fazer"
};

function harness(overrides: Partial<OpenCareCardDeps> = {}) {
  const created: unknown[] = [];
  const sent: Array<{ text: string; dedupeKey?: string }> = [];
  const deps: OpenCareCardDeps = {
    now: () => NOW,
    jiraConfigured: () => true,
    createCard: async (card) => {
      created.push(card);
      return "FT-7000";
    },
    slackConfigured: () => true,
    sendDm: async (input) => {
      sent.push({ text: input.text, dedupeKey: input.dedupeKey });
      return { ok: true, channel: "D1", ts: "1", permalink: null, skipped: false };
    },
    ...overrides
  };
  return { deps, created, sent };
}

async function withDecision(run: () => Promise<void>) {
  await withAiReviewTestDb(async () => {
    const state = careState();
    state.prs["jusfy-lawsuit-front#256"] = {
      threads: {},
      conversation: {},
      decisions: { items: [{ id: "D1", what: "Eventos Segment" }], since: null, remindedOn: null, lastId: 1 }
    };
    await saveCareState(state);
    await run();
  });
}

describe("PR care cards", () => {
  it("opens the card once per decision, tells the owner and lists it in the next DM", async () => {
    await withDecision(async () => {
      const { deps, created, sent } = harness();
      const first = await openCareCard(BODY, deps);
      expect(first).toMatchObject({ ok: true, created: true, key: "FT-7000" });
      expect(created).toEqual([
        {
          sourceFt: "FT-6161",
          summary: BODY.summary,
          description: BODY.description,
          origin: expect.stringContaining("decisão D1 do PR https://github.com/jusfy/jusfy-lawsuit-front/pull/256")
        }
      ]);
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain("[FT-7000](");
      expect(sent[0].dedupeKey).toBe("pr-care-card:FT-7000");

      const again = await openCareCard(BODY, deps);
      expect(again).toMatchObject({ ok: true, created: false, key: "FT-7000" });
      expect(created).toHaveLength(1);
      expect(sent).toHaveLength(1);

      const cards = await listUnreportedCareCards();
      expect(cards).toEqual([{ prKey: "jusfy-lawsuit-front#256", decisionId: "D1", jiraKey: "FT-7000", summary: BODY.summary }]);
      const dm = buildCareDm({
        prs: [], before: careState(), after: careState(), results: new Map(), lanes: null, laneDaily: false,
        channel: null, cards, notes: [], baseUrl: "http://app", now: NOW
      });
      expect(dm.changed).toBe(true);
      expect(dm.main.text).toContain("🎫 **Card aberto:** [FT-7000](");
      await markCareCardsReported(["FT-7000"], NOW);
      expect(await listUnreportedCareCards()).toEqual([]);
    });
  });

  it("refuses a bad body, an unknown decision and a missing Jira without creating anything", async () => {
    await withDecision(async () => {
      const { deps, created, sent } = harness();
      expect(await openCareCard({ ...BODY, extra: 1 }, deps)).toMatchObject({ ok: false, code: "invalid" });
      expect(await openCareCard({ ...BODY, ft: "ft 1; rm" }, deps)).toMatchObject({ ok: false, code: "invalid" });
      expect(await openCareCard({ ...BODY, decisionId: "D2" }, deps)).toMatchObject({ ok: false, code: "unknown_decision" });
      expect(await openCareCard({ ...BODY, pr: 999 }, deps)).toMatchObject({ ok: false, code: "unknown_decision" });
      expect(await openCareCard(BODY, { ...deps, jiraConfigured: () => false })).toMatchObject({ ok: false, code: "jira_off" });
      expect(created).toEqual([]);
      expect(sent).toEqual([]);
    });
  });

  it("keeps the decision open when Jira fails and still answers when Slack fails", async () => {
    await withDecision(async () => {
      const failing = harness({
        createCard: async () => {
          throw new Error("400 campo obrigatório");
        }
      });
      expect(await openCareCard(BODY, failing.deps)).toMatchObject({ ok: false, code: "jira_failed", error: expect.stringContaining("400 campo") });
      expect(await listUnreportedCareCards()).toEqual([]);

      const noSlack = harness({
        sendDm: async () => {
          throw new Error("slack fora");
        }
      });
      expect(await openCareCard(BODY, noSlack.deps)).toMatchObject({ ok: true, created: true });
    });
  });

  it("creates the card beside the PR card and retries without the team field", async () => {
    const calls: Array<{ path: string; body?: Record<string, unknown> }> = [];
    const fetchJira = (async (path: string, init?: { body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as { fields: Record<string, unknown> }).fields : undefined;
      calls.push({ path, body });
      if (!init?.body) {
        return {
          fields: {
            project: { key: "FT" },
            issuetype: { id: "11658", subtask: false },
            parent: { key: "FT-3866" },
            assignee: { accountId: "acc" },
            customfield_10001: { id: "team-1" }
          }
        };
      }
      if (body?.customfield_10001) {
        throw new Error("team inválido");
      }
      return { key: "FT-7001" };
    }) as never;

    const key = await createCareJiraCard({ sourceFt: "FT-6161", summary: "Título", description: "A\n\nB", origin: "Origem" }, fetchJira);
    expect(key).toBe("FT-7001");
    expect(calls.map((call) => call.path)).toEqual([expect.stringContaining("/issue/FT-6161?fields="), "/issue", "/issue"]);
    expect(calls[1].body).toMatchObject({
      project: { key: "FT" },
      issuetype: { id: "11658" },
      summary: "Título",
      parent: { key: "FT-3866" },
      assignee: { accountId: "acc" },
      customfield_10001: "team-1"
    });
    expect(calls[2].body).not.toHaveProperty("customfield_10001");
    const description = calls[2].body?.description as { content: Array<{ content: Array<{ text: string }> }> };
    expect(description.content.map((node) => node.content[0].text)).toEqual(["A", "B", "Origem"]);
  });
});
