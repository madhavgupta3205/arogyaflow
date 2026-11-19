import * as React from 'react';
import { useIsMutating } from '@tanstack/react-query';
import {
  isStaleOrderError,
  ORDER_ACTION_KEY,
  useCancelOrder,
  useCompleteOrder,
  useRooms,
} from '@/api/queries';
import { errorMessage } from '@/api/client';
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
import { useStaffT } from '@/i18n/use-staff-t';
import { formatOrderedAt } from '@/lib/diagnostics';
import { markOrderDrawerOpen } from '@/lib/open-order-drawers';
import { minutesBetween } from '@/lib/format';
import { waitingText } from './waiting-text';

// §11.4 order detail drawer: patient, test, ordering doctor, note; §9.5 upload (1–5
// files) + optional result note → Mark completed; or Cancel with a required reason
// (§9.3, E17). Server errors (E23 backstop, a test closed meanwhile) show in the drawer.
// While an upload or cancel runs the drawer can't be closed (Esc, outside click and the
// X are blocked). A failure shows only inside the open drawer; the hooks toast success,
// and an error only if the drawer has already closed (lib/open-order-drawers).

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
  const busy = useIsMutating({ mutationKey: ORDER_ACTION_KEY }) > 0;
  const block = (e: Event) => {
    if (busy) e.preventDefault();
  };

  return (
    <Sheet
      open={item !== null}
      onOpenChange={(open) => {
        if (open || busy) return;
        onClose();
      }}
    >
      {shown ? (
        <SheetContent
          data-testid="order-drawer"
          aria-busy={busy}
          closeDisabled={busy}
          onEscapeKeyDown={block}
          onInteractOutside={block}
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
  const rooms = useRooms();
  const complete = useCompleteOrder();
  const cancel = useCancelOrder();
  const [files, setFiles] = React.useState<File[]>([]);
  const [resultNote, setResultNote] = React.useState('');
  const [cancelling, setCancelling] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const busy = complete.isPending || cancel.isPending;
  const room = rooms.data?.find((r) => r.code === item.locationCode);
  const label = { orderId: item.orderId, testName: item.testName, token: item.token };
  React.useEffect(() => markOrderDrawerOpen(item.orderId), [item.orderId]);
  // The last failed action's error, shown inline; cleared when the user changes course.
  const failed = cancelling ? cancel.error : complete.error;
  const serverError = failed
    ? isStaleOrderError(failed)
      ? t('diagnostics.drawer.staleOrder')
      : errorMessage(failed)
    : null;
  const clearErrors = () => {
    complete.reset();
    cancel.reset();
  };

  // Toasts and invalidation are in the hooks; the drawer only closes on success.
  const submitComplete = () =>
    complete.mutate({ ...label, files, resultNote }, { onSuccess: onDone });
  const submitCancel = () => cancel.mutate({ ...label, reason }, { onSuccess: onDone });

  return (
    <>
      <SheetHeader>
        <SheetTitle className="flex items-center gap-2">
          <span>{t('diagnostics.drawer.title', { test: item.testName, token: item.token })}</span>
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
                clearErrors();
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
                clearErrors();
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
                clearErrors();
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
