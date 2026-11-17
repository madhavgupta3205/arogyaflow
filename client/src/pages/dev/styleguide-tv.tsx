import { PublicShell } from '@/components/layout/public-shell';
import { cn } from '@/lib/utils';
import { HINDI_SAMPLES } from './sample-data';

// TV board shell sample at 1920×1080: one column per department, no scrolling,
// no hover. The newest call gets a teal left bar (for 10 s in the real board).

const COLUMNS = [
  {
    dept: HINDI_SAMPLES.depts[0],
    now: 'M-023',
    room: 'Room 101',
    newest: true,
    next: ['M-024', 'M-026', 'M-027'],
    review: ['M-007'],
  },
  {
    dept: HINDI_SAMPLES.depts[1],
    now: 'O-011',
    room: 'Room 201',
    newest: false,
    next: ['O-012', 'O-014'],
    review: ['O-003', 'O-005'],
  },
  {
    dept: HINDI_SAMPLES.depts[2],
    now: null,
    room: 'Room 301',
    newest: false,
    next: [],
    review: [],
  },
];

export default function StyleguideTv() {
  return (
    <PublicShell variant="tv" title="OPD · Now calling" headerEnd="10:42">
      <div className="grid h-full grid-cols-3 divide-x divide-tv-border">
        {COLUMNS.map((col) => (
          <section key={col.dept.code} className="flex min-w-0 flex-col gap-8 px-12 py-10">
            <header>
              <h2 className="truncate text-tv-label font-semibold">{col.dept.en}</h2>
              <p lang="hi" className="truncate text-tv-label text-tv-muted">
                {col.dept.hi}
              </p>
            </header>

            <div
              className={cn(
                'relative rounded-lg bg-tv-panel px-8 py-6',
                col.newest &&
                  'before:absolute before:inset-y-0 before:left-0 before:w-2 before:rounded-l-lg before:bg-tv-highlight',
              )}
            >
              <p className="text-tv-label text-tv-muted">Now calling</p>
              {col.now ? (
                <>
                  <p className="font-mono text-tv-now font-semibold whitespace-nowrap tabular-nums">
                    {col.now}
                  </p>
                  <p className="text-tv-label">{col.room}</p>
                </>
              ) : (
                <p className="mt-4 text-tv-label">No one called yet</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-8">
              <div>
                <p className="text-tv-label text-tv-muted">Next</p>
                {col.next.length ? (
                  <ul className="mt-2 space-y-1">
                    {col.next.map((t) => (
                      <li
                        key={t}
                        className="font-mono text-token font-semibold whitespace-nowrap tabular-nums"
                      >
                        {t}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-tv-label">None waiting</p>
                )}
              </div>
              <div>
                <p className="text-tv-label text-tv-muted">Review</p>
                {col.review.length ? (
                  <ul className="mt-2 space-y-1">
                    {col.review.map((t) => (
                      <li
                        key={t}
                        className="font-mono text-token font-semibold whitespace-nowrap tabular-nums"
                      >
                        {t}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-tv-label">None waiting</p>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>
    </PublicShell>
  );
}
