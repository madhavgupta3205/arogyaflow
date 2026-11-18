import * as React from 'react';
import { errorMessage } from '@/api/client';
import { useDepartments, useRefer } from '@/api/queries';
import type { VisitNotes } from '@/api/types';
import { BandSelector } from '@/components/band-selector';
import { ChoiceGroup } from '@/components/choice-group';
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
import { Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { referTargets } from '@/lib/doctor';
import { DEPT_CODES, type Band, type DeptCode } from '@/lib/domain';

// §7.6 Refer: target dept (≠ current) + note + band (defaults to the current band).
// The new visit keeps the original arrival time (server, T10 / T15).

export interface ReferTarget {
  id: string;
  token: string;
  deptCode: DeptCode;
  band: Band;
  /** What the doctor typed on the consult/review screen, saved with the referral. */
  screen: VisitNotes;
}

export function ReferDialog({
  target,
  onClose,
}: {
  target: ReferTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {target ? <ReferForm key={target.id} target={target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ReferForm({ target, onClose }: { target: ReferTarget; onClose: () => void }) {
  const t = useStaffT();
  const departments = useDepartments();
  const refer = useRefer();
  const targets = referTargets(target.deptCode, DEPT_CODES);
  const [dept, setDept] = React.useState<DeptCode | ''>('');
  const [note, setNote] = React.useState('');
  const [band, setBand] = React.useState<Band>(target.band);
  const [errors, setErrors] = React.useState<{ dept?: string; note?: string }>({});
  const [error, setError] = React.useState<string | null>(null);
  const deptName = (d: DeptCode) =>
    departments.data?.find((x) => x.code === d)?.name ?? t(`domain.dept.${d}`);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!dept) next.dept = t('doctor.refer.pickDept');
    if (!note.trim()) next.note = t('doctor.refer.noteRequired');
    setErrors(next);
    if (!dept || next.note) return;
    refer.mutate(
      { id: target.id, targetDept: dept, note: note.trim(), band, screen: target.screen },
      {
        onSuccess: () => {
          toast({
            title: t('doctor.refer.referred', { token: target.token, dept: deptName(dept) }),
            tone: 'success',
          });
          onClose();
        },
        onError: (err) => setError(`${t('doctor.refer.failed')} ${errorMessage(err)}`),
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-4"
      aria-label={t('doctor.refer.title', { token: target.token })}
    >
      <DialogHeader>
        <DialogTitle>{t('doctor.refer.title', { token: target.token })}</DialogTitle>
        <DialogDescription>{t('doctor.refer.desc')}</DialogDescription>
      </DialogHeader>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-col gap-1.5">
        <span id="refer-dept-label" className="text-base font-semibold">
          {t('doctor.refer.dept')}
        </span>
        <ChoiceGroup<DeptCode>
          labelledBy="refer-dept-label"
          describedBy={errors.dept ? 'refer-dept-error' : undefined}
          invalid={Boolean(errors.dept)}
          options={targets.map((d) => ({ value: d, label: deptName(d) }))}
          value={dept}
          disabled={refer.isPending}
          onChange={(d) => {
            setDept(d);
            setErrors((x) => ({ ...x, dept: undefined }));
          }}
        />
        {errors.dept ? (
          <p id="refer-dept-error" role="alert" className="text-xs text-error-text">
            {errors.dept}
          </p>
        ) : null}
      </div>
      <Field label={t('doctor.refer.note')} error={errors.note}>
        <Textarea
          value={note}
          maxLength={1000}
          disabled={refer.isPending}
          onChange={(e) => {
            setNote(e.target.value);
            setErrors((x) => ({ ...x, note: undefined }));
          }}
          className="min-h-16"
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-base font-semibold">{t('doctor.refer.band')}</span>
        <BandSelector
          label={t('doctor.refer.band')}
          value={band}
          onChange={setBand}
          disabled={refer.isPending}
        />
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('common.cancel')}</Button>
        </DialogClose>
        <Button type="submit" disabled={refer.isPending}>
          {refer.isPending ? t('doctor.refer.submitting') : t('doctor.refer.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
