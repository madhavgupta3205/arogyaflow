import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useChangeBand } from '@/api/queries';
import { BandSelector } from '@/components/band-selector';
import { Notice } from '@/components/page-state';
import { ReasonPicker } from '@/components/reason-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { buildChangeReason, EMPTY_REASON, type ReasonValue } from '@/lib/change-reason';
import type { Band } from '@/lib/domain';

// §11.2b / §11.3 Change band (reason required, §8.9 reasons, audited server-side as
// BAND_CHANGED). Shared by the Staff Desk Queues page and the Doctor View.

interface Target {
  id: string;
  token: string;
  band: Band;
}

export function ChangeBandDialog({
  target,
  onClose,
}: {
  target: Target | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {/* Keyed so each opening starts from that row's band with an empty reason. */}
        {target ? <ChangeBandForm key={target.id} target={target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ChangeBandForm({ target, onClose }: { target: Target; onClose: () => void }) {
  const t = useStaffT();
  const [band, setBand] = React.useState<Band>(target.band);
  const [reason, setReason] = React.useState<ReasonValue>(EMPTY_REASON);
  const [error, setError] = React.useState<string | null>(null);
  const [reasonError, setReasonError] = React.useState<string | undefined>();
  const change = useChangeBand();

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (band === target.band) {
      setError(t('staff.queues.sameBand'));
      return;
    }
    const r = buildChangeReason(reason, {
      OBSERVED: t('domain.changeReason.OBSERVED'),
      CLARIFIED: t('domain.changeReason.CLARIFIED'),
      CLINICAL: t('domain.changeReason.CLINICAL'),
      OTHER: t('domain.changeReason.OTHER'),
    });
    if (!r) {
      setReasonError(t('common.required'));
      return;
    }
    change.mutate(
      { id: target.id, band, reason: r },
      {
        onSuccess: () => {
          toast({
            title: t('staff.queues.bandChanged', {
              token: target.token,
              band: t(`domain.band.${band}`),
            }),
            tone: 'success',
          });
          onClose();
        },
        onError: (err) => setError(`${t('staff.queues.bandFailed')} ${errorMessage(err)}`),
      },
    );
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('staff.queues.changeBandTitle', { token: target.token })}</DialogTitle>
        <DialogDescription>
          {t('staff.queues.changeBandDesc', { band: t(`domain.band.${target.band}`) })}
        </DialogDescription>
      </DialogHeader>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-col gap-1.5">
        <span className="text-base font-semibold">{t('staff.queues.newBand')}</span>
        <BandSelector
          label={t('staff.queues.newBand')}
          value={band}
          onChange={(b) => {
            setBand(b);
            setError(null);
          }}
          disabled={change.isPending}
        />
      </div>
      <ReasonPicker
        label={t('staff.register.result.changeReason')}
        value={reason}
        onChange={(v) => {
          setReason(v);
          setReasonError(undefined);
        }}
        error={reasonError}
        disabled={change.isPending}
      />
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('common.cancel')}</Button>
        </DialogClose>
        <Button type="submit" disabled={change.isPending}>
          {change.isPending ? t('staff.queues.saving') : t('staff.queues.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
