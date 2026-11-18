import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useCallSpecific } from '@/api/queries';
import type { QueueRow } from '@/api/types';
import { Notice } from '@/components/page-state';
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
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useStaffT } from '@/i18n/use-staff-t';

// §7.5 Call specific: any WAITING patient of my dept, with a free-text reason of at least
// 5 characters; audited (CALL_SPECIFIC) and doesn't change newSinceReview.

export const CALL_SPECIFIC_MIN_REASON = 5;

export function CallSpecificDialog({
  target,
  onClose,
}: {
  target: QueueRow | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {target ? <CallSpecificForm key={target.id} target={target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function CallSpecificForm({ target, onClose }: { target: QueueRow; onClose: () => void }) {
  const t = useStaffT();
  const call = useCallSpecific();
  const [reason, setReason] = React.useState('');
  const [fieldError, setFieldError] = React.useState<string | undefined>();
  const [error, setError] = React.useState<string | null>(null);
  const token = target.token ?? '';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = reason.trim();
    if (r.length < CALL_SPECIFIC_MIN_REASON) {
      setFieldError(t('doctor.callSpecific.tooShort'));
      return;
    }
    call.mutate(
      { id: target.id, reason: r },
      {
        onSuccess: onClose,
        onError: (err) => setError(`${t('doctor.queue.callFailed')} ${errorMessage(err)}`),
      },
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('doctor.callSpecific.title', { token })}</DialogTitle>
        <DialogDescription>{t('doctor.callSpecific.desc')}</DialogDescription>
      </DialogHeader>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Field
        label={t('doctor.callSpecific.reason')}
        helper={t('doctor.callSpecific.helper')}
        error={fieldError}
      >
        <Input
          autoFocus
          value={reason}
          maxLength={500}
          disabled={call.isPending}
          onChange={(e) => {
            setReason(e.target.value);
            setFieldError(undefined);
          }}
        />
      </Field>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('common.cancel')}</Button>
        </DialogClose>
        <Button type="submit" disabled={call.isPending}>
          {call.isPending ? t('doctor.callSpecific.submitting') : t('doctor.callSpecific.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
