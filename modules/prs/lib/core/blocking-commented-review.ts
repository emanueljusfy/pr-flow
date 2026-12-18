const BLOCKING_LINE = /^[ \t\-*#>]*🔴/u;
const NOT_APPROVED_YET = "ainda não aprovo";

/** A COMMENTED review body that blocks merge. Empty and mid-line markers do not. */
export function isBlockingCommentedReview(body: string): boolean {
  if (body.split(/\r?\n/).some((line) => BLOCKING_LINE.test(line))) {
    return true;
  }
  if (body.includes("COM-BLOQUEIO")) {
    return true;
  }
  return body.toLowerCase().includes(NOT_APPROVED_YET);
}
