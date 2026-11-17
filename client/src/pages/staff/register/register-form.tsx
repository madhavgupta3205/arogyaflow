import * as React from 'react';
import { Link } from 'react-router-dom';
import type { LookupResponse } from '@/api/types';
import { ChoiceGroup } from '@/components/choice-group';
import { Notice } from '@/components/page-state';
import { StatusChip } from '@/components/chips';
import { SymptomChipPicker } from '@/components/symptom-chip-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { useStaffT } from '@/i18n/use-staff-t';
import {
  DEPT_CODES,
  DURATIONS,
  GENDERS,
  SEVERITIES,
  type DeptCode,
  type VisitStatus,
} from '@/lib/domain';
import { formatDate } from '@/lib/format';
import {
  FREE_TEXT_MAX,
  visitToken,
  type FormErrors,
  type LookupVisit,
  type RegisterFormValues,
} from '@/lib/registration';

// §8.2 fields in §11.2a order: phone first (lookup), then the rest. Tab order follows
// the form; Enter anywhere (including the last field) = Run triage.

interface RegisterFormProps {
  values: RegisterFormValues;
  onChange: (patch: Partial<RegisterFormValues>) => void;
  onFollowUpTouched: () => void;
  errors: FormErrors;
  showErrors: boolean;
  onRunTriage: () => void;
  onClear: () => void;
  running: boolean;
  lookup: {
    phoneValid: boolean;
    loading: boolean;
    error: boolean;
    data: LookupResponse | undefined;
  };
  duplicate: LookupVisit | null;
  followUpAuto: boolean;
  followUpLookbackDays: number;
  lateWarning: string | null;
  phoneRef: React.RefObject<HTMLInputElement | null>;
  deptName: (d: DeptCode) => string;
}

