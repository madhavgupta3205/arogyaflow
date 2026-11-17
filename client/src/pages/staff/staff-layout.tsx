import * as React from 'react';
import {
  BarChart3Icon,
  ClipboardListIcon,
  ClockIcon,
  LogOutIcon,
  PlayIcon,
  ScrollTextIcon,
  UserPlusIcon,
  UsersIcon,
  CalendarCheckIcon,
} from 'lucide-react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/auth-context';
import { AppNavItem, AppShell } from '@/components/layout/app-shell';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/toast';
import { useLiveUpdates } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { staffRooms } from '@/lib/socket-invalidation';

// §11.2: left navigation Register · Queues · Check-in · Missed · Roster · Stats · Audit · Demo.

const NAV = [
  { key: 'register', icon: UserPlusIcon },
  { key: 'queues', icon: UsersIcon },
  { key: 'checkin', icon: CalendarCheckIcon },
  { key: 'missed', icon: ClockIcon },
  { key: 'roster', icon: ClipboardListIcon },
  { key: 'stats', icon: BarChart3Icon },
  { key: 'audit', icon: ScrollTextIcon },
  { key: 'demo', icon: PlayIcon },
] as const;
type NavKey = (typeof NAV)[number]['key'];

const ROOMS = staffRooms();

export default function StaffLayout() {
  const t = useStaffT();
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const live = useLiveUpdates(ROOMS);
  const current = (NAV.find((n) => pathname.startsWith(`/staff/${n.key}`))?.key ??
    'register') as NavKey;
  const title = t(`staff.titles.${current}`);

  React.useEffect(() => {
    document.title = `${title} · ${t('common.appName')}`;
  }, [title, t]);

  return (
    <AppShell
      title={title}
      nav={NAV.map((n) => (
        <AppNavItem
          key={n.key}
          icon={n.icon}
          label={t(`staff.nav.${n.key}`)}
          to={`/staff/${n.key}`}
        />
      ))}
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
      {!live ? (
        <Notice tone="warning" className="mb-4">
          {t('staff.live.offline')}
        </Notice>
      ) : null}
      <Outlet />
      <Toaster />
    </AppShell>
  );
}
