import * as React from 'react';
import { FlaskConicalIcon, LogOutIcon, SearchIcon } from 'lucide-react';
import { useCatalogue, useWorklist } from '@/api/queries';
import { useQueryClient } from '@tanstack/react-query';
import type { CompletedTodayItem, TestCategory, WorklistItem } from '@/api/types';
import { useAuth } from '@/auth/auth-context';
import { AppNavItem, AppShell } from '@/components/layout/app-shell';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast, Toaster } from '@/components/ui/toast';
import { useLiveUpdates, useNow } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { filterWorklist, tabCounts, TEST_CATEGORIES, testOptions } from '@/lib/diagnostics';
import { diagnosticsRooms, qk, type StaffEvent } from '@/lib/socket-invalidation';
import { FusionPanel } from './fusion-panel';
import { OrderDrawer } from './order-drawer';
import { RecentList } from './recent-list';
import { WorklistTable } from './worklist-table';

// §11.4 Diagnostics Desk (/diagnostics, role TECHNICIAN): Lab / Radiology tabs, test-type
// filter, token search, the §9.4 worklist (left), today's completed tests (right), and
// the order drawer. Joins the §15 `diagnostics` room; `tests:changed` refetches.
// Prompt 10 (§11.4): `fusion:changed` PENDING → "Fusion started" toast; the Fusion today
// panel shows the ready / failed chip.

const ALL = 'ALL';

export default function DiagnosticsPage() {
  const t = useStaffT();
  const { user, signOut } = useAuth();
  const qc = useQueryClient();
  const live = useLiveUpdates(diagnosticsRooms(), {
    onEvent: (event: StaffEvent, payload: unknown) => {
      const p = payload as { visitId?: string; fusionStatus?: string } | null;
      if (event !== 'fusion:changed' || p?.fusionStatus !== 'PENDING') return;
      const known = qc
        .getQueryData<CompletedTodayItem[]>(qk.completedToday('RADIOLOGY'))
        ?.find((i) => i.visitId === p.visitId)?.token;
      toast({
        title: t('diagnostics.fusion.startedTitle'),
        ...(known ? { description: t('diagnostics.fusion.startedDetail', { token: known }) } : {}),
        tone: 'neutral',
      });
    },
  });
  const worklist = useWorklist();
  const catalogue = useCatalogue();
  const now = useNow(30_000);
  const [category, setCategory] = React.useState<TestCategory>('LAB');
  const [testKey, setTestKey] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState<WorklistItem | null>(null);
  const opener = React.useRef<HTMLElement | null>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const openOrder = (item: WorklistItem) => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setOpen(item);
  };

  React.useEffect(() => {
    document.title = `${t('diagnostics.title')} · ${t('common.appName')}`;
  }, [t]);

  const items = worklist.data ?? [];
  const counts = tabCounts(items);
  const filter = { category, testKey, query };
  const rows = filterWorklist(items, filter);
  const options = testOptions(category, catalogue.data);
  const testName = options.find((o) => o.key === testKey)?.name ?? null;

  return (
    <AppShell
      flush
      title={t('diagnostics.title')}
      nav={
        <AppNavItem
          icon={FlaskConicalIcon}
          label={t('diagnostics.nav.worklist')}
          to="/diagnostics"
          active
          count={items.length || undefined}
        />
      }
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
        <Notice tone="warning" className="m-4 mb-0">
          {t('staff.live.offline')}
        </Notice>
      ) : null}
      <div className="flex flex-col">
        {/* Full width so all seven §9.4 columns fit at 1366 px (Prompt 8 review). */}
        <section aria-label={t('diagnostics.worklist.label')}>
          <div className="flex flex-col">
            <div className="flex flex-col gap-3 px-4 pt-3">
              <Tabs
                value={category}
                onValueChange={(v) => {
                  setCategory(v as TestCategory);
                  setTestKey(null);
                }}
              >
                <TabsList aria-label={t('diagnostics.tabs.label')}>
                  {TEST_CATEGORIES.map((c) => (
                    <TabsTrigger key={c} value={c}>
                      {t(`diagnostics.tabs.${c}`)}
                      <span className="text-table font-normal text-muted-foreground tabular-nums">
                        {worklist.data ? counts[c] : ''}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <div className="flex flex-wrap items-end gap-3 pb-3">
                <div className="flex w-[240px] flex-col gap-1.5">
                  <label htmlFor="test-type" className="text-xs font-semibold">
                    {t('diagnostics.filter.label')}
                  </label>
                  <Select
                    value={testKey ?? ALL}
                    onValueChange={(v) => setTestKey(v === ALL ? null : v)}
                  >
                    <SelectTrigger id="test-type" data-testid="test-type-filter">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t(`diagnostics.filter.all.${category}`)}</SelectItem>
                      {options.map((o) => (
                        <SelectItem key={o.key} value={o.key}>
                          {o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex w-[200px] flex-col gap-1.5">
                  <label htmlFor="token-search" className="text-xs font-semibold">
                    {t('diagnostics.search.label')}
                  </label>
                  <div className="relative">
                    <SearchIcon
                      className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <Input
                      ref={searchRef}
                      id="token-search"
                      type="search"
                      className="pl-8"
                      autoComplete="off"
                      placeholder={t('diagnostics.search.placeholder')}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>
            <WorklistTable
              query={worklist}
              rows={rows}
              filter={filter}
              testName={testName}
              now={now}
              onOpen={openOrder}
            />
          </div>
        </section>
        <div className="grid grid-cols-1 items-start gap-4 border-t border-border pb-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <RecentList category={category} />
          <FusionPanel />
        </div>
      </div>
      <OrderDrawer
        item={open}
        now={now}
        onClose={() => setOpen(null)}
        // Back to the token that opened it; if that row is gone (completed), the search.
        returnFocusTo={() => (opener.current?.isConnected ? opener.current : searchRef.current)}
      />
      <Toaster />
    </AppShell>
  );
}
