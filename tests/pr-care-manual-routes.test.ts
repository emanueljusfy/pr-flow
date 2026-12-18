import { beforeEach, describe, expect, it, vi } from "vitest";

const submitCareFeedback = vi.fn();
const postCareManualReply = vi.fn();
const writeSystemLog = vi.fn();

vi.mock("@/modules/pr-care/lib/manual-feedback", () => ({
  submitCareFeedback: (...args: unknown[]) => submitCareFeedback(...args)
}));
vi.mock("@/modules/pr-care/lib/manual-reply", () => ({
  postCareManualReply: (...args: unknown[]) => postCareManualReply(...args)
}));
vi.mock("@/modules/observability/lib/system-logger", () => ({
  writeSystemLogFireAndForget: (...args: unknown[]) => writeSystemLog(...args)
}));

const validFeedback = { repo: "jusfy-lawsuit-front", pr: 256, id: "D1", text: "ANALYZE ok" };
const validReply = { repo: "jusfy-lawsuit-front", pr: 256, id: "D1", text: "Rodei e deu certo." };

function request(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost:3847${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3847", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

beforeEach(() => {
  submitCareFeedback.mockReset();
  postCareManualReply.mockReset();
  writeSystemLog.mockReset();
});

describe("POST /api/prs/care/actions/feedback", () => {
  it("answers 202 to a valid feedback", async () => {
    submitCareFeedback.mockResolvedValue({ ok: true, status: "received", applying: true });
    const { POST } = await import("@/app/api/prs/care/actions/feedback/route");
    const response = await POST(request("/api/prs/care/actions/feedback", validFeedback, { origin: "http://localhost:3847" }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "received", applying: true });
    expect(submitCareFeedback).toHaveBeenCalledWith(validFeedback);
  });

  it("answers 400 to an invalid feedback body", async () => {
    submitCareFeedback.mockResolvedValue({ ok: false, code: "invalid", error: "Corpo inválido" });
    const { POST } = await import("@/app/api/prs/care/actions/feedback/route");
    const response = await POST(request("/api/prs/care/actions/feedback", { ...validFeedback, id: "X" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid" });
  });

  it("answers 404 and 409 for an unknown or closed item", async () => {
    const { POST } = await import("@/app/api/prs/care/actions/feedback/route");
    submitCareFeedback.mockResolvedValueOnce({ ok: false, code: "unknown_item", error: "x" });
    expect((await POST(request("/api/prs/care/actions/feedback", validFeedback))).status).toBe(404);
    submitCareFeedback.mockResolvedValueOnce({ ok: false, code: "closed", error: "x" });
    expect((await POST(request("/api/prs/care/actions/feedback", validFeedback))).status).toBe(409);
  });

  it("answers 403 to another origin or a non-JSON body", async () => {
    const { POST } = await import("@/app/api/prs/care/actions/feedback/route");
    const other = await POST(request("/api/prs/care/actions/feedback", validFeedback, { origin: "http://evil.test" }));
    expect(other.status).toBe(403);
    const plain = new Request("http://localhost:3847/api/prs/care/actions/feedback", {
      method: "POST",
      headers: { "content-type": "text/plain", host: "localhost:3847" },
      body: JSON.stringify(validFeedback)
    });
    expect((await POST(plain)).status).toBe(403);
    expect(submitCareFeedback).not.toHaveBeenCalled();
  });

  it("logs an unexpected error and answers 503", async () => {
    submitCareFeedback.mockRejectedValue(new Error("disco cheio"));
    const { POST } = await import("@/app/api/prs/care/actions/feedback/route");
    const response = await POST(request("/api/prs/care/actions/feedback", validFeedback));
    expect(response.status).toBe(503);
    expect(writeSystemLog).toHaveBeenCalledTimes(1);
    expect(writeSystemLog).toHaveBeenCalledWith(expect.objectContaining({ source: "api:prs-care-feedback", level: "error" }));
  });
});

describe("POST /api/prs/care/actions/reply", () => {
  it("answers 404 to a reply for an unknown item", async () => {
    postCareManualReply.mockResolvedValue({ ok: false, code: "unknown_item", error: "x" });
    const { POST } = await import("@/app/api/prs/care/actions/reply/route");
    const response = await POST(request("/api/prs/care/actions/reply", validReply));
    expect(response.status).toBe(404);
  });

  it("answers 502 when gh refuses the reply", async () => {
    postCareManualReply.mockResolvedValue({ ok: false, code: "gh_failed", error: "boom" });
    const { POST } = await import("@/app/api/prs/care/actions/reply/route");
    const response = await POST(request("/api/prs/care/actions/reply", validReply));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "gh_failed" });
  });

  it("answers 200 with the reply url and the re-request result", async () => {
    postCareManualReply.mockResolvedValue({ ok: true, replyUrl: "https://x#issuecomment-7", rereview: ["leo"], rereviewError: undefined });
    const { POST } = await import("@/app/api/prs/care/actions/reply/route");
    const response = await POST(request("/api/prs/care/actions/reply", validReply, { origin: "http://localhost:3847" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ replyUrl: "https://x#issuecomment-7", rereview: ["leo"] });
  });

  it("answers 403 to another origin", async () => {
    const { POST } = await import("@/app/api/prs/care/actions/reply/route");
    const response = await POST(request("/api/prs/care/actions/reply", validReply, { origin: "http://evil.test" }));
    expect(response.status).toBe(403);
    expect(postCareManualReply).not.toHaveBeenCalled();
  });

  it("logs an unexpected error and answers 502", async () => {
    postCareManualReply.mockRejectedValue(new Error("gh caiu"));
    const { POST } = await import("@/app/api/prs/care/actions/reply/route");
    const response = await POST(request("/api/prs/care/actions/reply", validReply));
    expect(response.status).toBe(502);
    expect(writeSystemLog).toHaveBeenCalledWith(expect.objectContaining({ source: "api:prs-care-reply", level: "error" }));
  });
});
