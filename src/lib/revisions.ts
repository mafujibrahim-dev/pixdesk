/** Revision counting. Pure. */

export type RevisionFact = {
  id: string;
  requestedOn: string;
  createdAt: string;
  countsAgainstIncluded: boolean;
};

export type RevisionSlot = {
  id: string;
  /** 1-based number among revisions that count, or null for ones that don't. */
  n: number | null;
  /** Beyond what the project includes: can be billed. */
  extra: boolean;
};

/** Numbers each counting revision in request order and marks those past `included` as extra. */
export function revisionSlots(revisions: RevisionFact[], included: number): RevisionSlot[] {
  const sorted = [...revisions].sort(
    (a, b) => a.requestedOn.localeCompare(b.requestedOn) || a.createdAt.localeCompare(b.createdAt),
  );
  let n = 0;
  return sorted.map((r) => {
    if (!r.countsAgainstIncluded) return { id: r.id, n: null, extra: false };
    n += 1;
    return { id: r.id, n, extra: n > included };
  });
}

/** "2 of 3 used", plus whether the next counting revision is the last included one or extra. */
export function revisionStatus(used: number, included: number) {
  return {
    used,
    included,
    left: Math.max(0, included - used),
    /** Exactly one included revision left. */
    lastOne: included > 0 && used === included - 1,
    over: used > included,
    atLimit: used >= included,
  };
}
