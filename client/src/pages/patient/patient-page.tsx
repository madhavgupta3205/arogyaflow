import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '@/api/client';
import { usePublicVisit } from '@/api/queries';
import type { PublicVisitCard } from '@/api/types';
import { PublicShell } from '@/components/layout/public-shell';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useCalledAlert } from '@/hooks/use-alert';
import { useLiveUpdates, useNow } from '@/hooks/use-socket';
import { calledAlertKey, canBeCalled, shouldAlert, type Lang } from '@/lib/patient-status';
import { patientRooms } from '@/lib/socket-invalidation';
import { CalledOverlay } from './called-overlay';
import { StatusCard } from './status-card';
import { Timeline } from './timeline';

// §11.5 Patient page (/p/:publicId): public, mobile-first, EN/हिंदी.

interface ReferredState {
  referredFrom?: string;
}

function isCard(d: unknown): d is PublicVisitCard {
  return !!d && typeof d === 'object' && 'status' in d;
}

export default function PatientPage() {
  const { publicId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'hi' ? 'hi' : 'en';
  const navigate = useNavigate();
  const location = useLocation();
  const referred = !!(location.state as ReferredState | null)?.referredFrom;

  const query = usePublicVisit(publicId);
  const data = query.data;
  const card = isCard(data) ? data : null;
  const now = useNow(1000);
  const alert = useCalledAlert();
  const fireAlert = alert.fire;

  // E26 / §12.2: an old link after a referral follows to the new visit.
  const redirectTo = data && 'redirectTo' in data ? data.redirectTo : null;
  React.useEffect(() => {
    if (redirectTo) {
      navigate(`/p/${redirectTo}`, { replace: true, state: { referredFrom: publicId } });
    }
  }, [redirectTo, navigate, publicId]);

  // §15: own visit room + own dept (so "ahead" is live). Reconnect refetches (E25).
  const connected = useLiveUpdates(patientRooms(publicId, card?.dept.code ?? null), {
    auth: false,
  });

  // Beep + vibrate once per call while the page is open. Keyed by the latest CALLED time,
  // so a second call alerts even if the phone was offline through MISSED → rejoin.
  const lastAlerted = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!card) return;
    if (shouldAlert(lastAlerted.current, card)) {
      fireAlert();
      lastAlerted.current = calledAlertKey(card);
    }
  }, [card, fireAlert]);

  React.useEffect(() => {
    document.title = card?.token
      ? `${card.token} · ${t('patient.pageTitle')}`
      : t('patient.pageTitle');
  }, [card?.token, t]);

  const notFound = query.error instanceof ApiError && query.error.status === 404 && !card;

  return (
    <PublicShell variant="mobile">
      {!connected ? (
        <div data-testid="reconnecting">
          <Notice tone="info" className="text-public">
            {t('patient.reconnecting')}
          </Notice>
        </div>
      ) : null}

      {card ? (
        <>
          {referred ? (
            <Notice tone="info" className="text-public">
              {t('patient.referred', { dept: lang === 'hi' ? card.dept.nameHi : card.dept.name })}
            </Notice>
          ) : null}
          {card.almostTurn ? (
            <div
              role="status"
              data-testid="almost-turn"
              className="rounded-lg border-2 border-status-attention-dot bg-status-attention-bg px-4 py-3 font-semibold text-status-attention-fg"
            >
              {t('patient.almostTurn')}
            </div>
          ) : null}
          <StatusCard card={card} now={now} lang={lang} />
          {canBeCalled(card.status) ? (
            alert.enabled ? (
              <p role="status" className="px-1 text-base text-muted-foreground">
                {t('patient.alerts.on')}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <Button
                  size="touch"
                  variant="outline"
                  className="w-full"
                  onClick={alert.enable}
                  data-testid="alerts-on"
                >
                  {t('patient.alerts.turnOn')}
                </Button>
                <p className="px-1 text-base text-muted-foreground">{t('patient.alerts.help')}</p>
              </div>
            )
          ) : null}
          <Timeline card={card} now={now} lang={lang} />
          {card.status === 'CALLED' ? (
            <CalledOverlay card={card} lang={lang} connected={connected} />
          ) : null}
        </>
      ) : notFound ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <p role="alert" className="font-semibold">
            {t('patient.notFound')}
          </p>
        </section>
      ) : query.isError ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <p role="alert" className="text-error-text">
            {t('patient.error')}
          </p>
        </section>
      ) : (
        <section
          aria-busy="true"
          aria-label={t('patient.loading')}
          className="rounded-lg border border-border bg-surface p-5"
        >
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-3 h-12 w-36" />
          <Skeleton className="mt-3 h-4 w-48" />
          <Skeleton className="mt-6 h-6 w-56" />
          <p className="sr-only">{t('patient.loading')}</p>
        </section>
      )}

      <footer className="mt-4 flex flex-col items-start gap-1 border-t border-border pt-4">
        <p className="font-semibold">{t('common.hospitalName')}</p>
        <Link
          to="/rules"
          className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t('patient.rulesLink')}
        </Link>
      </footer>
    </PublicShell>
  );
}
