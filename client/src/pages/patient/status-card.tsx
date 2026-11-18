import { useTranslation } from 'react-i18next';
import type { PublicVisitCard } from '@/api/types';
import { StatusChip } from '@/components/chips';
import { formatCountdown, formatDateIn } from '@/lib/format';
import { cardKind, estimateText, placeName, type CardKind, type Lang } from '@/lib/patient-status';
import { cn } from '@/lib/utils';

// §11.5 status card: one layout per status (and per outcome once COMPLETED).
// Shows only what the public card carries: token, dept, lane, room, tests (§13 F7).

function TokenBlock({ card, lang }: { card: PublicVisitCard; lang: Lang }) {
  const { t } = useTranslation();
  return (
    <div>
      <p className="text-base text-muted-foreground">{t('patient.yourToken')}</p>
      <p
        data-testid="patient-token"
        className="mt-1 font-sans text-token font-semibold whitespace-nowrap tabular-nums"
      >
        {card.token ?? '–'}
      </p>
      <p className="mt-2 font-semibold">{lang === 'hi' ? card.dept.nameHi : card.dept.name}</p>
      <p className="text-muted-foreground">{t(`slip.laneLabel.${card.publicLane}`)}</p>
    </div>
  );
}

function EstimateLine({ card }: { card: PublicVisitCard }) {
  const { t } = useTranslation();
  const e = estimateText(card.estimate);
  const value =
    e.key === 'patient.minutesRange'
      ? t('patient.minutesRange', { low: e.low, high: e.high })
      : e.key === 'patient.minutes'
        ? t('patient.minutes', { count: e.count })
        : t(e.key);
  return (
    <div>
      <p className="text-base text-muted-foreground">{t('patient.estimate')}</p>
      <p data-testid="patient-estimate" className="mt-0.5 text-xl font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

function Divider({ children }: { children: React.ReactNode }) {
  return <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4">{children}</div>;
}

function TestsList({ card, lang }: { card: PublicVisitCard; lang: Lang }) {
  const { t } = useTranslation();
  return (
    <ul data-testid="patient-tests" className="flex flex-col divide-y divide-border">
      {card.tests.map((test, i) => {
        const place = placeName(test.location, lang);
        const name = lang === 'hi' ? t(`patient.test.${test.testKey}`, test.name) : test.name;
        return (
          <li key={`${test.testKey}-${i}`} className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold break-words">{name}</p>
              <p className="text-base text-muted-foreground break-words">
                {place && test.location
                  ? t('patient.tests.location', {
                      place,
                      floor: t(`patient.tests.floor.${test.location.floor}`, test.location.floor),
                    })
                  : t('patient.tests.noLocation')}
              </p>
            </div>
            <StatusChip
              kind="test"
              status={test.status}
              label={t(`patient.tests.status.${test.status}`)}
              className="mt-0.5 h-6 px-2 text-base"
            />
          </li>
        );
      })}
    </ul>
  );
}

const DONE_KINDS: Partial<Record<CardKind, string>> = {
  DONE_REFERRED: 'patient.done.REFERRED',
  DONE_EMERGENCY: 'patient.done.EMERGENCY',
  DONE_NO_SHOW: 'patient.done.NO_SHOW',
  DONE_EXPIRED: 'patient.done.EXPIRED',
  DONE_DAY_END: 'patient.done.NOT_SEEN_DAY_END',
};

export function StatusCard({
  card,
  now,
  lang,
  className,
}: {
  card: PublicVisitCard;
  now: Date;
  lang: Lang;
  className?: string;
}) {
  const { t } = useTranslation();
  const kind = cardKind(card);
  const room = placeName(card.room, lang);

  let body: React.ReactNode;
  switch (kind) {
    case 'WAITING':
      body = (
        <Divider>
          <p data-testid="patient-ahead" className="text-xl font-semibold">
            {t('patient.ahead', { count: card.ahead ?? 0 })}
          </p>
          <EstimateLine card={card} />
          <p className="text-base text-muted-foreground">
            {t('patient.maxWait', { minutes: card.maxWaitMinutes })}
          </p>
        </Divider>
      );
      break;
    case 'CALLED':
      body = (
        <Divider>
          <p className="text-xl font-semibold">
            {room ? t('patient.called.title', { room }) : t('patient.called.noRoom')}
          </p>
        </Divider>
      );
      break;
    case 'IN_CONSULT':
      body = (
        <Divider>
          <p className="text-xl font-semibold">{t('patient.inConsult.title')}</p>
          {room ? (
            <p>
              {card.doctorName
                ? t('patient.inConsult.body', { doctor: card.doctorName, room })
                : t('patient.inConsult.bodyNoDoctor', { room })}
            </p>
          ) : null}
        </Divider>
      );
      break;
    case 'MISSED': {
      const left = card.rejoinUntil ? new Date(card.rejoinUntil).getTime() - now.getTime() : 0;
      body = (
        <Divider>
          <p className="text-xl font-semibold text-error-text">{t('patient.missed.title')}</p>
          {left > 0 ? (
            <>
              <p>{t('patient.missed.body', { time: formatCountdown(left) })}</p>
              <p
                data-testid="patient-countdown"
                className="font-mono text-token leading-none font-semibold tabular-nums"
              >
                {formatCountdown(left)}
              </p>
            </>
          ) : (
            <p>{t('patient.missed.expired')}</p>
          )}
        </Divider>
      );
      break;
    }
    case 'TESTS_PENDING':
      body = (
        <Divider>
          <div>
            <p className="text-xl font-semibold">{t('patient.tests.title')}</p>
            <p className="mt-1 text-muted-foreground">{t('patient.tests.body')}</p>
          </div>
          <TestsList card={card} lang={lang} />
        </Divider>
      );
      break;
    case 'REPORTS_READY':
      body = (
        <Divider>
          <p className="text-xl font-semibold">{t('patient.reportsReady.title')}</p>
          <p>
            {card.reviewValidUntil
              ? t('patient.reportsReady.body', {
                  date: formatDateIn(card.reviewValidUntil, lang),
                })
              : t('patient.reportsReady.bodyNoDate')}
          </p>
          {card.tests.length ? <TestsList card={card} lang={lang} /> : null}
        </Divider>
      );
      break;
    case 'DONE_TREATED':
      body = (
        <Divider>
          <p className="text-xl font-semibold">{t('patient.done.TREATED')}</p>
          {card.advice ? (
            <div>
              <p className="text-base text-muted-foreground">{t('patient.done.advice')}</p>
              {/* The doctor's own words, as typed (usually English). */}
              <p lang="en" className="mt-0.5 break-words whitespace-pre-line">
                {card.advice}
              </p>
            </div>
          ) : null}
        </Divider>
      );
      break;
    default:
      body = (
        <Divider>
          <p className="text-xl font-semibold">{t('patient.doneTitle')}</p>
          <p>{t(DONE_KINDS[kind] ?? 'patient.done.REFERRED')}</p>
        </Divider>
      );
  }

  return (
    <section
      data-testid="status-card"
      data-kind={kind}
      aria-label={t('patient.pageTitle')}
      className={cn('rounded-lg border border-border bg-surface p-5', className)}
    >
      <TokenBlock card={card} lang={lang} />
      {body}
    </section>
  );
}
