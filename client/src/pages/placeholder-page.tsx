import { useStaffT } from '@/i18n/use-staff-t';

/** A titled page with one plain line; no fake content (arogya-ui §1). */
export function PlaceholderBody() {
  const t = useStaffT();
  return <p className="text-base text-muted-foreground">{t('placeholder.later')}</p>;
}