export function RegisterForm({
  values,
  onChange,
  onFollowUpTouched,
  errors,
  showErrors,
  onRunTriage,
  onClear,
  running,
  lookup,
  duplicate,
  followUpAuto,
  followUpLookbackDays,
  lateWarning,
  phoneRef,
  deptName,
}: RegisterFormProps) {
  const t = useStaffT();
  const formRef = React.useRef<HTMLFormElement>(null);
  const id = React.useId();
  const err = (k: keyof RegisterFormValues) =>
    showErrors && errors[k] ? t(`staff.register.${errors[k]}`) : undefined;

  const submitOnEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  return (
    <form
      ref={formRef}
      aria-label={t('staff.register.formLabel')}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onRunTriage();
      }}
      className="flex flex-col gap-4"
    >
      {lateWarning ? <Notice tone="warning">{lateWarning}</Notice> : null}

      <div className="grid grid-cols-[200px_minmax(0,1fr)] items-start gap-4">
        <Field
          label={t('staff.register.phone')}
          helper={t('staff.register.phoneHelper')}
          error={err('phone')}
        >
          <Input
            ref={phoneRef}
            name="phone"
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            autoFocus
            value={values.phone}
            onChange={(e) => onChange({ phone: e.target.value })}
            className="font-mono tabular-nums"
          />
        </Field>
        <LookupSummary lookup={lookup} lookbackDays={followUpLookbackDays} deptName={deptName} />
      </div>

      {duplicate ? (
        <Notice
          tone="error"
          title={t('staff.register.duplicateTitle', { token: visitToken(duplicate) })}
        >
          <p>
            {t('staff.register.duplicateBody', { dept: deptName(duplicate.deptCode) })}{' '}
            <Link
              to={`/staff/queues?dept=${duplicate.deptCode}&visit=${duplicate._id}`}
              className="font-semibold underline underline-offset-2"
            >
              {t('staff.register.duplicateLink')}
            </Link>
          </p>
        </Notice>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-4">
        <Field label={t('staff.register.name')} error={err('name')}>
          <Input
            name="name"
            autoComplete="off"
            maxLength={100}
            value={values.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </Field>
        <Field label={t('staff.register.age')} error={err('age')}>
          <Input
            name="age"
            inputMode="numeric"
            maxLength={3}
            value={values.age}
            onChange={(e) => onChange({ age: e.target.value.replace(/\D/g, '') })}
            className="tabular-nums"
          />
        </Field>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-4">
        <GroupField id={`${id}-gender`} label={t('staff.register.gender')} error={err('gender')}>
          {(p) => (
            <ChoiceGroup
              {...p}
              name="gender"
              options={GENDERS.map((g) => ({ value: g, label: t(`domain.gender.${g}`) }))}
              value={values.gender}
              onChange={(gender) => onChange({ gender })}
            />
          )}
        </GroupField>

        <GroupField id={`${id}-dept`} label={t('staff.register.dept')} error={err('dept')}>
          {(p) => (
            <ChoiceGroup
              {...p}
              name="dept"
              options={DEPT_CODES.map((d) => ({ value: d, label: deptName(d) }))}
              value={values.dept}
              onChange={(dept) => onChange({ dept })}
            />
          )}
        </GroupField>
      </div>

      <GroupField
        id={`${id}-chips`}
        label={t('staff.register.chips')}
        error={err('chips')}
        helper={t('staff.register.chipsHelper')}
      >
        {(p) => (
          <SymptomChipPicker
            labelledBy={p.labelledBy}
            {...(p.describedBy ? { describedBy: p.describedBy } : {})}
            invalid={p.invalid}
            value={values.chips}
            onChange={(chips) => onChange({ chips })}
          />
        )}
      </GroupField>

      <Field
        label={t('staff.register.freeText')}
        hint={t('common.optional')}
        helper={
          <span className="flex justify-between gap-4">
            <span>{t('staff.register.freeTextHelper')}</span>
            <span className="tabular-nums">
              {t('staff.register.freeTextCount', { count: values.freeText.length })}
            </span>
          </span>
        }
      >
        <Textarea
          name="freeText"
          rows={2}
          maxLength={FREE_TEXT_MAX}
          value={values.freeText}
          onChange={(e) => onChange({ freeText: e.target.value })}
          onKeyDown={submitOnEnter}
          className="min-h-14"
        />
      </Field>

      <GroupField
        id={`${id}-duration`}
        label={t('staff.register.duration')}
        error={err('duration')}
      >
        {(p) => (
          <ChoiceGroup
            {...p}
            name="duration"
            options={DURATIONS.map((d) => ({ value: d, label: t(`domain.duration.${d}`) }))}
            value={values.duration}
            onChange={(duration) => onChange({ duration })}
          />
        )}
      </GroupField>

      <GroupField
        id={`${id}-severity`}
        label={t('staff.register.severity')}
        error={err('severity')}
      >
        {(p) => (
          <ChoiceGroup
            {...p}
            name="severity"
            options={SEVERITIES.map((s) => ({ value: s, label: t(`domain.severity.${s}`) }))}
            value={values.severity}
            onChange={(severity) => onChange({ severity })}
          />
        )}
      </GroupField>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-followup`}
            name="followUp"
            checked={values.followUp}
            onCheckedChange={(c) => {
              onFollowUpTouched();
              onChange({ followUp: c === true });
            }}
            onKeyDown={submitOnEnter}
          />
          <label htmlFor={`${id}-followup`} className="text-base font-semibold">
            {t('staff.register.followUp')}
          </label>
        </div>
        {followUpAuto && values.followUp ? (
          <p className="pl-6 text-xs text-muted-foreground">
            {t('staff.register.followUpAuto', { days: followUpLookbackDays })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button type="submit" disabled={running || duplicate !== null}>
          {running ? t('staff.register.running') : t('staff.register.runTriage')}
        </Button>
        <Button type="button" variant="ghost" onClick={onClear} disabled={running}>
          {t('staff.register.clear')}
        </Button>
      </div>
    </form>
  );
}

interface GroupProps {
  labelledBy: string;
  describedBy?: string | undefined;
  invalid: boolean;
}

/** Label above a radio/chip group, helper or error below (arogya-ui §4 forms). */
function GroupField({
  id,
  label,
  helper,
  error,
  children,
}: {
  id: string;
  label: string;
  helper?: string;
  error?: string | undefined;
  children: (p: GroupProps) => React.ReactNode;
}) {
  const message = error ?? helper;
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-base font-semibold">
        {label}
      </span>
      {children({
        labelledBy: `${id}-label`,
        describedBy: message ? `${id}-msg` : undefined,
        invalid: Boolean(error),
      })}
      {message ? (
        <p
          id={`${id}-msg`}
          role={error ? 'alert' : undefined}
          className={error ? 'text-xs text-error-text' : 'text-xs text-muted-foreground'}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

function LookupSummary({
  lookup,
  lookbackDays,
  deptName,
}: {
  lookup: RegisterFormProps['lookup'];
  lookbackDays: number;
  deptName: (d: DeptCode) => string;
}) {
  const t = useStaffT();
  if (!lookup.phoneValid) return <div aria-hidden="true" />;
  let body: React.ReactNode;
  if (lookup.loading) {
    body = <p className="text-table text-muted-foreground">{t('staff.register.lookingUp')}</p>;
  } else if (lookup.error) {
    body = <p className="text-table text-error-text">{t('staff.register.lookupFailed')}</p>;
  } else if (!lookup.data?.patient) {
    body = <p className="text-table text-muted-foreground">{t('staff.register.newPatient')}</p>;
  } else {
    const visits = lookup.data.recentVisits.slice(0, 3);
    body = (
      <>
        <p className="text-table font-semibold">{t('staff.register.returning')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('staff.register.lastVisits')}</p>
        {visits.length === 0 ? (
          <p className="text-table text-muted-foreground">
            {t('staff.register.noLastVisits', { days: lookbackDays })}
          </p>
        ) : (
          <ul className="mt-0.5 flex flex-col gap-1" data-testid="last-visits">
            {visits.map((v) => (
              <li key={v._id} className="flex flex-wrap items-center gap-2 text-table">
                <span className="tabular-nums">{formatDate(v.arrivalAt)}</span>
                <span className="font-mono">{visitToken(v)}</span>
                <span className="truncate">{deptName(v.deptCode)}</span>
                <StatusChip kind="visit" status={v.status as VisitStatus} />
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  return (
    <div aria-live="polite" className="min-h-[60px] rounded-md bg-surface-subtle px-3 py-2">
      {body}
    </div>
  );
}
