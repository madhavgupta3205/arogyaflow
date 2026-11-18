import { useTranslation } from 'react-i18next';
import { PublicShell } from '@/components/layout/public-shell';
import { useNow } from '@/hooks/use-socket';
import { StatusCard } from '@/pages/patient/status-card';
import { Timeline } from '@/pages/patient/timeline';
import { PATIENT_FIXTURES, patientFixture } from './public-fixtures';

// Styleguide: every §11.5 status card from fixtures, in the selected language
// (the real page is /p/:publicId). The CALLED full-screen alert is shown by the
// screenshot run, not here.
export default function StyleguidePublic() {
  const { i18n } = useTranslation();
  const lang = i18n.language === 'hi' ? 'hi' : 'en';
  const now = useNow(1000);
  return (
    <PublicShell variant="mobile">
      {PATIENT_FIXTURES.map((name) => (
        <div key={name} className="flex flex-col gap-2">
          <p className="font-mono text-xs text-muted-foreground">{name}</p>
          <StatusCard card={patientFixture(name, now)} now={now} lang={lang} />
        </div>
      ))}
      <Timeline card={patientFixture('tests-pending', now)} now={now} lang={lang} />
    </PublicShell>
  );
}
