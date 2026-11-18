import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { setLanguage, type Language } from '@/i18n';
import { cn } from '@/lib/utils';

// arogya-ui §3 public screens.
//  mobile — Patient page: single column, status card first, ≥ 48 px tap targets,
//           language toggle top-right, no navigation menu. Base 17 px.
//  tv     — TV board 1920×1080: slate-950, white text, no scrolling, no hover states.

interface PublicShellProps {
  variant: 'mobile' | 'tv';
  /** TV only: right side of the header (e.g. the clock). */
  headerEnd?: React.ReactNode;
  /** TV only: header title. */
  title?: React.ReactNode;
  /** TV only: show the mouse pointer (until sound is enabled, E28). */
  showCursor?: boolean;
  /** TV only: a footer band (e.g. the ticker). */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function PublicShell({
  variant,
  headerEnd,
  title,
  showCursor = false,
  footer,
  children,
}: PublicShellProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'hi' ? 'hi' : 'en';

  if (variant === 'tv') {
    return (
      <TvStage showCursor={showCursor}>
        <div lang={lang} className="flex h-full w-full flex-col">
          <header className="flex h-20 shrink-0 items-center justify-between gap-8 border-b border-tv-border px-12">
            <span className="min-w-0 truncate text-tv-label font-semibold">
              {title ?? t('common.appName')}
            </span>
            {headerEnd ? (
              <div className="flex shrink-0 items-center gap-8 text-tv-label tabular-nums">
                {headerEnd}
              </div>
            ) : null}
          </header>
          <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
          {footer ? (
            <footer className="flex h-[72px] shrink-0 items-center border-t border-tv-border px-12">
              {footer}
            </footer>
          ) : null}
        </div>
      </TvStage>
    );
  }

  return (
    <div lang={lang} className="min-h-dvh bg-surface-subtle text-public">
      <header className="mx-auto flex h-16 w-full max-w-[480px] items-center justify-between gap-3 px-4">
        <span className="text-base font-semibold">{t('common.appName')}</span>
        <LanguageToggle />
      </header>
      <main className="mx-auto flex w-full max-w-[480px] flex-col gap-4 px-4 pb-8">{children}</main>
    </div>
  );
}

// The TV board is laid out on a fixed 1920×1080 stage and scaled to fit the
// screen (letterboxed), so a 1366×768 TV shows the same board as a 1080p one.
const STAGE_W = 1920;
const STAGE_H = 1080;

function useStageScale(): number {
  const [scale, setScale] = React.useState(() =>
    typeof window === 'undefined'
      ? 1
      : Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H),
  );
  React.useEffect(() => {
    const update = () =>
      setScale(Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H));
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return scale;
}

function TvStage({ children, showCursor }: { children: React.ReactNode; showCursor: boolean }) {
  const scale = useStageScale();
  return (
    <div
      className={cn(
        'flex h-dvh w-full items-center justify-center overflow-hidden bg-tv-bg text-tv-fg select-none',
        !showCursor && 'cursor-none',
      )}
    >
      <div
        className="shrink-0 overflow-hidden"
        style={{ width: STAGE_W * scale, height: STAGE_H * scale }}
      >
        <div
          className="origin-top-left"
          style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

const OPTIONS: { lng: Language; label: string }[] = [
  { lng: 'en', label: 'English' },
  { lng: 'hi', label: 'हिन्दी' },
];

export function LanguageToggle({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('common.language')}
      className={cn(
        'inline-flex overflow-hidden rounded-md border border-input bg-surface',
        className,
      )}
    >
      {OPTIONS.map(({ lng, label }) => {
        const selected = i18n.language === lng;
        return (
          <button
            key={lng}
            type="button"
            lang={lng}
            aria-pressed={selected}
            onClick={() => setLanguage(lng)}
            className={cn(
              'h-12 min-w-12 cursor-pointer px-3 text-base transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none',
              selected ? 'bg-foreground font-semibold text-background' : 'text-foreground',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
