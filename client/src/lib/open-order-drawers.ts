// Prompt 8 follow-up: which order drawers are open right now (by orderId). A failed
// Mark completed / Cancel test shows its error inside the drawer while that drawer is
// open, and as a toast only if the drawer has already closed (the toast comes from the
// mutation hook, which outlives the drawer).
const open = new Map<string, number>();

/** Marks the drawer for `orderId` as open; returns the function that marks it closed. */
export function markOrderDrawerOpen(orderId: string): () => void {
  open.set(orderId, (open.get(orderId) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (open.get(orderId) ?? 1) - 1;
    if (n > 0) open.set(orderId, n);
    else open.delete(orderId);
  };
}

export function isOrderDrawerOpen(orderId: string): boolean {
  return open.has(orderId);
}
