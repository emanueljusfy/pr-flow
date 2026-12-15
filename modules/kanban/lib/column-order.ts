/**
 * Moves `draggedId` so it occupies the original index of `targetId` in `columnIds`.
 * Example: [A,B,C] drag A onto C → [B,C,A].
 * Returns null when ids are missing or identical (no-op).
 */
export function moveColumnIdToTargetIndex(
  columnIds: readonly string[],
  draggedId: string,
  targetId: string
): string[] | null {
  if (draggedId === targetId) {
    return null;
  }
  const from = columnIds.indexOf(draggedId);
  const targetIndex = columnIds.indexOf(targetId);
  if (from < 0 || targetIndex < 0) {
    return null;
  }
  const next = columnIds.slice();
  next.splice(from, 1);
  next.splice(targetIndex, 0, draggedId);
  return next;
}
