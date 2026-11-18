import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useCatalogue, useOrderTests, useSettings } from '@/api/queries';
import type { VisitNotes } from '@/api/types';
import { ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';

// §9.2 Order tests: tick one or more tests from the §9.1 catalogue, an optional note per
// order, and clinical notes → T9 (or T15 from a review). One TestOrder per test.

export interface OrderTarget {
  id: string;
  token: string;
  /** Prefill for the clinical notes (what the doctor typed on the screen). */
  notes: string;
  /** The other screen fields, saved with the order (consult: chief complaint + advice;
   *  review: advice). */
  screen: Omit<VisitNotes, 'notes'>;
  /** From the review screen: the notes field is the review notes. */
  review?: boolean;
}

export function OrderTestsDialog({
  target,
  onClose,
}: {
  target: OrderTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        {target ? <OrderTestsForm key={target.id} target={target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function OrderTestsForm({ target, onClose }: { target: OrderTarget; onClose: () => void }) {
  const t = useStaffT();
  const catalogue = useCatalogue();
  const settings = useSettings();
  const order = useOrderTests();
  const [picked, setPicked] = React.useState<Record<string, string>>({});
  const [notes, setNotes] = React.useState(target.notes);
  const [error, setError] = React.useState<string | null>(null);
  const keys = Object.keys(picked);

  function toggle(key: string, on: boolean) {
    setError(null);
    setPicked((p) => {
      const next = { ...p };
      if (on) next[key] = next[key] ?? '';
      else delete next[key];
      return next;
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (keys.length === 0) {
      setError(t('doctor.orderTests.pickOne'));
      return;
    }
    // Keep catalogue order.
    const tests = (catalogue.data ?? [])
      .filter((c) => c.key in picked)
      .map((c) => {
        const note = picked[c.key]?.trim();
        return note ? { testKey: c.key, note } : { testKey: c.key };
      });
    order.mutate(
      { id: target.id, tests, ...target.screen, notes },
      {
        onSuccess: () => {
          toast({
            title: t('doctor.orderTests.ordered', { token: target.token }),
            tone: 'success',
          });
          onClose();
        },
        onError: (err) => setError(`${t('doctor.orderTests.failed')} ${errorMessage(err)}`),
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-4"
      aria-label={t('doctor.orderTests.title', { token: target.token })}
    >
      <DialogHeader>
        <DialogTitle>{t('doctor.orderTests.title', { token: target.token })}</DialogTitle>
        <DialogDescription>
          {t('doctor.orderTests.descMinutes', {
            minutes: settings.data?.reviewReservationMinutes ?? 30,
          })}
        </DialogDescription>
      </DialogHeader>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <fieldset className="grid gap-1" disabled={order.isPending}>
        <legend className="mb-1 text-base font-semibold">
          {t('doctor.orderTests.testsLabel')}
        </legend>
        {catalogue.isPending ? (
          <LoadingLines lines={5} className="p-0" />
        ) : catalogue.isError ? (
          <ErrorState
            message={t('doctor.orderTests.catalogueError')}
            onRetry={() => void catalogue.refetch()}
          />
        ) : (
          <ul className="max-h-[320px] overflow-y-auto rounded-md border border-border">
            {catalogue.data.map((c) => {
              const id = `test-${c.key}`;
              const on = c.key in picked;
              return (
                <li
                  key={c.key}
                  className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border px-3 py-2 last:border-b-0"
                  data-testid={`order-test-${c.key}`}
                >
                  <Checkbox
                    id={id}
                    checked={on}
                    onCheckedChange={(v) => toggle(c.key, v === true)}
                  />
                  <label htmlFor={id} className="min-w-0 cursor-pointer truncate">
                    {c.name}
                  </label>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">
                    {t(`doctor.orderTests.category.${c.category}`)} · {c.location}
                  </span>
                  {on ? (
                    <Input
                      className="col-start-2 col-end-4 mt-2 h-8"
                      aria-label={t('doctor.orderTests.noteFor', { test: c.name })}
                      placeholder={t('doctor.orderTests.notePlaceholder')}
                      maxLength={500}
                      value={picked[c.key] ?? ''}
                      onChange={(e) => setPicked((p) => ({ ...p, [c.key]: e.target.value }))}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>
      <Field
        label={target.review ? t('doctor.review.fields.notes') : t('doctor.orderTests.notes')}
        hint={t('common.optional')}
      >
        <Textarea
          value={notes}
          maxLength={4000}
          disabled={order.isPending}
          onChange={(e) => setNotes(e.target.value)}
          className="min-h-16"
        />
      </Field>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('common.cancel')}</Button>
        </DialogClose>
        <Button type="submit" disabled={order.isPending || !catalogue.data}>
          {order.isPending ? t('doctor.orderTests.submitting') : t('doctor.orderTests.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
