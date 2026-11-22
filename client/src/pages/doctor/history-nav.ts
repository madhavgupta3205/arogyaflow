import * as React from 'react';

// Shared state between the case history card and the History list (§8A.7): a visit-ref
// chip expands that visit in History and scrolls to it, so every fact can be checked
// against the record in one click. Open/close lives here so the chip can open an item;
// the History list does the scrolling (a DOM side effect) when `target.nonce` changes.

export const HISTORY_HIGHLIGHT_MS = 2000;

export interface HistoryTarget {
  visitId: string;
  /** Changes on every click, so clicking the same chip twice scrolls again. */
  nonce: number;
}

export interface HistoryNav {
  openIds: ReadonlySet<string>;
  setOpen: (visitId: string, open: boolean) => void;
  /** Expand the visit in History and scroll to it. */
  show: (visitId: string) => void;
  target: HistoryTarget | null;
  /** The visit just shown, outlined for HISTORY_HIGHLIGHT_MS. */
  highlightId: string | null;
}

export function useHistoryNav(): HistoryNav {
  const [openIds, setOpenIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const [target, setTarget] = React.useState<HistoryTarget | null>(null);
  const [highlightId, setHighlightId] = React.useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const setOpen = React.useCallback((visitId: string, open: boolean) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (open) next.add(visitId);
      else next.delete(visitId);
      return next;
    });
  }, []);

  const show = React.useCallback(
    (visitId: string) => {
      setOpen(visitId, true);
      setTarget((prev) => ({ visitId, nonce: (prev?.nonce ?? 0) + 1 }));
      setHighlightId(visitId);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setHighlightId(null), HISTORY_HIGHLIGHT_MS);
    },
    [setOpen],
  );

  return { openIds, setOpen, show, target, highlightId };
}
