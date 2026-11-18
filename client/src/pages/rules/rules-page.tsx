import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { usePublicRules } from '@/api/queries';
import type { PublicRule } from '@/api/types';
import { PublicShell } from '@/components/layout/public-shell';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useEnglishT, useHindiT } from '@/i18n/use-staff-t';
import { publicBaseUrl } from '@/lib/public-url';

// §13 F6 "Rules of the queue" (/rules): on screen in the selected language; printed as
// one bilingual A4 poster (English and Hindi side by side, approved Prompt 7) that
// shows each rule's title only, sized to read from 2 m.
// The rule text and its numbers come from GET /public/rules (Settings, §18).

function Poster({ rules }: { rules: PublicRule[] }) {
  const t = useEnglishT();
  const hi = useHindiT();
  const url = `${publicBaseUrl()}/rules`;
  // Wall poster: each rule's title states the rule on its own (with its number), so the
  // poster prints titles only, large enough to read from 2 m; the full text is on /rules.
  return (
    <article data-print-poster data-testid="rules-poster" className="hidden print:block">
      <header className="flex items-end justify-between gap-6 border-b-2 border-slip-fg pb-2">
        <div>
          <h1 className="text-[34px] leading-[40px] font-semibold">{t('rules.title')}</h1>
          <p lang="hi" className="text-[34px] leading-[46px] font-semibold">
            {hi('rules.title')}
          </p>
        </div>
        <div className="text-right text-[16px] leading-[22px]">
          <p className="font-semibold">{t('common.hospitalName')}</p>
          <p lang="hi">{hi('common.hospitalName')}</p>
        </div>
      </header>
      <ol>
        {rules.map((r, i) => (
          <li
            key={r.key}
            className="grid grid-cols-[36px_1fr_1fr] gap-x-5 border-b border-slip-fg py-2 break-inside-avoid"
          >
            <span className="text-[24px] leading-[30px] font-semibold tabular-nums">{i + 1}</span>
            <p className="text-[24px] leading-[30px] font-semibold">{r.en.title}</p>
            <p lang="hi" className="text-[24px] leading-[34px] font-semibold">
              {r.hi.title}
            </p>
          </li>
        ))}
      </ol>
      <footer className="mt-3 grid grid-cols-2 gap-x-5 pl-14 text-[15px] leading-[21px]">
        <div>
          <p>{t('rules.posterFooter')}</p>
          <p className="mt-1">{t('rules.posterMore', { url })}</p>
        </div>
        <div lang="hi">
          <p>{hi('rules.posterFooter')}</p>
          <p className="mt-1">{hi('rules.posterMore', { url })}</p>
        </div>
      </footer>
    </article>
  );
}

export default function RulesPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'hi' ? 'hi' : 'en';
  const query = usePublicRules();
  const rules = query.data;

  React.useEffect(() => {
    document.title = t('rules.title');
  }, [t]);

  return (
    <>
      <div className="print:hidden">
        <PublicShell variant="mobile">
          <section className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold">{t('rules.title')}</h1>
            <p className="text-muted-foreground">{t('rules.intro')}</p>
          </section>

          {rules ? (
            <ol data-testid="rules-list" className="flex flex-col gap-3">
              {rules.map((r, i) => {
                const text = r[lang];
                return (
                  <li
                    key={r.key}
                    className="grid grid-cols-[28px_1fr] gap-x-2 rounded-lg border border-border bg-surface p-4"
                  >
                    <span className="font-semibold text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <h2 className="font-semibold break-words">{text.title}</h2>
                      <p className="mt-1 break-words">{text.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : query.isError ? (
            <section className="rounded-lg border border-border bg-surface p-5">
              <p role="alert" className="text-error-text">
                {t('rules.error')}
              </p>
            </section>
          ) : (
            <section
              aria-busy="true"
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5"
            >
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
              <p className="sr-only">{t('rules.loading')}</p>
            </section>
          )}

          {rules ? (
            <Button
              size="touch"
              variant="outline"
              className="w-full"
              onClick={() => window.print()}
              data-testid="rules-print"
            >
              {t('rules.print')}
            </Button>
          ) : null}
          <p className="font-semibold">{t('common.hospitalName')}</p>
        </PublicShell>
      </div>
      {rules ? <Poster rules={rules} /> : null}
    </>
  );
}
