import * as React from 'react';
import { NavLink } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import en from '@/i18n/en.json';

// arogya-ui §3: Staff Desk, Doctor View, Diagnostics (desktop ≥ 1366 px).
// Left nav 220 px (text + small icon), fixed top bar 52 px, content uses full width.
// Below 768 px the nav collapses to icons so nothing overflows.

interface AppShellProps {
  /** Page title in the top bar (18 px semibold). */
  title: React.ReactNode;
  /** Nav items, usually <AppNavItem>s. */
  nav: React.ReactNode;
  /** Right side of the top bar: user, role, sign out. */
  topBarEnd?: React.ReactNode;
  /** Bottom of the nav column. */
  navFooter?: React.ReactNode;
  /** Remove the 24 px content padding (for split panes). */
  flush?: boolean;
  children: React.ReactNode;
}

export function AppShell({ title, nav, topBarEnd, navFooter, flush, children }: AppShellProps) {
  return (
    <div className="min-h-dvh bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 flex w-14 flex-col border-r border-border bg-surface-subtle md:w-[220px]">
        <div className="flex h-[52px] shrink-0 items-center border-b border-border px-4">
          <span className="truncate text-base font-semibold">
            <span className="md:hidden" aria-hidden="true">
              {en.common.short}
            </span>
            <span className="hidden md:inline">{en.common.appName}</span>
          </span>
        </div>
        <nav aria-label={en.common.mainNav} className="flex-1 overflow-y-auto py-2">
          <ul className="flex flex-col">{nav}</ul>
        </nav>
        {navFooter ? (
          <div className="hidden border-t border-border px-4 py-3 text-xs text-muted-foreground md:block">
            {navFooter}
          </div>
        ) : null}
      </aside>

      <header className="fixed top-0 right-0 left-14 z-20 flex h-[52px] items-center justify-between gap-4 border-b border-border bg-surface px-6 md:left-[220px]">
        <h1 className="min-w-0 truncate text-title font-semibold">{title}</h1>
        {topBarEnd ? <div className="flex shrink-0 items-center gap-3">{topBarEnd}</div> : null}
      </header>

      <main className={cn('pt-[52px] pl-14 md:pl-[220px]')}>
        <div className={cn(!flush && 'p-6')}>{children}</div>
      </main>
    </div>
  );
}

interface AppNavItemProps {
  icon: LucideIcon;
  label: string;
  /** Router path (uses NavLink active state) … */
  to?: string;
  /** … or a plain href such as "#buttons". */
  href?: string;
  active?: boolean;
  /** Count shown on the right, e.g. patients waiting. */
  count?: number;
}

const navItemClass = (active: boolean) =>
  cn(
    'relative flex h-9 items-center gap-2.5 px-4 text-base text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
    active &&
      'font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-sm before:bg-primary',
  );

export function AppNavItem({ icon: Icon, label, to, href, active, count }: AppNavItemProps) {
  const body = (
    <>
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="hidden truncate md:inline">{label}</span>
      <span className="sr-only md:hidden">{label}</span>
      {count !== undefined ? (
        <span className="ml-auto hidden text-xs text-muted-foreground tabular-nums md:inline">
          {count}
        </span>
      ) : null}
    </>
  );
  return (
    <li>
      {to ? (
        <NavLink to={to} end className={({ isActive }) => navItemClass(active ?? isActive)}>
          {body}
        </NavLink>
      ) : (
        <a
          href={href}
          aria-current={active ? 'page' : undefined}
          className={navItemClass(active ?? false)}
        >
          {body}
        </a>
      )}
    </li>
  );
}

/**
 * Doctor View split: queue list (left, ~38 %) + active patient (right).
 * Each pane scrolls on its own under the 52 px top bar. Stacks below 1024 px.
 */
export function SplitPane({
  left,
  right,
  leftLabel,
  rightLabel,
  className,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  leftLabel: string;
  rightLabel: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 lg:h-[calc(100dvh-52px)] lg:grid-cols-[38fr_62fr]',
        className,
      )}
    >
      <section
        aria-label={leftLabel}
        className="min-w-0 border-b border-border lg:overflow-y-auto lg:border-r lg:border-b-0"
      >
        {left}
      </section>
      <section aria-label={rightLabel} className="min-w-0 lg:overflow-y-auto">
        {right}
      </section>
    </div>
  );
}
