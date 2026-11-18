import { useTranslation } from 'react-i18next';
import type { PublicVisitCard } from '@/api/types';
import { LanguageToggle } from '@/components/layout/public-shell';
import { placeName, type Lang } from '@/lib/patient-status';

// §11.5 CALLED: a full-screen alert "Go to Room 102 now". The one place a pulse is
// allowed (arogya-ui §1). It stays until the status changes (consult starts or Not here);
// the language toggle stays reachable. It covers the page, so it repeats "Reconnecting…" (E25).

export function CalledOverlay({
  card,
  lang,
  connected,
}: {
  card: PublicVisitCard;
  lang: Lang;
  connected: boolean;
}) {
  const { t } = useTranslation();
  const room = placeName(card.room, lang);
  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="called-alert"
      lang={lang}
      className="fixed inset-0 z-50 flex flex-col bg-status-attention-bg text-status-attention-fg"
    >
      <div className="mx-auto flex h-16 w-full max-w-[480px] items-center justify-end px-4">
        <LanguageToggle />
      </div>
      <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center gap-4 px-6 pb-16">
        <p className="font-sans text-token font-semibold tabular-nums">{card.token}</p>
        <p className="text-alert font-semibold break-words motion-safe:animate-called">
          {room ? t('patient.called.title', { room }) : t('patient.called.noRoom')}
        </p>
        <p className="text-xl">{t('patient.called.body', { token: card.token ?? '' })}</p>
        <p className="text-public">{lang === 'hi' ? card.dept.nameHi : card.dept.name}</p>
        {!connected ? (
          <p
            role="status"
            data-testid="called-reconnecting"
            className="border-t border-status-attention-dot pt-3 text-public"
          >
            {t('patient.reconnecting')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
