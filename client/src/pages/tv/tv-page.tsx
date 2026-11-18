import * as React from 'react';
import { useLocation } from 'react-router-dom';
import { useTvBoard } from '@/api/queries';
import type { TvBoard, TvColumn, VisitCalledPayload } from '@/api/types';
import { PublicShell } from '@/components/layout/public-shell';
import { useEnglishT, useHindiT } from '@/i18n/use-staff-t';
import { useLiveUpdates, useNow } from '@/hooks/use-socket';
import { useTvVoice } from '@/hooks/use-speech';
import { formatClock } from '@/lib/format';
import { tvRooms } from '@/lib/socket-invalidation';
import { isFresh, parseDeptFilter, TICKER_MS, tickerItems } from '@/lib/tv';
import { cn } from '@/lib/utils';

// §11.6 TV board (/tv, ?dept=M,O): 1920×1080, dark, bilingual, no scrolling, no hover.
// Rows: dept · Now calling (last 3) · Urgent care · General · Reports review (next 8 each).
// Tokens and room numbers only — never names, scores or symptoms (§13 F7).
// Tokens are Plex Sans with tabular figures: in Plex Mono "O-043" reads as "0-043".

type T = ReturnType<typeof useEnglishT>;

const LANES = [
  { key: 'URGENT_CARE', pick: (c: TvColumn) => c.nextUrgent },
  { key: 'GENERAL', pick: (c: TvColumn) => c.nextGeneral },
  { key: 'REPORTS_REVIEW', pick: (c: TvColumn) => c.nextReview },
] as const;

function RowLabel({ en, hi, className }: { en: string; hi: string; className?: string }) {
  return (
    <div className={cn('flex flex-col justify-center border-b border-tv-border px-6', className)}>
      <p className="text-tv-label font-semibold">{en}</p>
      <p lang="hi" className="text-tv-label text-tv-muted">
        {hi}
      </p>
    </div>
  );
}

