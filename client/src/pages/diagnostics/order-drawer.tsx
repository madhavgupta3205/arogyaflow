import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCancelOrder, useCompleteOrder, useRooms } from '@/api/queries';
import { ApiError, errorMessage } from '@/api/client';
import type { WorklistItem } from '@/api/types';
import { BandChip } from '@/components/chips';
import { FileDropZone } from '@/components/file-drop-zone';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { formatOrderedAt } from '@/lib/diagnostics';
import { minutesBetween } from '@/lib/format';
import { qk } from '@/lib/socket-invalidation';
import { waitingText } from './waiting-text';

// §11.4 order detail drawer: patient, test, ordering doctor, note; §9.5 upload (1–5
// files) + optional result note → Mark completed; or Cancel with a required reason
// (§9.3, E17). Server errors (E23 backstop, a test closed meanwhile) show in the drawer.

const STALE = new Set(['ORDER_NOT_OPEN', 'VISIT_NOT_OPEN', 'NOT_FOUND']);

export function OrderDrawer({
  item,
  now,
  onClose,
  returnFocusTo,
}: {
  item: WorklistItem | null;
  now: Date;
  onClose: () => void;
  /** The control that opened the drawer; focus goes back to it while it still exists. */
  returnFocusTo: () => HTMLElement | null;
}) {
  // Keep the last order rendered while the sheet fades out.
  const [shown, setShown] = React.useState(item);
  if (item && item !== shown) setShown(item);

  return (
    <Sheet open={item !== null} onOpenChange={(open) => (open ? null : onClose())}>
      {shown ? (
        <SheetContent
          data-testid="order-drawer"
          onCloseAutoFocus={(e) => {
            const el = returnFocusTo();
            if (el?.isConnected) {
              e.preventDefault();
              el.focus();
            }
          }}
        >
          {/* key: a fresh form for every order */}
          <DrawerForm key={shown.orderId} item={shown} now={now} onDone={onClose} />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[136px_1fr] gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function DrawerForm({ item, now, onDone }: { item: WorklistItem; now: Date; onDone: () => void }) {
  const t = useStaffT();
  const qc = useQueryClient();
  const rooms = useRooms();
  const complete = useCompleteOrder();
  const cancel = useCancelOrder();
  const [files, setFiles] = React.useState<File[]>([]);
  const [resultNote, setResultNote] = React.useState('');
  const [cancelling, setCancelling] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [serverError, setServerError] = React.useState<string | null>(null);
  const busy = complete.isPending || cancel.isPending;
  const room = rooms.data?.find((r) => r.code === item.locationCode);
  const names = { test: item.testName, token: item.token };

  const onError = (err: unknown) => {
    if (err instanceof ApiError && STALE.has(err.code)) {
      setServerError(t('diagnostics.drawer.staleOrder'));
      void qc.invalidateQueries({ queryKey: qk.diagnostics });
    } else {
      setServerError(errorMessage(err));
    }
  };

  const submitComplete = () => {
    setServerError(null);
    complete.mutate(
      { orderId: item.orderId, files, resultNote },
      {
        onSuccess: () => {
          toast({ title: t('diagnostics.drawer.completed', names), tone: 'success' });
          onDone();
        },
        onError,
      },
    );
  };

  const submitCancel = () => {
    setServerError(null);
    cancel.mutate(
      { orderId: item.orderId, reason },
      {
        onSuccess: () => {
          toast({ title: t('diagnostics.drawer.cancelled', names), tone: 'neutral' });
          onDone();
        },
        onError,
      },
    );
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle className="flex items-center gap-2">
          <span>{t('diagnostics.drawer.title', names)}</span>
          <BandChip band={item.band} />
        </SheetTitle>
        <SheetDescription>{t('diagnostics.drawer.description')}</SheetDescription>
      </SheetHeader>

      <SheetBody className="flex flex-col gap-5">
        <dl className="text-base">
          <Detail label={t('diagnostics.drawer.patient')}>
            {item.patient ? (
              <>
                <span className="font-semibold">{item.patient.name}</span>
                <span className="text-muted-foreground">
                  {' · '}
                  {t('common.yearsShort', { count: item.patient.age })}
                  {' · '}
                  {t(`domain.gender.${item.patient.gender}`)}
                </span>
              </>
            ) : (
              t('diagnostics.worklist.unknownPatient')
            )}
          </Detail>
          <Detail label={t('diagnostics.drawer.test')}>{item.testName}</Detail>
          <Detail label={t('diagnostics.drawer.location')}>
            {room ? `${room.code} · ${room.name}` : item.locationCode}
          </Detail>
          <Detail label={t('diagnostics.drawer.orderedBy')}>{item.orderedBy ?? '–'}</Detail>
          <Detail label={t('diagnostics.drawer.ordered')}>
            {t('diagnostics.drawer.orderedValue', {
              time: formatOrderedAt(item.orderedAt, now),
              waiting: waitingText(t, minutesBetween(item.orderedAt, now)),
            })}
          </Detail>
          <Detail label={t('diagnostics.drawer.note')}>
            <span data-testid="order-note" className={item.note ? '' : 'text-muted-foreground'}>
              {item.note ?? t('diagnostics.drawer.noNote')}
            </span>
          </Detail>
        </dl>

        {cancelling ? (
          <section aria-labelledby="cancel-heading" className="flex flex-col gap-3">
            <h3 id="cancel-heading" className="text-base font-semibold">
              {t('diagnostics.drawer.cancelTitle')}
            </h3>
            <Field
              label={t('diagnostics.drawer.cancelReason')}
              helper={t('diagnostics.drawer.cancelHelper')}
            >
              <Textarea
                autoFocus
                rows={3}
                maxLength={500}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </section>
        ) : (
          <>
            <FileDropZone
              category={item.category}
              files={files}
              onFilesChange={(f) => {
                setServerError(null);
                setFiles(f);
              }}
              disabled={busy}
            />
            <Field
              label={t('diagnostics.drawer.resultNote')}
              hint={t('common.optional')}
              helper={t('diagnostics.drawer.resultNoteHelper')}
            >
              <Textarea
                rows={3}
                maxLength={2000}
                value={resultNote}
                disabled={busy}
                onChange={(e) => setResultNote(e.target.value)}
              />
            </Field>
          </>
        )}

        {serverError ? (
          <Notice tone="error" className="text-table">
            {serverError}
          </Notice>
        ) : null}
      </SheetBody>

      <SheetFooter>
        {cancelling ? (
          <>
            <Button onClick={submitCancel} disabled={busy || reason.trim().length === 0}>
              {cancel.isPending
                ? t('diagnostics.drawer.cancelling')
                : t('diagnostics.drawer.cancelConfirm')}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setCancelling(false);
                setReason('');
                setServerError(null);
              }}
            >
              {t('diagnostics.drawer.cancelBack')}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={submitComplete} disabled={busy || files.length === 0}>
              {complete.isPending
                ? t('diagnostics.drawer.completing')
                : t('diagnostics.drawer.complete')}
            </Button>
            <Button
              variant="outline"
              className="ml-auto"
              disabled={busy}
              onClick={() => {
                setCancelling(true);
                setServerError(null);
              }}
            >
              {t('diagnostics.drawer.cancelOpen')}
            </Button>
          </>
        )}
      </SheetFooter>
    </>
  );
}
