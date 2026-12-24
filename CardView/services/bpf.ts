/**
 * Helpers for Business Process Flow stage ordering.
 *
 * The authoritative order of stages in a BPF lives in `workflow.clientdata`:
 * a JSON blob produced by the BPF designer that lists the steps (and their
 * stageIds) in visual order. Sorting `processstage` rows by `stagename`
 * (alphabetical) or `createdon` (designer-creation order) is a heuristic that
 * breaks the moment someone reorders or inserts a stage; clientdata does not.
 *
 * We don't try to fully parse the (versioned, evolving) BPF schema. Instead we
 * scan clientdata for GUIDs in order of first appearance, then filter against
 * the known `processstageid` set - any non-stage GUID drops out, any stage
 * that's present gets ordered by its position in the blob.
 */

const GUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Extract every GUID from a BPF clientdata blob, lowercased, dedup-keeping-first. */
export function extractGuidsInOrder(clientdata: string | null | undefined): string[] {
  if (!clientdata) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const matches = clientdata.match(GUID_RE) ?? [];
  for (const g of matches) {
    const k = g.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

/**
 * Reorder a list of stage rows to match the order they appear in `clientdata`.
 * Stages not referenced in clientdata are appended at the end in their input
 * order (defensive: never lose a stage even if the blob is incomplete).
 */
export function reorderStagesByClientData<T extends { processstageid: string }>(
  stages: T[],
  clientdata: string | null | undefined,
): T[] {
  const order = extractGuidsInOrder(clientdata);
  if (!order.length || !stages.length) return stages.slice();

  const byId = new Map<string, T>();
  stages.forEach((s) => byId.set(String(s.processstageid).toLowerCase(), s));

  const placed = new Set<string>();
  const front: T[] = [];
  for (const id of order) {
    const s = byId.get(id);
    if (s && !placed.has(id)) {
      placed.add(id);
      front.push(s);
    }
  }
  // Append any stages clientdata didn't mention, preserving input order.
  for (const s of stages) {
    const k = String(s.processstageid).toLowerCase();
    if (!placed.has(k)) front.push(s);
  }
  return front;
}
