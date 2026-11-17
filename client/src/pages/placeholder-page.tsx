import * as React from 'react';
import { useAuth } from '@/auth/auth-context';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { useStaffT } from '@/i18n/use-staff-t';
import { LogOutIcon } from 'lucide-react';

/** A titled page with one plain line; no fake content (arogya-ui §1). */
export function PlaceholderBody() {
  const t = useStaffT();
  return <p className="text-base text-muted-foreground">{t('placeholder.later')}</p>;
}

/** Doctor View / Diagnostics Desk stand-ins until their prompts (§11.3, §11.4). */
export function RolePlaceholder({ titleKey }: { titleKey: 'doctorTitle' | 'diagnosticsTitle' }) {
  const t = useStaffT();
  const { user, signOut } = useAuth();
  const title = t(`placeholder.${titleKey}`);
  React.useEffect(() => {
    document.title = `${title} · ${t('common.appName')}`;
  }, [title, t]);
  return (
    <AppShell
      title={title}
      nav={null}
      topBarEnd={
        <>
          {user ? (
            <span className="hidden text-base sm:inline">
              {user.name}{' '}
              <span className="text-muted-foreground">· {t(`domain.role.${user.role}`)}</span>
            </span>
          ) : null}
          <Button variant="ghost" size="sm" onClick={signOut}>
            <LogOutIcon strokeWidth={1.75} />
            {t('common.signOut')}
          </Button>
        </>
      }
    >
      <PlaceholderBody />
    </AppShell>
  );
}
