/**
 * Blocks cross-site form posts: JSON content type only, and same origin when the browser sends Origin.
 * Requests without Origin (curl, another agent, MCP) pass when the content type is JSON.
 */
export function isSameOriginJsonRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  try {
    return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host);
  } catch {
    return false;
  }
}
