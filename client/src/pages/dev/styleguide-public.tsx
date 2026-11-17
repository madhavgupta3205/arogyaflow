import { useTranslation } from 'react-i18next';
import { PublicShell } from '@/components/layout/public-shell';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { HINDI_SAMPLES } from './sample-data';

// Styleguide-only bilingual strings. The real patient page (a later prompt)
// takes its strings from i18n/en.json and hi.json. Hindi here is a draft.
const COPY = {
  en: {
    token: 'Your token',
    dept: 'General Medicine',
    room: 'Room 101',
    ahead: 'People ahead of you',
    wait: 'Estimated wait',
    min: 'min',
    calledTitle: 'Your turn now',
    calledBody: 'Please go to Room 101.',
    loading: 'Loading your status',
    error: "Couldn't load your status. Retrying…",
  },
  hi: {
    token: 'आपका टोकन',
    dept: HINDI_SAMPLES.depts[0].hi,
    room: HINDI_SAMPLES.room101,
    ahead: 'आपसे पहले',
    wait: 'अनुमानित प्रतीक्षा',
    min: 'मिनट',
    calledTitle: 'अब आपकी बारी है',
    calledBody: 'कृपया कमरा 101 में जाएँ।',
    loading: 'आपकी स्थिति लोड हो रही है',
    error: 'आपकी स्थिति लोड नहीं हो सकी। फिर से कोशिश कर रहे हैं…',
  },
} as const;

export default function StyleguidePublic() {
  const { i18n } = useTranslation();
  const c = COPY[i18n.language === 'hi' ? 'hi' : 'en'];

  return (
    <PublicShell variant="mobile">
      {/* Status card first */}
      <section className="rounded-lg border border-border bg-surface p-5">
        <p className="text-base text-muted-foreground">{c.token}</p>
        <p className="mt-1 font-mono text-token font-semibold whitespace-nowrap tabular-nums">
          M-023
        </p>
        <p className="mt-2 font-semibold">{c.dept}</p>
        <p className="text-muted-foreground">{c.room}</p>
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-border pt-4">
          <div>
            <dt className="text-base text-muted-foreground">{c.ahead}</dt>
            <dd className="mt-0.5 text-xl font-semibold tabular-nums">6</dd>
          </div>
          <div>
            <dt className="text-base text-muted-foreground">{c.wait}</dt>
            <dd className="mt-0.5 text-xl font-semibold tabular-nums">25–40 {c.min}</dd>
          </div>
        </dl>
      </section>

      {/* CALLED alert: the one place a pulse is allowed */}
      <section
        role="status"
        className="rounded-lg border-2 border-status-attention-dot bg-status-attention-bg p-5 text-status-attention-fg"
      >
        <p className="text-xl font-semibold motion-safe:animate-called">{c.calledTitle}</p>
        <p className="mt-1">{c.calledBody}</p>
      </section>

      <div className="flex flex-col gap-3">
        <Button size="touch" className="w-full">
          Show my slip
        </Button>
        <Button size="touch" variant="outline" className="w-full">
          See the hospital map
        </Button>
      </div>

      {/* Loading and error states */}
      <section aria-label={c.loading} className="rounded-lg border border-border bg-surface p-5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-3 h-12 w-36" />
        <Skeleton className="mt-3 h-4 w-48" />
        <p className="sr-only">{c.loading}</p>
      </section>
      <p role="alert" className="rounded-lg border border-border bg-surface p-5 text-error-text">
        {c.error}
      </p>
    </PublicShell>
  );
}
