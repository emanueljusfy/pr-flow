import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrDecisionsError } from "@/modules/pr-decisions/lib/pr-decisions-service";

const postPrDecisionsComment = vi.fn();

vi.mock("@/modules/pr-decisions/lib/pr-decisions-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/pr-decisions/lib/pr-decisions-service")>()),
  postPrDecisionsComment: (...args: unknown[]) => postPrDecisionsComment(...args)
}));
vi.mock("@/modules/app/lib/github-login-repository", () => ({ getGithubLogin: vi.fn() }));
vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const validBody = { repo: "jusfy-lawsuit", pr: 555, decisions: [{ id: "D1", action: "accept" }] };

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3847/api/prs/decisions", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3847", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

describe("POST /api/prs/decisions", () => {
  beforeEach(() => {
    postPrDecisionsComment.mockReset();
    postPrDecisionsComment.mockResolvedValue({
      commentUrl: "https://github.com/jusfy/jusfy-lawsuit/pull/555#issuecomment-1",
      prUrl: "https://github.com/jusfy/jusfy-lawsuit/pull/555",
      body: "aceito D1"
    });
  });

  it("posts with a valid same-origin JSON request", async () => {
    const { POST } = await import("@/app/api/prs/decisions/route");
    const response = await POST(request(validBody, { origin: "http://localhost:3847" }));
    expect(response.status).toBe(200);
    expect((await response.json()).commentUrl).toMatch(/issuecomment-1$/);
    expect(postPrDecisionsComment).toHaveBeenCalledWith(validBody);
  });

  it("rejects cross-site, non-JSON and invalid requests without posting", async () => {
    const { POST } = await import("@/app/api/prs/decisions/route");
    const cases: Array<{ label: string; req: Request; status: number }> = [
      { label: "other origin", req: request(validBody, { origin: "https://evil.example" }), status: 403 },
      { label: "text/plain", req: request(validBody, { "content-type": "text/plain" }), status: 403 },
      { label: "bad json", req: request("{"), status: 400 },
      { label: "bad repo", req: request({ ...validBody, repo: "jusfy/x" }), status: 400 },
      {
        label: "other without text",
        req: request({ ...validBody, decisions: [{ id: "D1", action: "other" }] }),
        status: 400
      }
    ];
    for (const testCase of cases) {
      const response = await POST(testCase.req);
      expect(response.status, testCase.label).toBe(testCase.status);
      expect((await response.json()).error, testCase.label).toEqual(expect.any(String));
    }
    expect(postPrDecisionsComment).not.toHaveBeenCalled();
  });

  it("maps service refusals to HTTP status", async () => {
    const { POST } = await import("@/app/api/prs/decisions/route");
    const cases: Array<{ code: ConstructorParameters<typeof PrDecisionsError>[1]; status: number }> = [
      { code: "not_author", status: 403 },
      { code: "not_open", status: 409 },
      { code: "already_decided", status: 409 },
      { code: "no_login", status: 503 },
      { code: "unauthenticated", status: 401 },
      { code: "gh_failed", status: 502 }
    ];
    for (const testCase of cases) {
      postPrDecisionsComment.mockRejectedValueOnce(new PrDecisionsError(`erro ${testCase.code}`, testCase.code));
      const response = await POST(request(validBody));
      expect(response.status, testCase.code).toBe(testCase.status);
      expect(await response.json(), testCase.code).toEqual({ error: `erro ${testCase.code}`, code: testCase.code });
    }
  });
});
