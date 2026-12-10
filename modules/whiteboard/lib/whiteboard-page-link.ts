/** Path + query that opens a whiteboard page (Landing door: `/whiteboard?page=<pageId>`). */
export function whiteboardPageUrl(pageId: string): string {
  return `/whiteboard?page=${encodeURIComponent(pageId)}`;
}

/**
 * Returns the page id when `href` is a whiteboard page link, otherwise null.
 * Accepts relative paths and absolute URLs whose path is `/whiteboard`.
 */
export function parseWhiteboardPageHref(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed, "http://pr-flow.local");
    if (url.pathname !== "/whiteboard") {
      return null;
    }
    const page = url.searchParams.get("page");
    if (page === null) {
      return null;
    }
    const pageId = page.trim();
    return pageId.length > 0 ? pageId : null;
  } catch {
    return null;
  }
}