function NowCalling({ col, now, t, hi }: { col: TvColumn; now: Date; t: T; hi: T }) {
  const [newest, ...older] = col.lastCalls;
  const fresh = isFresh(newest?.calledAt, now);
  return (
    <div
      data-testid={`tv-now-${col.dept}`}
      data-fresh={fresh || undefined}
      className={cn(
        'relative flex min-w-0 flex-col justify-center border-b border-l border-tv-border px-6',
        fresh &&
          'bg-tv-panel before:absolute before:inset-y-0 before:left-0 before:w-2 before:bg-tv-highlight',
      )}
    >
      {newest ? (
        <>
          <p className="font-sans text-tv-now font-semibold whitespace-nowrap tabular-nums">
            {newest.token}
          </p>
          <p className="truncate text-tv-lane font-semibold">
            {t('tv.room', { room: newest.roomCode })}
            <span lang="hi" className="text-tv-muted">
              {' · '}
              {hi('tv.room', { room: newest.roomCode })}
            </span>
          </p>
        </>
      ) : (
        <div className="flex flex-col">
          <p className="text-tv-label">{t('tv.noCalls')}</p>
          <p lang="hi" className="text-tv-label text-tv-muted">
            {hi('tv.noCalls')}
          </p>
        </div>
      )}
      {col.onBreak ? (
        <div
          data-testid={`tv-break-${col.dept}`}
          className="mt-2 rounded-md border border-tv-border bg-tv-panel px-4 py-1"
        >
          <p className="text-tv-label font-semibold">{t('tv.onBreak')}</p>
          <p lang="hi" className="text-tv-label">
            {hi('tv.onBreak')}
          </p>
        </div>
      ) : older.length ? (
        <ul className="mt-1 flex flex-col">
          {older.map((c) => (
            <li
              key={`${c.token}-${c.calledAt}`}
              className="font-sans text-tv-lane whitespace-nowrap text-tv-muted tabular-nums"
            >
              {c.token} → {c.roomCode}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LaneCell({ tokens, t, hi, testId }: { tokens: string[]; t: T; hi: T; testId: string }) {
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 items-center border-b border-l border-tv-border px-6 py-2"
    >
      {tokens.length ? (
        <ul className="flex flex-wrap content-center gap-x-4">
          {tokens.map((tok) => (
            <li
              key={tok}
              className="w-[158px] font-sans text-tv-lane font-semibold whitespace-nowrap tabular-nums"
            >
              {tok}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-tv-label text-tv-muted">
          {t('tv.noneWaiting')} · <span lang="hi">{hi('tv.noneWaiting')}</span>
        </p>
      )}
    </div>
  );
}

function Ticker({ board, t, hi }: { board: TvBoard | undefined; t: T; hi: T }) {
  const settings = board?.settings;
  const items = React.useMemo(() => (settings ? tickerItems(settings) : []), [settings]);
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    const id = window.setInterval(() => setI((n) => n + 1), TICKER_MS);
    return () => window.clearInterval(id);
  }, []);
  if (!items.length) return null;
  const item = items[i % items.length]!;
  const text = (item.lang === 'hi' ? hi : t)(item.key, item.values);
  return (
    <p
      key={i}
      lang={item.lang}
      data-testid="tv-ticker"
      className="truncate text-tv-label motion-safe:animate-fade-in"
    >
      {text}
    </p>
  );
}

function SoundControl({ voice, t, hi }: { voice: ReturnType<typeof useTvVoice>; t: T; hi: T }) {
  if (voice.unsupported) return null;
  if (!voice.ready) {
    // E28: browsers allow speech only after a click.
    return (
      <button
        type="button"
        onClick={voice.enable}
        data-testid="tv-enable-sound"
        className="h-14 cursor-pointer rounded-md bg-primary px-6 text-tv-label font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-tv-bg focus-visible:outline-none"
      >
        {t('tv.enableSound')} · <span lang="hi">{hi('tv.enableSound')}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={voice.on}
      onClick={() => voice.setOn(!voice.on)}
      data-testid="tv-sound-toggle"
      className="h-14 cursor-pointer rounded-md border border-tv-border px-6 text-tv-label focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {voice.on ? t('tv.soundOn') : t('tv.soundOff')} ·{' '}
      <span lang="hi">{voice.on ? hi('tv.soundOn') : hi('tv.soundOff')}</span>
    </button>
  );
}

export default function TvPage() {
  const t = useEnglishT();
  const hi = useHindiT();
  const { search } = useLocation();
  const depts = React.useMemo(() => parseDeptFilter(search), [search]);
  const query = useTvBoard(depts);
  const board = query.data;
  const now = useNow(1000);
  const voice = useTvVoice();

  // §14.2: each call is announced (queued, never overlapping) while sound is on.
  const ttsOrder = React.useRef<string[]>(['hi', 'en']);
  React.useEffect(() => {
    if (board) ttsOrder.current = board.settings.ttsOrder;
  }, [board]);
  const { on: soundOn, announce } = voice;
  const onEvent = React.useCallback(
    (event: string, payload: unknown) => {
      if (event !== 'visit:called' || !soundOn) return;
      const p = payload as Partial<VisitCalledPayload> | null;
      if (p?.token && p.roomCode)
        announce({ token: p.token, roomCode: p.roomCode }, ttsOrder.current);
    },
    [soundOn, announce],
  );
  const connected = useLiveUpdates(tvRooms(depts), { auth: false, onEvent });

  React.useEffect(() => {
    document.title = `${t('tv.title')} · ${t('common.hospitalName')}`;
  }, [t]);

  const header = (
    <>
      {!connected ? (
        <span data-testid="tv-reconnecting" className="text-tv-muted">
          {t('tv.reconnecting')} · <span lang="hi">{hi('tv.reconnecting')}</span>
        </span>
      ) : null}
      <SoundControl voice={voice} t={t} hi={hi} />
      <span className="font-mono font-semibold">{formatClock(now)}</span>
    </>
  );

  const title = (
    <>
      {t('common.hospitalName')} · {t('tv.title')}
      <span lang="hi" className="font-normal text-tv-muted">
        {' · '}
        {hi('common.hospitalName')}
      </span>
    </>
  );

  return (
    <PublicShell
      variant="tv"
      title={title}
      headerEnd={header}
      showCursor={!voice.ready}
      footer={<Ticker board={board} t={t} hi={hi} />}
    >
      {board ? (
        <div
          data-testid="tv-board"
          className="grid h-full"
          style={{
            gridTemplateColumns: `200px repeat(${board.depts.length}, minmax(0, 1fr))`,
            gridTemplateRows: '88px 312px repeat(3, minmax(0, 1fr))',
          }}
        >
          {/* Row 1: dept names */}
          <div className="border-b border-tv-border" />
          {board.depts.map((col) => (
            <div
              key={col.dept}
              data-testid={`tv-col-${col.dept}`}
              className="flex min-w-0 flex-col justify-center border-b border-l border-tv-border px-6"
            >
              <h2 className="truncate text-tv-label font-semibold">{col.name}</h2>
              <p lang="hi" className="truncate text-tv-label text-tv-muted">
                {col.nameHi}
              </p>
            </div>
          ))}

          {/* Row 2: Now calling */}
          <RowLabel en={t('tv.nowCalling')} hi={hi('tv.nowCalling')} />
          {board.depts.map((col) => (
            <NowCalling key={col.dept} col={col} now={now} t={t} hi={hi} />
          ))}

          {/* Rows 3–5: lanes */}
          {LANES.map((lane) => (
            <React.Fragment key={lane.key}>
              <RowLabel en={t(`tv.lane.${lane.key}`)} hi={hi(`tv.lane.${lane.key}`)} />
              {board.depts.map((col) => (
                <LaneCell
                  key={col.dept}
                  tokens={lane.pick(col)}
                  t={t}
                  hi={hi}
                  testId={`tv-lane-${col.dept}-${lane.key}`}
                />
              ))}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2">
          {query.isError ? (
            <>
              <p role="alert" className="text-tv-label">
                {t('tv.error')}
              </p>
              <p lang="hi" className="text-tv-label text-tv-muted">
                {hi('tv.error')}
              </p>
            </>
          ) : (
            <>
              <p className="text-tv-label">{t('tv.loading')}</p>
              <p lang="hi" className="text-tv-label text-tv-muted">
                {hi('tv.loading')}
              </p>
            </>
          )}
        </div>
      )}
    </PublicShell>
  );
}
