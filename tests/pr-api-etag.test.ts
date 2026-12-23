import { describe, expect, it } from "vitest";
import { jsonWithEtag } from "@/modules/prs/lib/pr-api-etag";

const body = { status: "ok", fetchedAt: "2026-08-03T12:00:00Z", githubLogin: "rigon", data: [] };

function request(etag?: string) {
  return new Request("http://localhost/api/prs", {
    headers: etag ? { "If-None-Match": etag } : {}
  });
}

describe("jsonWithEtag", () => {
  it("returns the body with an ETag when the client has no version", async () => {
    const response = jsonWithEtag(request(), body);

    expect(response.status).toBe(200);
    expect(response.headers.get("ETag")).toMatch(/^".+"$/);
    expect(await response.json()).toEqual(body);
  });

  it("answers 304 without a body when the client already holds the payload", async () => {
    const etag = jsonWithEtag(request(), body).headers.get("ETag")!;
    const response = jsonWithEtag(request(etag), body);

    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
  });

  it("changes the ETag when data merged after the sync changes", () => {
    const etag = jsonWithEtag(request(), body).headers.get("ETag")!;
    const enriched = { ...body, data: [{ id: "PR_1", slackShare: { sharedAt: "2026-08-03T12:01:00Z" } }] };
    const response = jsonWithEtag(request(etag), enriched);

    expect(response.status).toBe(200);
    expect(response.headers.get("ETag")).not.toBe(etag);
  });
});
