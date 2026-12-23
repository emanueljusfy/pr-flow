import { createHash } from "node:crypto";

/**
 * JSON response with an ETag over the exact body, answering 304 when the client already holds
 * it. Hashing the body (not just the sync timestamp) also covers data merged in after the
 * sync, such as Slack shares and reminder schedules.
 */
export function jsonWithEtag(request: Request, body: unknown): Response {
  const json = JSON.stringify(body);
  const etag = `"${createHash("sha1").update(json).digest("base64url")}"`;
  const known = request.headers.get("if-none-match")?.replace(/^W\//, "");

  if (known === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }

  return new Response(json, {
    headers: { "Content-Type": "application/json", ETag: etag }
  });
}
